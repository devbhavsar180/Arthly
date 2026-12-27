"""100% local, privacy-first Python merchant & category intelligence engine.

Zero external LLM APIs (never calls OpenAI, Gemini, Claude, Groq, etc.).
Priority:
1. Per-user learned mapping (`arthly_merchant_mapping`) by exact UPI ID (0.98)
2. Per-user learned mapping by normalized merchant name (0.92)
3. NPCI / ISO 18245 Merchant Category Code (`mc`) lookup (0.88)
4. Existing Arthly prioritized merchant detector (`screenshot_ocr.detect_merchant_and_category`) (0.86)
5. Local keyword rules (Fuel, Food, Groceries, Healthcare, Bills, Shopping, Entertainment, Travel, Utilities) (0.72)
6. Fallback to `Other` (0.25 -> asks user confirmation)
"""
from __future__ import annotations

import re
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.category import Category
from app.payment_intelligence.models import ArthlyMerchantMapping
from app.services.screenshot_ocr import detect_merchant_and_category

# Common ISO 18245 / NPCI Merchant Category Codes -> Arthly category names
_MCC_TO_CATEGORY: dict[str, str] = {
    "5411": "Groceries",      # Grocery stores, supermarkets
    "5422": "Groceries",      # Freezer/meat provisioners
    "5441": "Food",           # Candy/confectionery
    "5451": "Groceries",      # Dairy products
    "5462": "Food",           # Bakeries
    "5499": "Groceries",      # Convenience/specialty food
    "5541": "Travel",         # Service stations / fuel
    "5542": "Travel",         # Automated fuel dispensers
    "5812": "Food",           # Eating places, restaurants
    "5814": "Food",           # Fast food restaurants
    "5912": "Healthcare",     # Drug stores & pharmacies
    "8011": "Healthcare",     # Doctors
    "8062": "Healthcare",     # Hospitals
    "8099": "Healthcare",     # Medical services
    "4900": "Bills",          # Utilities: electric, gas, water
    "4812": "Mobile Recharge",  # Telecom equipment
    "4814": "Mobile Recharge",  # Telecom services
    "4816": "Internet",       # Computer network / ISP
    "4121": "Travel",         # Taxicabs and limousines
    "4131": "Travel",         # Bus lines
    "4111": "Travel",         # Local commuter transport
    "4511": "Travel",         # Airlines
    "7011": "Travel",         # Hotels, motels, resorts
    "5651": "Shopping",       # Clothing stores
    "5691": "Shopping",       # Apparel
    "5732": "Shopping",       # Electronics
    "5311": "Shopping",       # Department stores
    "5942": "Education",      # Book stores
    "8211": "Education",      # Schools
    "8220": "Education",      # Colleges / universities
    "8299": "Education",      # Coaching / education services
    "7832": "Entertainment",  # Motion picture theaters / cinema
    "7922": "Entertainment",  # Theatrical tickets
    "7997": "Personal",       # Gym / membership clubs
    "7230": "Personal",       # Barber / beauty shops
}

# Fallback aliases when resolving category names strictly against user's Category rows
_CATEGORY_ALIASES: dict[str, list[str]] = {
    "fuel": ["Fuel", "Petrol", "Travel"],
    "petrol": ["Petrol", "Fuel", "Travel"],
    "travel": ["Travel", "Transportation"],
    "food": ["Food", "Food & Dining", "Dining"],
    "groceries": ["Groceries", "Grocery"],
    "healthcare": ["Healthcare", "Medical"],
    "medical": ["Medical", "Healthcare"],
    "bills": ["Bills", "Electricity", "Utilities"],
    "utilities": ["Bills", "Mobile Recharge", "Internet", "Electricity"],
    "mobile recharge": ["Mobile Recharge", "Bills"],
    "internet": ["Internet", "Bills"],
    "shopping": ["Shopping"],
    "entertainment": ["Entertainment"],
    "education": ["Education"],
    "personal": ["Personal"],
    "other": ["Other", "Others"],
}

