import hashlib
import io
import os
import re
import shutil
import subprocess
import tempfile
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from PIL import Image, ImageEnhance, ImageOps
from sqlalchemy.orm import Session, joinedload

from app.models.category import Category
from app.models.finance_plus import PaymentScreenshot
from app.models.transaction import Transaction
from app.services.notification_service import (
    check_unusual_spending,
    create_notification,
    evaluate_budgets_for_user,
)

SCREENSHOT_CATEGORIES = [
    "Food",
    "Travel",
    "Shopping",
    "Groceries",
    "Entertainment",
    "Bills",
    "Healthcare",
    "Education",
    "Others",
]

CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "Food": [
        "swiggy", "zomato", "dominos", "domino", "pizza", "mcdonald", "kfc", "burger",
        "starbucks", "cafe", "coffee", "chai", "tea", "restaurant", "dining", "biryani",
        "hotel", "bakery", "sweets", "snacks", "haldiram", "dhaba", "bistro", "eats",
        "food", "kitchen", "tiffin", "canteen", "juice",
    ],
    "Groceries": [
        "blinkit", "zepto", "instamart", "bigbasket", "dmart", "d-mart", "jiomart",
        "reliance fresh", "spencer", "more supermarket", "grocery", "groceries",
        "kirana", "vegetables", "fruits", "milk", "amul", "dairy", "nature's basket",
    ],
    "Travel": [
        "uber", "ola", "rapido", "indrive", "metro", "irctc", "rail", "makemytrip",
        "goibibo", "redbus", "indigo", "air india", "vistara", "spicejet", "petrol",
        "diesel", "fuel", "shell", "hpcl", "bpcl", "indianoil", "fastag", "toll",
        "cab", "auto", "rickshaw", "parking", "flight", "bus",
    ],
    "Shopping": [
        "amazon", "flipkart", "myntra", "ajio", "nykaa", "meesho", "tatacliq",
        "decathlon", "westside", "zudio", "trends", "pantaloons", "croma", "vijay sales",
        "apple store", "ikea", "clothing", "fashion", "electronics", "mall", "mart",
    ],
    "Entertainment": [
        "bookmyshow", "pvr", "inox", "cinepolis", "netflix", "prime video", "hotstar",
        "spotify", "youtube", "sony liv", "zee5", "gaming", "playstation", "steam",
        "cinema", "movie", "concert", "event",
    ],
    "Bills": [
        "jio", "airtel", "vodafone", "vi ", "bsnl", "electricity", "torrent power",
        "adani electricity", "bescom", "msedcl", "tata power", "mahavitaran",
        "gas", "mahanagar gas", "indane", "hp gas", "bharat gas", "broadband",
        "act fibernet", "recharge", "dth", "tata play", "water bill", "utility",
        "rent", "maintenance", "credit card bill", "emi", "insurance", "lic",
    ],
    "Healthcare": [
        "apollo", "pharmeasy", "1mg", "tata 1mg", "netmeds", "medplus", "hospital",
        "clinic", "pharmacy", "medical", "chemist", "doctor", "dr.", "pathology",
        "diagnostics", "thyrocare", "lal pathlabs", "dental", "health", "medicine",
    ],
    "Education": [
        "udemy", "coursera", "upgrad", "byju", "unacademy", "physics wallah", "school",
        "college", "university", "tuition", "coaching", "exam", "book", "stationery",
        "library", "course", "fees", "workshop",
    ],
}


def compute_sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _detect_payment_app(text: str, filename: str = "") -> str:
    combined = f"{text}\n{filename}".lower()
    if "google pay" in combined or "gpay" in combined or "tez" in combined or "cicag" in combined:
        return "Google Pay"
    if "phonepe" in combined or ("utr" in combined and "phonepe" in combined):
        return "PhonePe"
    if "paytm" in combined:
        return "Paytm"
    if "bhim" in combined:
        return "BHIM UPI"
    if "amazon pay" in combined:
        return "Amazon Pay"
    if "cred" in combined:
        return "CRED"
    return "UPI"


def detect_payment_status(text: str) -> str:
    """Identify whether a UPI screenshot represents SUCCESS, FAILED, PENDING, REFUNDED, or UNKNOWN."""
    lower = (text or "").lower()
    if not lower.strip():
        return "UNKNOWN"

    if any(k in lower for k in ["refunded", "refund successful", "refund initiated", "reversed", "money returned"]):
        return "REFUNDED"
    if any(k in lower for k in ["payment failed", "transaction failed", "failed", "declined", "unsuccessful", "could not be processed", "payment not completed", "error occurred"]):
        return "FAILED"
    if any(k in lower for k in ["payment pending", "pending", "processing", "in progress", "awaiting confirmation", "payment initiated"]):
        return "PENDING"
    if any(
        k in lower
        for k in [
            "paid successfully",
            "payment successful",
            "transaction successful",
            "completed",
            "paid ",
            "sent successfully",
            "money sent",
            "debited",
        ]
    ):
        return "SUCCESS"
    return "UNKNOWN"