_LOCAL_KEYWORD_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("Travel", re.compile(r"\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian\s*oil|shell|cng|pump|filling\s*station|cab|taxi|auto|rickshaw|rapido|uber|ola|hotel|resort|lodge|irctc|metro|toll|fastag)\b", re.I)),
    ("Groceries", re.compile(r"\b(grocer|kirana|supermarket|mart|dmart|zepto|blinkit|instamart|bigbasket|jiomart|dairy|amul|vegetables|fruits|ration|provisions)\b", re.I)),
    ("Food", re.compile(r"\b(restaurant|cafe|coffee|chai|tea|tea\s*stall|hotel\s+.*food|bakery|sweet|mithai|dhaba|biryani|pizza|burger|bistro|canteen|mess|tiffin|juice|snacks|dining)\b", re.I)),
    ("Healthcare", re.compile(r"\b(medical|pharmacy|chemist|apollo|medplus|1mg|pharmeasy|hospital|clinic|doctor|dr\.|pathology|diagnostic|dental|lab)\b", re.I)),
    ("Bills", re.compile(r"\b(electric|power|torrent|bescom|msedcl|adani|tata\s*power|gas\s*bill|water\s*bill|broadband|wifi|recharge|jio|airtel|vodafone|bsnl|dth|maintenance)\b", re.I)),
    ("Entertainment", re.compile(r"\b(cinema|movie|pvr|inox|cinepolis|bookmyshow|theatre|theater|game|bowling|amusement)\b", re.I)),
    ("Shopping", re.compile(r"\b(garment|fashion|apparel|clothes|textile|shoes|footwear|electronics|mobile\s*shop|mall|zudio|westside|reliance\s*trends|jewel|boutique|store)\b", re.I)),
    ("Education", re.compile(r"\b(school|college|tuition|coaching|academy|institute|university|books|stationery|fees)\b", re.I)),
    ("Personal", re.compile(r"\b(salon|barber|parlour|parlor|spa|gym|fitness|haircut|laundry|dry\s*clean)\b", re.I)),
]


def _resolve_user_expense_category(
    db: Session, user_id: str, target_name: str
) -> tuple[str | None, str]:
    cats = (
        db.query(Category)
        .filter(Category.user_id == user_id, Category.type == "EXPENSE")
        .all()
    )
    if not cats:
        return None, target_name

    by_low = {c.name.strip().lower(): c for c in cats}
    candidates = [target_name] + _CATEGORY_ALIASES.get(target_name.strip().lower(), [])
    for cand in candidates:
        found = by_low.get(cand.strip().lower())
        if found:
            return found.id, found.name

    for fallback in ("other", "others"):
        if fallback in by_low:
            f = by_low[fallback]
            return f.id, f.name
    return cats[0].id, cats[0].name


def detect_expense_category(
    db: Session,
    user_id: str,
    *,
    merchant_name: str | None = None,
    merchant_upi_id: str | None = None,
    merchant_code: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    """Identify best matching EXPENSE category strictly locally with confidence score."""
    vpa_low = (merchant_upi_id or "").strip().lower()
    name_clean = (merchant_name or "").strip()
    name_low = name_clean.lower()

    # 1. Exact user-learned UPI ID mapping (highest confidence)
    if vpa_low:
        mapped = (
            db.query(ArthlyMerchantMapping)
            .filter(
                ArthlyMerchantMapping.user_id == user_id,
                ArthlyMerchantMapping.merchant_upi_id == vpa_low,
            )
            .first()
        )
        if mapped and mapped.category:
            return {
                "category_id": mapped.category.id,
                "category_name": mapped.category.name,
                "confidence_score": 0.98,
                "reason": "Learned from your previous categorization for this UPI ID.",
                "needs_confirmation": False,
            }

    # 2. User-learned merchant name mapping
    if name_low:
        mapped_name = (
            db.query(ArthlyMerchantMapping)
            .filter(
                ArthlyMerchantMapping.user_id == user_id,
                func.lower(ArthlyMerchantMapping.merchant_name) == name_low,
            )
            .order_by(ArthlyMerchantMapping.usage_count.desc())
            .first()
        )
        if mapped_name and mapped_name.category:
            return {
                "category_id": mapped_name.category.id,
                "category_name": mapped_name.category.name,
                "confidence_score": 0.92,
                "reason": "Learned from your previous categorization for this merchant.",
                "needs_confirmation": False,
            }

    # 3. NPCI / ISO 18245 Merchant Category Code (`mc`)
    if merchant_code and merchant_code.strip() in _MCC_TO_CATEGORY:
        cat_target = _MCC_TO_CATEGORY[merchant_code.strip()]
        cid, cname = _resolve_user_expense_category(db, user_id, cat_target)
        return {
            "category_id": cid,
            "category_name": cname,
            "confidence_score": 0.88,
            "reason": f"Matched official merchant category code (MCC {merchant_code.strip()}).",
            "needs_confirmation": False,
        }

    # 4. Existing Arthly prioritized merchant rules (Zepto/Blinkit/Instamart->Groceries, Rapido/Uber/Ola->Travel)
    combined = " ".join(p for p in (name_clean, vpa_low, note or "") if p)
    canon_merchant, ocr_cat = detect_merchant_and_category(name_clean, combined)
    if canon_merchant and ocr_cat and ocr_cat != "Others":
        cid, cname = _resolve_user_expense_category(db, user_id, ocr_cat)
        return {
            "category_id": cid,
            "category_name": cname,
            "confidence_score": 0.86,
            "reason": f"Matched known merchant '{canon_merchant}'.",
            "needs_confirmation": False,
        }

    # 5. Local keyword rules
    for target_cat, pat in _LOCAL_KEYWORD_RULES:
        if pat.search(combined):
            cid, cname = _resolve_user_expense_category(db, user_id, target_cat)
            return {
                "category_id": cid,
                "category_name": cname,
                "confidence_score": 0.72,
                "reason": f"Matched merchant keyword for {cname}.",
                "needs_confirmation": False,
            }

    # 6. Unknown merchant — ask user for confirmation instead of guessing
    cid, cname = _resolve_user_expense_category(db, user_id, "Other")
    return {
        "category_id": cid,
        "category_name": cname,
        "confidence_score": 0.25,
        "reason": "Unknown merchant — please confirm or choose the right category.",
        "needs_confirmation": True,
    }


def learn_merchant_mapping(
    db: Session,
    user_id: str,
    *,
    merchant_name: str | None,
    merchant_upi_id: str | None,
    category_id: str,
) -> bool:
    """Persist or update a per-user merchant/UPI -> category mapping privately."""
    vpa_low = (merchant_upi_id or "").strip().lower() or None
    name_clean = (merchant_name or "").strip()[:160] or None
    if not vpa_low and not name_clean:
        return False

    existing = None
    if vpa_low:
        existing = (
            db.query(ArthlyMerchantMapping)
            .filter(
                ArthlyMerchantMapping.user_id == user_id,
                ArthlyMerchantMapping.merchant_upi_id == vpa_low,
            )
            .first()
        )
    elif name_clean:
        existing = (
            db.query(ArthlyMerchantMapping)
            .filter(
                ArthlyMerchantMapping.user_id == user_id,
                func.lower(ArthlyMerchantMapping.merchant_name) == name_clean.lower(),
            )
            .first()
        )

    if existing:
        existing.category_id = category_id
        existing.usage_count = int(existing.usage_count or 0) + 1
        if name_clean and not existing.merchant_name:
            existing.merchant_name = name_clean
        return True

    db.add(
        ArthlyMerchantMapping(
            user_id=user_id,
            merchant_name=name_clean,
            merchant_upi_id=vpa_low,
            category_id=category_id,
            usage_count=1,
        )
    )
    return True