def classify_category(merchant_or_desc: str, raw_text: str = "") -> str:
    combined = f"{merchant_or_desc} {raw_text}".lower()
    for cat_name, keywords in CATEGORY_KEYWORDS.items():
        for kw in keywords:
            if kw in combined:
                return cat_name
    return "Others"


def _extract_png_text_metadata(image_bytes: bytes) -> str:
    """Extract embedded text metadata from PNG/JPEG info dictionaries if present."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            parts = []
            for k, v in (img.info or {}).items():
                if isinstance(v, str) and len(v) > 2:
                    parts.append(f"{k}: {v}")
            return "\n".join(parts)
    except Exception:
        return ""


def _run_local_tesseract(image_bytes: bytes) -> str | None:
    """Run local Tesseract CLI (zero external APIs) with contrast preprocessing if installed."""
    tess_bin = shutil.which("tesseract")
    if not tess_bin:
        win_default = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
        if os.path.exists(win_default):
            tess_bin = win_default
    if not tess_bin:
        return None

    tmp_path = None
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            gray = ImageOps.grayscale(img)
            enhanced = ImageEnhance.Contrast(gray).enhance(1.8)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                enhanced.save(tf, format="PNG")
                tmp_path = tf.name
        proc = subprocess.run(
            [tess_bin, tmp_path, "stdout", "--psm", "6"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip()
    except Exception:
        return None
    finally:
        if tmp_path:
            try:
                os.remove(tmp_path)
            except OSError:
                pass
    return None


def parse_upi_ocr_text(raw_text: str, filename: str = "") -> dict[str, Any]:
    """Extract structured payment fields & status from raw UPI / GPay / PhonePe / Paytm text."""
    text = (raw_text or "").strip()
    payment_app = _detect_payment_app(text, filename)
    payment_status = detect_payment_status(text)

    # 1. Extract Transaction ID / UTR / UPI Ref
    tx_id = None
    id_patterns = [
        r"(?:upi\s*(?:transaction|txn)?\s*(?:id|ref(?:erence)?(?:\s*no\.?)?)|utr(?:\s*no\.?)?|transaction\s*id|ref(?:erence)?\s*(?:no|number|id))\s*[:\-]?\s*([A-Za-z0-9]{8,36})",
        r"\b([0-9]{12})\b",
        r"\b(CICAg[A-Za-z0-9_-]{6,30})\b",
    ]
    for pat in id_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            tx_id = m.group(1).strip()
            break

    # 2. Extract Amount (prioritize ₹ / Rs. / INR markers)
    amount: float | None = None
    amt_patterns = [
        r"(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        r"(?:paid|amount|debited|sent)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
    ]
    for pat in amt_patterns:
        for m in re.finditer(pat, text, flags=re.IGNORECASE):
            val_str = m.group(1).replace(",", "")
            try:
                val = float(val_str)
                if 0 < val <= 10_000_000:
                    amount = round(val, 2)
                    break
            except ValueError:
                continue
        if amount is not None:
            break

    # 3. Extract Transaction Date & Optional Time
    tx_date: date | None = None
    date_patterns = [
        (r"\b(\d{4}-\d{2}-\d{2})\b", ["%Y-%m-%d"]),
        (r"\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b", ["%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y"]),
        (
            r"\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{2,4})\b",
            ["%d %b %Y", "%d %B %Y", "%d %b %y", "%d %B %y"],
        ),
        (
            r"\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b",
            ["%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y"],
        ),
    ]
    for pat, fmts in date_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            raw_d = re.sub(r"\s+", " ", m.group(1).strip())
            for f in fmts:
                try:
                    tx_date = datetime.strptime(raw_d, f).date()
                    break
                except ValueError:
                    continue
        if tx_date:
            break

    time_match = re.search(r"\b(\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?)\b", text)
    tx_time_str = time_match.group(1).strip() if time_match else None

    # 4. Extract Merchant / Receiver Name
    merchant = None
    merchant_patterns = [
        r"(?:paid\s+to|sent\s+to|payment\s+to|transferred\s+to|merchant\s*name|to)\s*[:\-]?\s*([A-Za-z0-9 &._'-]{2,50})",
    ]
    for pat in merchant_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            cand = m.group(1).strip().split("\n")[0].strip(" -.,:")
            if cand and cand.lower() not in {"bank", "account", "upi", "you", "your bank", "failed", "pending"}:
                merchant = cand[:120]
                break

    if not merchant and text:
        for line in text.splitlines():
            clean_line = line.strip()
            if 3 <= len(clean_line) <= 60 and not re.search(r"(paid|successful|completed|failed|pending|refunded|upi|utr|bank|₹|\d{6,})", clean_line, re.I):
                merchant = clean_line
                break

    category = classify_category(merchant or "", text)

    description_parts = [f"Paid via {payment_app}"]
    if merchant:
        description_parts.append(f"to {merchant}")
    if tx_time_str:
        description_parts.append(f"at {tx_time_str}")
    if tx_id:
        description_parts.append(f"(Ref: {tx_id})")
    description = " ".join(description_parts)

    score = 0.2 if text else 0.0
    if amount is not None:
        score += 0.35
    if merchant:
        score += 0.2
    if tx_date:
        score += 0.15
    if tx_id:
        score += 0.1

    return {
        "amount": amount,
        "transaction_date": tx_date or date.today(),
        "date_was_extracted": tx_date is not None,
        "merchant_name": merchant,
        "transaction_id": tx_id,
        "payment_app": payment_app,
        "payment_status": payment_status,
        "payment_description": description,
        "category": category,
        "raw_ocr_text": text,
        "confidence": round(min(1.0, score), 2),
    }


def _resolve_expense_category(db: Session, user_id: str, requested_name: str) -> Category:
    alias_map = {
        "others": ["Others", "Other"],
        "healthcare": ["Healthcare", "Medical"],
        "bills": ["Bills", "Electricity", "Internet", "Mobile Recharge"],
    }
    candidates = [requested_name] + alias_map.get(requested_name.lower(), [])
    user_cats = (
        db.query(Category)
        .filter(Category.user_id == user_id, Category.type == "EXPENSE")
        .all()
    )
    by_lower = {c.name.strip().lower(): c for c in user_cats}
    for cand in candidates:
        if cand.lower() in by_lower:
            return by_lower[cand.lower()]
    new_cat = Category(
        user_id=user_id,
        name=requested_name[:80],
        type="EXPENSE",
        color="#2563EB",
        icon="tag",
        is_default=False,
    )
    db.add(new_cat)
    db.flush()
    return new_cat


def analyze_screenshot_and_check_duplicates(
    db: Session,
    user_id: str,
    filename: str,
    mime_type: str,
    image_bytes: bytes,
    client_ocr_text: str | None = None,
    auto_save: bool = False,
) -> dict[str, Any]:
    """Run local-only OCR/NLP extraction on UPI screenshots, detect status & duplicates, and optionally auto-save."""
    file_hash = compute_sha256(image_bytes)

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img.verify()
    except Exception:
        raise ValueError("Uploaded file is not a valid image (PNG, JPG, WEBP supported).")

    ocr_chunks = []
    if client_ocr_text and client_ocr_text.strip():
        ocr_chunks.append(client_ocr_text.strip())
    local_tess = _run_local_tesseract(image_bytes)
    if local_tess:
        ocr_chunks.append(local_tess)
    png_meta = _extract_png_text_metadata(image_bytes)
    if png_meta:
        ocr_chunks.append(png_meta)

    combined_text = "\n".join(ocr_chunks).strip()
    extracted = parse_upi_ocr_text(combined_text, filename=filename)

    # Personalize category using user's AI learning rules if merchant matched prior correction
    if extracted.get("merchant_name"):
        try:
            from app.services.ai.ml_intelligence import MlIntelligenceService

            pred = MlIntelligenceService.predict_category(
                db=db,
                user_id=user_id,
                description=f"{extracted['merchant_name']} {extracted['payment_description']}",
                transaction_type="EXPENSE",
            )
            if pred.get("source") == "USER_FEEDBACK_MEMORY" and pred.get("category_name"):
                extracted["category"] = pred["category_name"]
        except Exception:
            pass

    payment_status = extracted.get("payment_status") or "UNKNOWN"

    # Duplicate detection (strictly user_id scoped)
    is_duplicate = False
    duplicate_reason = None

    dup_file = (
        db.query(PaymentScreenshot)
        .filter(
            PaymentScreenshot.user_id == user_id,
            PaymentScreenshot.file_hash == file_hash,
            PaymentScreenshot.status == "CONFIRMED",
        )
        .first()
    )
    if dup_file:
        is_duplicate = True
        duplicate_reason = "This exact payment screenshot was already imported and saved."

    tx_ref = extracted.get("transaction_id")
    if not is_duplicate and tx_ref:
        dup_ref = (
            db.query(Transaction)
            .filter(Transaction.user_id == user_id, Transaction.external_ref_id == tx_ref)
            .first()
        )
        if dup_ref:
            is_duplicate = True
            duplicate_reason = f"A transaction with UPI Reference / ID '{tx_ref}' already exists ({dup_ref.title})."

    if not is_duplicate and extracted.get("amount") and extracted.get("transaction_date"):
        amt_dec = Decimal(str(extracted["amount"])).quantize(Decimal("0.01"))
        possible_same = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.amount == amt_dec,
                Transaction.transaction_date == extracted["transaction_date"],
            )
            .first()
        )
        if possible_same:
            is_duplicate = True
            duplicate_reason = (
                f"Possible duplicate: an expense '{possible_same.title}' for ₹{float(amt_dec):,.2f} "
                f"already exists on {extracted['transaction_date'].isoformat()}."
            )

    confidence = float(extracted.get("confidence") or 0.0)
    amount_val = extracted.get("amount")

    # Safety Gate for Automatic Expense Creation
    auto_saved = False
    auto_save_reason = None
    saved_tx_id = None
    status_val = "PENDING_REVIEW"

    if payment_status in ("FAILED", "PENDING", "REFUNDED"):
        requires_attention = True
        auto_save_reason = f"Payment status is {payment_status}. Arthly did not add this as a completed expense."
    elif is_duplicate:
        requires_attention = True
        auto_save_reason = duplicate_reason or "Duplicate payment detected — skipped auto-save."
    elif amount_val is None or amount_val <= 0:
        requires_attention = True
        auto_save_reason = "Could not confidently extract payment amount. Please review and enter manually."
    elif auto_save and payment_status == "SUCCESS" and confidence >= 0.72:
        # Auto-create verified transaction cleanly via existing business rules
        cat_obj = _resolve_expense_category(db, user_id, extracted.get("category") or "Others")
        title_str = (extracted.get("merchant_name") or extracted.get("payment_description") or "UPI Payment")[:160]
        tx = Transaction(
            user_id=user_id,
            transaction_type="EXPENSE",
            title=title_str,
            amount=Decimal(str(amount_val)).quantize(Decimal("0.01")),
            category_id=cat_obj.id,
            payment_mode="UPI",
            transaction_date=extracted["transaction_date"],
            notes=extracted.get("payment_description"),
            external_ref_id=tx_ref[:128] if tx_ref else None,
            source="SCREENSHOT_AUTO",
        )
        db.add(tx)
        db.flush()

        status_val = "CONFIRMED"
        saved_tx_id = tx.id
        auto_saved = True
        requires_attention = False

        evaluate_budgets_for_user(db, user_id, tx.transaction_date.month, tx.transaction_date.year)
        tx_loaded = db.query(Transaction).options(joinedload(Transaction.category)).filter(Transaction.id == tx.id).first()
        if tx_loaded:
            check_unusual_spending(db, tx_loaded)
        create_notification(
            db=db,
            user_id=user_id,
            title=f"Auto-Added {cat_obj.name} Expense: ₹{amount_val:,.0f}",
            message=f"{title_str} via {extracted.get('payment_app') or 'UPI'} was automatically saved from your shared screenshot.",
            notification_type="SMART_CAPTURE",
            severity="success",
            action_url="/transactions",
            dedup_key=f"shot_auto:{tx.id}",
        )
    else:
        requires_attention = amount_val is None or confidence < 0.6 or payment_status != "SUCCESS"
        if auto_save and payment_status != "SUCCESS":
            auto_save_reason = "Payment status could not be verified as successful. Please review before saving."

    record = PaymentScreenshot(
        user_id=user_id,
        filename=filename[:255],
        file_hash=file_hash,
        upi_transaction_id=tx_ref[:128] if tx_ref else None,
        payment_app=extracted.get("payment_app"),
        merchant_name=extracted.get("merchant_name"),
        extracted_amount=Decimal(str(amount_val)).quantize(Decimal("0.01")) if amount_val else None,
        extracted_date=extracted.get("transaction_date"),
        extracted_category=extracted.get("category") or "Others",
        payment_description=extracted.get("payment_description"),
        raw_ocr_text=extracted.get("raw_ocr_text") or None,
        confidence_score=confidence,
        is_duplicate=is_duplicate,
        duplicate_reason=duplicate_reason,
        status=status_val,
        linked_transaction_id=saved_tx_id,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    return {
        "screenshot": record,
        "requires_attention": requires_attention,
        "date_was_extracted": bool(extracted.get("date_was_extracted")),
        "payment_status": payment_status,
        "auto_saved": auto_saved,
        "auto_save_reason": auto_save_reason,
        "saved_transaction_id": saved_tx_id,
    }
