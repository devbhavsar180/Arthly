import difflib
import hashlib
import io
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from collections import OrderedDict
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from PIL import Image, ImageFilter, ImageOps, ImageStat
from sqlalchemy.orm import Session

from app.models.finance_plus import PaymentScreenshot
from app.models.transaction import Transaction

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

# Prioritized merchant rules: (canonical_name, category, compiled_patterns)
# IMPORTANT: Compound / specific merchants (e.g. Swiggy Instamart, Amazon Fresh, JioMart)
# MUST appear BEFORE parent brands (Swiggy, Amazon, Jio).
# IMPORTANT: Rapido MUST strictly map to Travel (never Groceries).
_RAW_MERCHANT_RULES: list[tuple[str, str, list[str]]] = [
    # --- Groceries (specific compound brands FIRST) ---
    ("Swiggy Instamart", "Groceries", [r"\bswiggy\s*instamart\b", r"\binstamart\b"]),
    ("Amazon Fresh", "Groceries", [r"\bamazon\s*fresh\b"]),
    ("Flipkart Grocery", "Groceries", [r"\bflipkart\s*(?:grocery|supermart|minutes)\b"]),
    ("Zepto", "Groceries", [r"\bzepto(?:\s*(?:now|marketplace|cafe|pass))?\b"]),
    ("Blinkit", "Groceries", [r"\bblinkit\b", r"\bgrofers\b", r"\bzomato\s*blinkit\b"]),
    ("BigBasket", "Groceries", [r"\bbig\s*basket\b", r"\bbb\s*now\b", r"\bbb\s*daily\b", r"\bbigbasket\b"]),
    ("JioMart", "Groceries", [r"\bjio\s*mart\b", r"\bjiomart\b"]),
    ("DMart", "Groceries", [r"\bd\s*[- ]?\s*mart\b", r"\bavenue\s*supermarts?\b"]),
    ("Reliance Smart", "Groceries", [r"\breliance\s*(?:fresh|smart)\b", r"\bsmart\s*bazaar\b"]),
    ("More Supermarket", "Groceries", [r"\bmore\s*(?:supermarket|retail|megastore)\b"]),
    ("Spencer's", "Groceries", [r"\bspencer(?:'s|s)?\b"]),
    ("Nature's Basket", "Groceries", [r"\bnature(?:'s|s)?\s*basket\b"]),
    ("Star Bazaar", "Groceries", [r"\bstar\s*bazaar\b"]),
    ("Milkbasket", "Groceries", [r"\bmilk\s*basket\b"]),
    ("Country Delight", "Groceries", [r"\bcountry\s*delight\b"]),
    ("Licious", "Groceries", [r"\blicious\b"]),
    ("FreshToHome", "Groceries", [r"\bfresh\s*to\s*home\b"]),
    ("Dunzo", "Groceries", [r"\bdunzo\b"]),

    # --- Travel / Transportation (Rapido, Uber, Ola strictly Travel!) ---
    ("Rapido", "Travel", [r"\brapido(?:\s*(?:bike|auto|cab|taxi|ride|captain))?\b", r"\broppen\s*transportation\b"]),
    ("Uber", "Travel", [r"\buber(?:\s*(?:india|auto|moto|cab|rides?|premier|go|xl))?\b"]),
    ("Ola", "Travel", [r"\bola(?:\s*(?:cabs?|auto|bike|mini|prime|electric|money\s*ride|s1))?\b", r"\bani\s*technologies\b"]),
    ("Namma Yatri", "Travel", [r"\bnamma\s*yatri\b"]),
    ("inDrive", "Travel", [r"\bindrive\b", r"\bindriver\b"]),
    ("BluSmart", "Travel", [r"\bblusmart\b", r"\bblu\s*smart\b"]),
    ("Meru Cabs", "Travel", [r"\bmeru(?:\s*cabs?)?\b"]),
    ("Jugnoo", "Travel", [r"\bjugnoo\b"]),
    ("Porter", "Travel", [r"\bporter\b"]),
    ("IRCTC", "Travel", [r"\birctc\b", r"\bindian\s*railways?\b"]),
    ("RedBus", "Travel", [r"\bred\s*bus\b", r"\bredbus\b"]),
    ("AbhiBus", "Travel", [r"\babhi\s*bus\b"]),
    ("MakeMyTrip", "Travel", [r"\bmake\s*my\s*trip\b", r"\bmmt\b"]),
    ("Goibibo", "Travel", [r"\bgoibibo\b"]),
    ("Cleartrip", "Travel", [r"\bcleartrip\b"]),
    ("IndiGo", "Travel", [r"\bindigo\b", r"\binterglobe\s*aviation\b"]),
    ("Air India", "Travel", [r"\bair\s*india\b"]),
    ("Vistara", "Travel", [r"\bvistara\b"]),
    ("Akasa Air", "Travel", [r"\bakasa(?:\s*air)?\b"]),
    ("SpiceJet", "Travel", [r"\bspicejet\b"]),
    ("HPCL", "Travel", [r"\bhpcl\b", r"\bhindustan\s*petroleum\b"]),
    ("BPCL", "Travel", [r"\bbpcl\b", r"\bbharat\s*petroleum\b"]),
    ("IndianOil", "Travel", [r"\bindian\s*oil\b", r"\biocl\b"]),
    ("Shell", "Travel", [r"\bshell\s*(?:petrol|fuel|station|india)?\b"]),
    ("FASTag", "Travel", [r"\bfastag\b"]),

    # --- Food (after Swiggy Instamart!) ---
    ("Swiggy", "Food", [r"\bswiggy\b"]),
    ("Zomato", "Food", [r"\bzomato\b"]),
    ("Domino's", "Food", [r"\bdomino(?:'s|s)?\b"]),
    ("Pizza Hut", "Food", [r"\bpizza\s*hut\b"]),
    ("McDonald's", "Food", [r"\bmcdonald(?:'s|s)?\b"]),
    ("KFC", "Food", [r"\bkfc\b"]),
    ("Burger King", "Food", [r"\bburger\s*king\b"]),
    ("Subway", "Food", [r"\bsubway\b"]),
    ("Starbucks", "Food", [r"\bstarbucks\b"]),
    ("Haldiram's", "Food", [r"\bhaldiram(?:'s|s)?\b"]),
    ("Chai Point", "Food", [r"\bchai\s*point\b"]),
    ("Baskin Robbins", "Food", [r"\bbaskin\s*robbins\b"]),

    # --- Shopping (after Amazon Fresh / Flipkart Grocery!) ---
    ("Amazon", "Shopping", [r"\bamazon(?!\s*pay)(?!\s*fresh)\b"]),
    ("Flipkart", "Shopping", [r"\bflipkart\b"]),
    ("Myntra", "Shopping", [r"\bmyntra\b"]),
    ("Ajio", "Shopping", [r"\bajio\b"]),
    ("Nykaa", "Shopping", [r"\bnykaa\b"]),
    ("Meesho", "Shopping", [r"\bmeesho\b"]),
    ("Tata CLiQ", "Shopping", [r"\btata\s*cliq\b"]),
    ("Decathlon", "Shopping", [r"\bdecathlon\b"]),
    ("Westside", "Shopping", [r"\bwestside\b"]),
    ("Zudio", "Shopping", [r"\bzudio\b"]),
    ("Pantaloons", "Shopping", [r"\bpantaloons\b"]),
    ("Croma", "Shopping", [r"\bcroma\b"]),
    ("Vijay Sales", "Shopping", [r"\bvijay\s*sales\b"]),
    ("IKEA", "Shopping", [r"\bikea\b"]),

    # --- Entertainment ---
    ("BookMyShow", "Entertainment", [r"\bbook\s*my\s*show\b", r"\bbms\b"]),
    ("PVR INOX", "Entertainment", [r"\bpvr\b", r"\binox\b"]),
    ("Cinepolis", "Entertainment", [r"\bcinepolis\b"]),
    ("Netflix", "Entertainment", [r"\bnetflix\b"]),
    ("Prime Video", "Entertainment", [r"\bprime\s*video\b"]),
    ("Hotstar", "Entertainment", [r"\bhotstar\b", r"\bjio\s*hotstar\b"]),
    ("Spotify", "Entertainment", [r"\bspotify\b"]),
    ("YouTube", "Entertainment", [r"\byoutube\b"]),
    ("SonyLIV", "Entertainment", [r"\bsony\s*liv\b"]),
    ("ZEE5", "Entertainment", [r"\bzee\s*5\b"]),

    # --- Healthcare ---
    ("Apollo Pharmacy", "Healthcare", [r"\bapollo(?:\s*(?:pharmacy|hospital|diagnostics|clinic))?\b"]),
    ("PharmEasy", "Healthcare", [r"\bpharmeasy\b", r"\bpharm\s*easy\b"]),
    ("Tata 1mg", "Healthcare", [r"\btata\s*1mg\b", r"\b1mg\b"]),
    ("Netmeds", "Healthcare", [r"\bnetmeds\b"]),
    ("MedPlus", "Healthcare", [r"\bmedplus\b"]),
    ("Thyrocare", "Healthcare", [r"\bthyrocare\b"]),
    ("Dr Lal PathLabs", "Healthcare", [r"\blal\s*pathlabs?\b"]),

    # --- Bills & Utilities (after JioMart / JioCinema / JioHotstar!) ---
    ("Jio", "Bills", [r"\bjio(?:\s*(?:recharge|fiber|telecom|prepaid|postpaid))?\b"]),
    ("Airtel", "Bills", [r"\bairtel\b"]),
    ("Vodafone Idea", "Bills", [r"\bvodafone\b", r"\bvi\s*(?:recharge|prepaid|postpaid|bill)\b", r"\bbsnl\b"]),
    ("Torrent Power", "Bills", [r"\btorrent\s*power\b"]),
    ("Adani Electricity", "Bills", [r"\badani\s*electricity\b"]),
    ("BESCOM", "Bills", [r"\bbescom\b"]),
    ("MSEDCL", "Bills", [r"\bmsedcl\b", r"\bmahavitaran\b"]),
    ("Tata Power", "Bills", [r"\btata\s*power\b"]),
    ("Mahanagar Gas", "Bills", [r"\bmahanagar\s*gas\b"]),
    ("ACT Fibernet", "Bills", [r"\bact\s*fibernet\b"]),
    ("Tata Play", "Bills", [r"\btata\s*play\b", r"\btata\s*sky\b"]),
    ("LIC", "Bills", [r"\blic(?:\s*india|\s*premium)?\b"]),

    # --- Education ---
    ("Udemy", "Education", [r"\budemy\b"]),
    ("Coursera", "Education", [r"\bcoursera\b"]),
    ("upGrad", "Education", [r"\bupgrad\b"]),
    ("Unacademy", "Education", [r"\bunacademy\b"]),
    ("Physics Wallah", "Education", [r"\bphysics\s*wallah\b"]),
]

MERCHANT_RULES: list[tuple[str, str, list[re.Pattern[str]]]] = [
    (name, cat, [re.compile(p, re.IGNORECASE) for p in pats])
    for name, cat, pats in _RAW_MERCHANT_RULES
]

# Fuzzy merchant tokens for common OCR typos / user misspellings
_FUZZY_MERCHANT_MAP: dict[str, tuple[str, str]] = {
    "zepto": ("Zepto", "Groceries"),
    "instamart": ("Swiggy Instamart", "Groceries"),
    "blinkit": ("Blinkit", "Groceries"),
    "grofers": ("Blinkit", "Groceries"),
    "bigbasket": ("BigBasket", "Groceries"),
    "jiomart": ("JioMart", "Groceries"),
    "dmart": ("DMart", "Groceries"),
    "dunzo": ("Dunzo", "Groceries"),
    "licious": ("Licious", "Groceries"),
    "rapido": ("Rapido", "Travel"),
    "uber": ("Uber", "Travel"),
    "olacabs": ("Ola", "Travel"),
    "indrive": ("inDrive", "Travel"),
    "blusmart": ("BluSmart", "Travel"),
    "redbus": ("RedBus", "Travel"),
    "makemytrip": ("MakeMyTrip", "Travel"),
    "goibibo": ("Goibibo", "Travel"),
    "swiggy": ("Swiggy", "Food"),
    "zomato": ("Zomato", "Food"),
    "dominos": ("Domino's", "Food"),
    "starbucks": ("Starbucks", "Food"),
    "amazon": ("Amazon", "Shopping"),
    "flipkart": ("Flipkart", "Shopping"),
    "myntra": ("Myntra", "Shopping"),
    "nykaa": ("Nykaa", "Shopping"),
    "meesho": ("Meesho", "Shopping"),
    "netflix": ("Netflix", "Entertainment"),
    "hotstar": ("Hotstar", "Entertainment"),
    "spotify": ("Spotify", "Entertainment"),
    "bookmyshow": ("BookMyShow", "Entertainment"),
    "pharmeasy": ("PharmEasy", "Healthcare"),
    "netmeds": ("Netmeds", "Healthcare"),
    "medplus": ("MedPlus", "Healthcare"),
    "airtel": ("Airtel", "Bills"),
}
_FUZZY_KEYS = list(_FUZZY_MERCHANT_MAP.keys())

# Word-boundary category fallback keywords (ordered to avoid false positives!)
_RAW_CATEGORY_KEYWORDS: list[tuple[str, list[str]]] = [
    ("Groceries", [
        r"\bgrocer(?:y|ies)\b", r"\bkirana\b", r"\bsupermarket\b", r"\bhypermarket\b",
        r"\bvegetables?\b", r"\bfruits?\b", r"\bmilk\b", r"\bamul\b", r"\bdairy\b",
        r"\bration\b", r"\bprovisions?\b", r"\bfresh\s*produce\b",
    ]),
    ("Travel", [
        r"\bpetrol\b", r"\bdiesel\b", r"\bfuel\b", r"\bmetro\b", r"\brailways?\b",
        r"\bflight\b", r"\btoll\b", r"\bcab\b", r"\btaxi\b", r"\brickshaw\b",
        r"\bauto\s*(?:rickshaw|ride|fare)\b", r"\bparking\b", r"\bbike\s*ride\b",
        r"\bbus\s*(?:ticket|fare|booking)\b", r"\btrain\s*(?:ticket|fare|booking)\b",
        r"\btrip\b", r"\bride\s*fare\b",
    ]),
    ("Food", [
        r"\bpizza\b", r"\bburger\b", r"\bcafe\b", r"\bcoffee\b", r"\bchai\b",
        r"\btea\b", r"\brestaurant\b", r"\bdining\b", r"\bbiryani\b", r"\bbakery\b",
        r"\bsweets?\b", r"\bsnacks?\b", r"\bdhaba\b", r"\bbistro\b", r"\blunch\b",
        r"\bdinner\b", r"\bbreakfast\b", r"\bmeal\b",
    ]),
    ("Shopping", [
        r"\bclothing\b", r"\bfashion\b", r"\belectronics\b", r"\bmall\b",
        r"\bapparel\b", r"\bfootwear\b", r"\bshopping\b", r"\bstore\b",
    ]),
    ("Entertainment", [
        r"\bcinema\b", r"\bmovie\b", r"\bconcert\b", r"\bgaming\b",
        r"\bplaystation\b", r"\bsteam\b", r"\bshow\s*tickets?\b",
    ]),
    ("Bills", [
        r"\belectricity\b", r"\bpower\s*bill\b", r"\bbroadband\b", r"\bwifi\b",
        r"\brecharge\b", r"\bdth\b", r"\bwater\s*bill\b", r"\butility\b",
        r"\brent\b", r"\bmaintenance\b", r"\bcredit\s*card\s*bill\b", r"\bemi\b",
        r"\binsurance\b", r"\bgas\s*bill\b", r"\bmobile\s*bill\b", r"\bpostpaid\b",
    ]),
    ("Healthcare", [
        r"\bhospital\b", r"\bclinic\b", r"\bpharmacy\b", r"\bmedical\b",
        r"\bchemist\b", r"\bdoctor\b", r"\bdr\.\s*[a-z]", r"\bpathology\b",
        r"\bdiagnostics?\b", r"\bdental\b", r"\bmedicine\b", r"\blab\s*test\b",
    ]),
    ("Education", [
        r"\bschool\b", r"\bcollege\b", r"\buniversity\b", r"\btuition\b",
        r"\bcoaching\b", r"\bexam\s*fee\b", r"\bstationery\b", r"\blibrary\b",
        r"\bcourse\b", r"\bworkshop\b", r"\bschool\s*fees?\b",
    ]),
]
CATEGORY_KEYWORD_PATTERNS: list[tuple[str, list[re.Pattern[str]]]] = [
    (cat, [re.compile(p, re.IGNORECASE) for p in pats]) for cat, pats in _RAW_CATEGORY_KEYWORDS
]

# Pre-compiled receipt parsing regexes (avoids recompiling on every request)
_TX_ID_PATTERNS = [
    re.compile(
        r"(?:upi\s*(?:transaction|txn)?\s*(?:id|ref(?:erence)?(?:\s*no\.?)?)|utr(?:\s*no\.?)?|transaction\s*id|order\s*id|txn\s*id|ref(?:erence)?\s*(?:no|number|id))\s*[:\-#]?\s*([A-Za-z0-9\-_]{8,36})",
        re.IGNORECASE,
    ),
    re.compile(r"\b([0-9]{12})\b"),
    re.compile(r"\b(CICAg[A-Za-z0-9_-]{6,30})\b"),
]
# Ranked amount extraction regexes (avoids picking up subtotals, MRP, discounts, or fees!)
_AMOUNT_NOISE_LINE_RE = re.compile(
    r"\b(?:you\s+saved|saved|save\s+₹|save\s+rs|savings?|discount|coupon|promo|cashback|mrp|"
    r"sub\s*total|subtotal|item\s*total|items\s*total|bag\s*total|product\s*total|"
    r"delivery\s*fee|delivery\s*charge|handling\s*fee|platform\s*fee|packing\s*fee|"
    r"packaging|small\s*cart\s*fee|surge\s*fee|rain\s*fee|gst|cgst|sgst|tax|taxes|"
    r"wallet\s*balance|available\s*balance|closing\s*balance|balance|supercoins?|coins?|"
    r"free\s*delivery|off\s+on|minimum\s*order|cashback\s*up\s*to)\b",
    re.IGNORECASE,
)
_FINAL_PAID_AMT_RE = re.compile(
    r"(?:you\s*paid|amount\s*paid|total\s*paid|grand\s*total|net\s*payable|to\s*pay|"
    r"bill\s*paid|final\s*(?:amount|total|bill)|total\s*fare|ride\s*fare|trip\s*fare|"
    r"amount\s*(?:debited|credited|received|sent)|money\s*(?:sent|received)|"
    r"paid\s*successfully|debited|credited|paid)\s*[:\-]?\s*(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
    re.IGNORECASE,
)
_ORDER_TOTAL_AMT_RE = re.compile(
    r"(?:order\s*total|bill\s*amount|total\s*amount|total\s*bill|total\s*payable|total)\s*[:\-]?\s*(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
    re.IGNORECASE,
)
_LABELED_AMT_PATTERNS = [
    _ORDER_TOTAL_AMT_RE,
    re.compile(
        r"(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:paid|amount|debited|sent|received|credited|grand\s*total|total\s*paid|fare)\s*[:\-]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b",
        re.IGNORECASE,
    ),
]
_FAILED_STATUS_RE = re.compile(
    r"\b(?:payment\s+failed|transaction\s+failed|txn\s+failed|order\s+failed|"
    r"failed|declined|unsuccessful|cancelled|canceled|rejected|"
    r"could\s+not\s+be\s+completed|payment\s+reversed|not\s+completed)\b",
    re.IGNORECASE,
)
_REFUNDED_STATUS_RE = re.compile(
    r"\b(?:refund\s+(?:successful|completed|processed|credited|initiated)|refunded)\b",
    re.IGNORECASE,
)
_PENDING_STATUS_RE = re.compile(
    r"\b(?:payment\s+pending|pending|processing|in\s+progress|awaiting\s+confirmation|"
    r"awaiting\s+payment|under\s+process)\b",
    re.IGNORECASE,
)
_SUCCESS_STATUS_RE = re.compile(
    r"\b(?:payment\s+successful|paid\s+successfully|transaction\s+successful|"
    r"order\s+(?:confirmed|delivered|placed|completed)|ride\s+completed|trip\s+completed|"
    r"money\s+sent|completed|successful|paid\s+to|debited\s+from|credited\s+to|"
    r"received\s+from|bill\s+paid|thank\s+you\s+for\s+(?:your\s+)?order)\b",
    re.IGNORECASE,
)
_DATE_PATTERNS: list[tuple[re.Pattern[str], list[str]]] = [
    (re.compile(r"\b(\d{4}-\d{2}-\d{2})\b"), ["%Y-%m-%d"]),
    (re.compile(r"\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b"), ["%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y"]),
    (
        re.compile(r"\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*,?\s+\d{2,4})\b", re.IGNORECASE),
        ["%d %b %Y", "%d %B %Y", "%d %b, %Y", "%d %B, %Y", "%d %b %y", "%d %B %y"],
    ),
    (
        re.compile(r"\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b", re.IGNORECASE),
        ["%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y"],
    ),
]
_TIME_PATTERNS = [
    re.compile(r"\b(\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm))\b", re.IGNORECASE),
    re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)(?:\s*hrs)?\b", re.IGNORECASE),
]
_MERCHANT_LABEL_PATTERNS = [
    re.compile(
        r"(?:paid\s+to|sent\s+to|received\s+from|payment\s+to|transferred\s+to|merchant\s*name|order\s+from|ordered\s+from|billed\s+by|to)\s*[:\-]?\s*([A-Za-z0-9 &._'\-]{2,60})",
        re.IGNORECASE,
    ),
]
_INCOME_SIGNAL_RE = re.compile(
    r"\b(received\s+from|money\s+received|credited(?:\s+to|\s+with|\s+by)?|refund(?:ed)?|cashback\s+received|payment\s+received|deposit(?:ed)?)\b",
    re.IGNORECASE,
)
_EXPENSE_SIGNAL_RE = re.compile(
    r"\b(paid\s+to|payment\s+to|sent\s+to|debited|order\s+confirmed|order\s+delivered|ride\s+completed|trip\s+fare|bill\s+paid|you\s+paid|completed\s+payment)\b",
    re.IGNORECASE,
)
_GENERIC_MERCHANT_NAMES = {
    "bank", "account", "upi", "you", "your bank", "self", "wallet",
    "payment", "successful", "completed", "transaction", "order", "total",
}

# Bounded thread-safe LRU caches to eliminate repeated OCR & merchant lookups
_CACHE_LOCK = threading.Lock()
_OCR_TEXT_CACHE: OrderedDict[str, str] = OrderedDict()
_OCR_CACHE_MAX = 256
_GROQ_RESULT_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_GROQ_CACHE_MAX = 256
_MERCHANT_CACHE: OrderedDict[str, tuple[str | None, str]] = OrderedDict()
_MERCHANT_CACHE_MAX = 512

# Resolved local Tesseract binary path (cached once per process)
_TESS_RESOLVED = False
_TESS_BIN: str | None = None
_RAPID_OCR_CHECKED = False
_RAPID_OCR_ENGINE: Any = None


def _get_tesseract_bin() -> str | None:
    global _TESS_RESOLVED, _TESS_BIN
    if _TESS_RESOLVED:
        return _TESS_BIN
    _TESS_BIN = shutil.which("tesseract")
    if not _TESS_BIN:
        for candidate in (
            r"C:\Program Files\Tesseract-OCR\tesseract.exe",
            r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        ):
            if os.path.exists(candidate):
                _TESS_BIN = candidate
                break
    _TESS_RESOLVED = True
    return _TESS_BIN


def _get_rapidocr_engine() -> Any:
    """Optionally use local RapidOCR ONNX engine ONLY if installed; zero external APIs."""
    global _RAPID_OCR_CHECKED, _RAPID_OCR_ENGINE
    if _RAPID_OCR_CHECKED:
        return _RAPID_OCR_ENGINE
    try:
        from rapidocr_onnxruntime import RapidOCR  # type: ignore[import-not-found]
        _RAPID_OCR_ENGINE = RapidOCR()
    except Exception:
        _RAPID_OCR_ENGINE = None
    _RAPID_OCR_CHECKED = True
    return _RAPID_OCR_ENGINE


def _cache_get(cache: OrderedDict, key: str):
    with _CACHE_LOCK:
        if key in cache:
            cache.move_to_end(key)
            return cache[key]
    return None


def _cache_set(cache: OrderedDict, key: str, value: Any, max_size: int) -> None:
    with _CACHE_LOCK:
        cache[key] = value
        cache.move_to_end(key)
        while len(cache) > max_size:
            cache.popitem(last=False)


def compute_sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _detect_payment_app(text: str, filename: str = "") -> str:
    combined = f"{text}\n{filename}".lower()
    if "google pay" in combined or "gpay" in combined or "tez" in combined or "cicag" in combined:
        return "Google Pay"
    if "phonepe" in combined or "phone pe" in combined:
        return "PhonePe"
    if "paytm" in combined:
        return "Paytm"
    if "bhim" in combined:
        return "BHIM UPI"
    if "amazon pay" in combined:
        return "Amazon Pay"
    if "cred" in combined and ("cred pay" in combined or "paid via cred" in combined or "cred.club" in combined):
        return "CRED"
    if "navi" in combined and "upi" in combined:
        return "Navi UPI"
    if "mobikwik" in combined:
        return "MobiKwik"
    if "super.money" in combined or "supermoney" in combined:
        return "super.money"
    return "UPI"


def _detect_payment_mode(text: str) -> str:
    low = (text or "").lower()
    if re.search(r"\bcredit\s*card\b", low):
        return "Credit Card"
    if re.search(r"\bdebit\s*card\b", low):
        return "Debit Card"
    if re.search(r"\b(?:upi|gpay|google\s*pay|phonepe|paytm|bhim|utr|@ok|@ybl|@ibl|@paytm)\b", low):
        return "UPI"
    if re.search(r"\bcash\s*on\s*delivery\b|\bpaid\s+(?:in|by)\s+cash\b", low):
        return "Cash"
    return "UPI"


def detect_payment_status(text: str) -> str:
    """Classify screenshot payment status: FAILED | REFUNDED | PENDING | SUCCESS | UNKNOWN."""
    raw = (text or "").strip()
    if not raw:
        return "UNKNOWN"
    if _FAILED_STATUS_RE.search(raw):
        return "FAILED"
    if _REFUNDED_STATUS_RE.search(raw):
        return "REFUNDED"
    if _PENDING_STATUS_RE.search(raw):
        return "PENDING"
    if _SUCCESS_STATUS_RE.search(raw):
        return "SUCCESS"
    return "UNKNOWN"


def _detect_transaction_type(text: str) -> str:
    """Detect whether screenshot represents an EXPENSE or INCOME."""
    if _INCOME_SIGNAL_RE.search(text or "") and not re.search(r"\bpaid\s+to\b", text or "", re.IGNORECASE):
        return "INCOME"
    if _EXPENSE_SIGNAL_RE.search(text or ""):
        return "EXPENSE"
    return "EXPENSE"


def detect_merchant_and_category(merchant_or_desc: str, raw_text: str = "") -> tuple[str | None, str]:
    """Identify canonical merchant name and category using prioritized patterns + fuzzy cache.

    Strictly guarantees:
    - Swiggy Instamart -> Groceries (NOT Food)
    - Zepto / Blinkit / BigBasket / JioMart -> Groceries
    - Rapido / Uber / Ola -> Travel (NOT Groceries)
    """
    combined = f"{merchant_or_desc or ''}\n{raw_text or ''}".strip()
    if not combined:
        return None, "Others"

    cache_key = hashlib.blake2b(combined[:600].lower().encode("utf-8", errors="ignore"), digest_size=12).hexdigest()
    cached = _cache_get(_MERCHANT_CACHE, cache_key)
    if cached is not None:
        return cached

    # 1. Exact prioritized merchant regex matching (compound merchants first)
    for canonical, cat, patterns in MERCHANT_RULES:
        for pat in patterns:
            if pat.search(combined):
                result = (canonical, cat)
                _cache_set(_MERCHANT_CACHE, cache_key, result, _MERCHANT_CACHE_MAX)
                return result

    # 2. Fuzzy typo matching on candidate merchant tokens (handles OCR glitches like zpeto/blnkit/rapldo)
    tokens = re.findall(r"[a-zA-Z]{4,18}", (merchant_or_desc or combined[:240]).lower())
    for tok in tokens:
        if tok in {"paid", "from", "with", "bank", "order", "total", "amount", "date", "time", "success", "payment", "completed", "transaction", "received", "credited", "debited"}:
            continue
        match = difflib.get_close_matches(tok, _FUZZY_KEYS, n=1, cutoff=0.82)
        if match:
            result = _FUZZY_MERCHANT_MAP[match[0]]
            _cache_set(_MERCHANT_CACHE, cache_key, result, _MERCHANT_CACHE_MAX)
            return result

    # 3. Word-boundary category keyword fallback
    for cat_name, patterns in CATEGORY_KEYWORD_PATTERNS:
        for pat in patterns:
            if pat.search(combined):
                result = (merchant_or_desc.strip()[:120] if merchant_or_desc else None, cat_name)
                _cache_set(_MERCHANT_CACHE, cache_key, result, _MERCHANT_CACHE_MAX)
                return result

    result = (merchant_or_desc.strip()[:120] if merchant_or_desc else None, "Others")
    _cache_set(_MERCHANT_CACHE, cache_key, result, _MERCHANT_CACHE_MAX)
    return result


def classify_category(merchant_or_desc: str, raw_text: str = "") -> str:
    """Backward-compatible wrapper returning only the category name."""
    _, category = detect_merchant_and_category(merchant_or_desc, raw_text)
    return category


def _extract_embedded_metadata(image_bytes: bytes) -> str:
    """Extract embedded text metadata from PNG/JPEG info dictionaries instantly."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            parts = []
            for k, v in (img.info or {}).items():
                if isinstance(v, str) and len(v) > 2:
                    parts.append(f"{k}: {v}")
            return "\n".join(parts)
    except Exception:
        return ""


def preprocess_image_for_ocr(
    image_bytes: bytes,
    max_dim: int = 1400,
    crop_box: tuple[float, float, float, float] | None = None,
    binarize: bool = False,
) -> bytes:
    """Resize (upscale tiny / downscale huge), crop ROI, normalize dark/light themes, sharpen for OCR."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        if crop_box is not None:
            w, h = img.size
            l, t, r, b = crop_box
            img = img.crop((int(w * l), int(h * t), int(w * r), int(h * b)))

        w, h = img.size
        longest = max(w, h)
        if longest > max_dim:
            scale = max_dim / float(longest)
            img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BILINEAR)
        elif 0 < longest < 700:
            # Upscale tiny screenshots so small digits/text are legible for Tesseract
            scale = min(2.5, 900.0 / float(longest))
            img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BICUBIC)

        # Convert to grayscale and auto-contrast for sharp text edges
        gray = img.convert("L")
        stat = ImageStat.Stat(gray)
        # If dark-mode screenshot (low mean brightness), invert so OCR sees dark text on light background
        if stat.mean[0] < 105:
            gray = ImageOps.invert(gray)
        gray = ImageOps.autocontrast(gray, cutoff=1)
        if binarize:
            gray = gray.filter(ImageFilter.SHARPEN)
            gray = gray.point(lambda p: 255 if p > 155 else 0)

        out = io.BytesIO()
        gray.save(out, format="PNG", optimize=False, compress_level=1)
        return out.getvalue()


def _run_tesseract_on_bytes(png_bytes: bytes, psm: str = "6") -> str | None:
    tess_bin = _get_tesseract_bin()
    if not tess_bin:
        return None
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
            tf.write(png_bytes)
            tmp_path = tf.name
        proc = subprocess.run(
            [tess_bin, tmp_path, "stdout", "--oem", "1", "--psm", psm],
            capture_output=True,
            text=True,
            timeout=10,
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


def _run_fast_local_ocr(image_bytes: bytes) -> str:
    """Fast local-only OCR pipeline with ROI cropping and single-pass short-circuiting.

    Never invokes external cloud/LLM APIs.
    """
    tess_bin = _get_tesseract_bin()
    rapid_engine = _get_rapidocr_engine() if not tess_bin else None
    if not tess_bin and not rapid_engine:
        return ""

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            w, h = img.size
    except Exception:
        return ""

    is_tall_screenshot = h > (w * 1.75)

    def _ocr_buf(buf: bytes) -> str:
        if tess_bin:
            return _run_tesseract_on_bytes(buf) or ""
        if rapid_engine:
            try:
                result, _ = rapid_engine(buf)
                if result:
                    return "\n".join(str(item[1]) for item in result if len(item) >= 2)
            except Exception:
                return ""
        return ""

    if is_tall_screenshot:
        # Pass 1: Top 62% of tall receipt contains app header, merchant, amount, status, and date
        top_buf = preprocess_image_for_ocr(image_bytes, max_dim=1300, crop_box=(0.0, 0.0, 1.0, 0.62))
        top_text = _ocr_buf(top_buf)
        quick_check = parse_upi_ocr_text(top_text)
        # Skip scanning bottom region if merchant, amount, and tx_id/date are already found
        if quick_check["amount"] is not None and quick_check["merchant_name"] and (quick_check["transaction_id"] or quick_check["date_was_extracted"]):
            return top_text

        # Pass 2: Bottom region (52%..100%) with slight overlap to capture UTR/date footer
        bot_buf = preprocess_image_for_ocr(image_bytes, max_dim=1200, crop_box=(0.0, 0.52, 1.0, 1.0))
        bot_text = _ocr_buf(bot_buf)
        return f"{top_text}\n{bot_text}".strip()

    full_buf = preprocess_image_for_ocr(image_bytes, max_dim=1400)
    full_text = _ocr_buf(full_buf)
    # Fallback sharpened/binarized pass ONLY if initial pass found no clear amount
    if tess_bin and parse_upi_ocr_text(full_text)["amount"] is None:
        bin_buf = preprocess_image_for_ocr(image_bytes, max_dim=1400, binarize=True)
        bin_text = _ocr_buf(bin_buf)
        if bin_text and parse_upi_ocr_text(bin_text)["amount"] is not None:
            return f"{full_text}\n{bin_text}".strip()
    return full_text


def _get_line_for_match(text: str, start: int, end: int) -> str:
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    return text[line_start : len(text) if line_end == -1 else line_end].lower()


def _extract_amount_with_confidence(text: str) -> tuple[float | None, bool]:
    """Extract final payable/paid monetary amount carefully, ignoring subtotals/MRP/discounts.

    Returns (amount_or_none, is_ambiguous).
    """
    if not text:
        return None, False

    def _safe_parse(raw: str) -> float | None:
        try:
            val = round(float(raw.replace(",", "")), 2)
            return val if 0 < val <= 10_000_000 else None
        except ValueError:
            return None

    # Tier 1A: Explicitly settled / final paid amount ("Amount Paid", "You Paid", "Grand Total", "Ride Fare")
    tier1a: list[float] = []
    for m in _FINAL_PAID_AMT_RE.finditer(text):
        line = _get_line_for_match(text, m.start(), m.end())
        if _AMOUNT_NOISE_LINE_RE.search(line):
            continue
        val = _safe_parse(m.group(1))
        if val is not None:
            tier1a.append(val)
    if tier1a:
        # Prefer the last unique explicit final total when both a line item and "Grand Total" appear
        unique = list(dict.fromkeys(tier1a))
        return unique[-1], False

    # Tier 1B: "Order Total" / "Bill Amount" / "Total ₹X" (skipping Item Total / Subtotal / Discount lines!)
    tier1b: list[float] = []
    for m in _ORDER_TOTAL_AMT_RE.finditer(text):
        line = _get_line_for_match(text, m.start(), m.end())
        if _AMOUNT_NOISE_LINE_RE.search(line):
            continue
        val = _safe_parse(m.group(1))
        if val is not None:
            tier1b.append(val)
    if tier1b:
        unique = list(dict.fromkeys(tier1b))
        return unique[-1], False

    # Tier 2: Currency symbol amounts (₹ / Rs. / INR) on non-noise lines
    curr_vals: list[float] = []
    for m in _LABELED_AMT_PATTERNS[1].finditer(text):
        line = _get_line_for_match(text, m.start(), m.end())
        if _AMOUNT_NOISE_LINE_RE.search(line):
            continue
        val = _safe_parse(m.group(1))
        if val is not None:
            curr_vals.append(val)

    if curr_vals:
        unique = list(dict.fromkeys(curr_vals))
        if len(unique) == 1:
            return unique[0], False
        # Multiple distinct ₹ values without a clear "Total"/"Paid" label -> ask user confirmation instead of guessing!
        return None, True

    # Tier 3: Action-labeled bare numeric amount (e.g. "Paid 250")
    action_vals: list[float] = []
    for m in _LABELED_AMT_PATTERNS[2].finditer(text):
        line = _get_line_for_match(text, m.start(), m.end())
        if _AMOUNT_NOISE_LINE_RE.search(line):
            continue
        val_str = m.group(1).replace(",", "")
        if "." not in val_str and len(val_str) >= 7:
            continue
        val = _safe_parse(val_str)
        if val is None or val in {2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028}:
            continue
        action_vals.append(val)

    if action_vals:
        unique = list(dict.fromkeys(action_vals))
        if len(unique) == 1:
            return unique[0], False
        return None, True

    return None, False


def _extract_time(text: str) -> str | None:
    if not text:
        return None
    m1 = _TIME_PATTERNS[0].search(text)
    if m1:
        return re.sub(r"\s+", " ", m1.group(1).strip().upper())
    m2 = _TIME_PATTERNS[1].search(text)
    if m2:
        return f"{int(m2.group(1)):02d}:{m2.group(2)}"
    return None


def parse_upi_ocr_text(raw_text: str, filename: str = "") -> dict[str, Any]:
    """Extract structured payment fields from raw UPI / order / receipt text."""
    text = (raw_text or "").strip()
    payment_app = _detect_payment_app(text, filename)
    payment_mode = _detect_payment_mode(text)
    payment_status = detect_payment_status(text)
    tx_type = _detect_transaction_type(text)

    # 1. Extract Transaction ID / UTR / Order Ref
    tx_id = None
    for pat in _TX_ID_PATTERNS:
        m = pat.search(text)
        if m:
            tx_id = m.group(1).strip()
            break

    # 2. Extract Amount safely (do NOT guess if ambiguous or missing)
    amount, amount_ambiguous = _extract_amount_with_confidence(text)

    # 3. Extract Date & Time
    tx_date: date | None = None
    for pat, fmts in _DATE_PATTERNS:
        m = pat.search(text)
        if m:
            raw_d = re.sub(r"\s+", " ", m.group(1).strip()).replace("Sept", "Sep").replace("sept", "sep")
            for f in fmts:
                try:
                    tx_date = datetime.strptime(raw_d, f).date()
                    break
                except ValueError:
                    continue
        if tx_date:
            break
    tx_time = _extract_time(text)

    # 4. Extract raw merchant name label, then run prioritized canonical merchant detection
    raw_merchant = None
    for pat in _MERCHANT_LABEL_PATTERNS:
        m = pat.search(text)
        if m:
            cand = m.group(1).strip().split("\n")[0].strip(" -.,:")
            if cand and cand.lower() not in _GENERIC_MERCHANT_NAMES:
                raw_merchant = cand[:120]
                break

    # Check canonical merchant + category across merchant label, OCR text, and filename
    canonical_merchant, category = detect_merchant_and_category(raw_merchant or "", f"{text}\n{filename}")

    merchant = canonical_merchant or raw_merchant
    if not merchant and text:
        for line in text.splitlines():
            clean_line = line.strip()
            if 3 <= len(clean_line) <= 60 and not re.search(
                r"(paid|successful|completed|upi|utr|bank|₹|rs\.?|\d{6,}|transaction|debited|credited)",
                clean_line,
                re.IGNORECASE,
            ):
                merchant = clean_line
                break

    # Final category check if we fell back to a line
    if category == "Others" and merchant:
        _, category = detect_merchant_and_category(merchant, text)

    action_word = "Received via" if tx_type == "INCOME" else "Paid via"
    prep_word = "from" if tx_type == "INCOME" else "to"
    description_parts = [f"{action_word} {payment_app}"]
    if merchant:
        description_parts.append(f"{prep_word} {merchant}")
    if tx_time:
        description_parts.append(f"at {tx_time}")
    if tx_id:
        description_parts.append(f"(Ref: {tx_id})")
    description = " ".join(description_parts)

    # Confidence scoring
    score = 0.15 if text else 0.0
    if amount is not None:
        score += 0.35
    if merchant:
        score += 0.25 if canonical_merchant else 0.15
    if tx_date:
        score += 0.15
    if tx_id:
        score += 0.10
    if amount_ambiguous:
        score = min(score, 0.45)

    confirmation_message = None
    if payment_status == "FAILED":
        confirmation_message = (
            "WARNING: This screenshot shows a FAILED or cancelled payment. "
            "Do NOT save it unless money was actually debited from your account."
        )
    elif payment_status == "PENDING":
        confirmation_message = (
            "This payment is still PENDING/processing. Please verify final bank status before saving."
        )
    elif amount_ambiguous:
        confirmation_message = "Multiple amounts were detected in this screenshot. Please confirm the exact transaction amount before saving."
    elif amount is None:
        if not text:
            confirmation_message = (
                "No readable text was detected in this screenshot. Please enter the amount and merchant manually, "
                "or paste the receipt text into the OCR hint field."
            )
        else:
            confirmation_message = "Could not clearly detect the transaction amount. Please enter and confirm the amount before saving."
    elif not merchant:
        confirmation_message = "Merchant name could not be identified clearly. Please verify before saving."

    return {
        "amount": amount,
        "amount_ambiguous": amount_ambiguous,
        "transaction_date": tx_date or date.today(),
        "transaction_time": tx_time,
        "transaction_type": tx_type,
        "payment_mode": payment_mode,
        "payment_status": payment_status,
        "date_was_extracted": tx_date is not None,
        "merchant_name": merchant,
        "transaction_id": tx_id,
        "payment_app": payment_app,
        "payment_description": description,
        "category": category,
        "raw_ocr_text": text,
        "confidence": round(min(1.0, score), 2),
        "confirmation_message": confirmation_message,
    }


def _has_sufficient_details(parsed: dict[str, Any]) -> bool:
    """Return True if parsed text already has merchant + clear amount (skip redundant OCR pass)."""
    return bool(parsed.get("amount") is not None and not parsed.get("amount_ambiguous") and parsed.get("merchant_name"))


def _normalize_groq_extraction(
    raw_groq: dict[str, Any],
    *,
    filename: str = "",
    client_ocr_text: str | None = None,
) -> dict[str, Any]:
    """Validate Groq Vision JSON and enforce deterministic Arthly merchant/category rules."""
    raw_merchant = str(raw_groq.get("merchant_name") or "").strip() or None
    if raw_merchant and raw_merchant.lower() in _GENERIC_MERCHANT_NAMES:
        raw_merchant = None
    summary = str(raw_groq.get("summary_text") or "").strip()
    extra_text = "\n".join(p for p in (raw_merchant or "", summary, client_ocr_text or "", filename) if p)

    # Strictly enforce Arthly merchant rules (Zepto/Blinkit/Instamart -> Groceries, Rapido/Uber/Ola -> Travel!)
    canonical_merchant, rule_category = detect_merchant_and_category(raw_merchant or "", extra_text)
    merchant = canonical_merchant or raw_merchant

    groq_cat = str(raw_groq.get("category") or "").strip()
    if rule_category != "Others":
        category = rule_category
    elif groq_cat in SCREENSHOT_CATEGORIES:
        category = groq_cat
    else:
        category = "Others"
    # Final hard safety rule: Rapido is NEVER Groceries
    if merchant and "rapido" in merchant.lower():
        merchant = "Rapido"
        category = "Travel"

    # Validate amount safely
    amount: float | None = None
    amount_ambiguous = bool(raw_groq.get("amount_ambiguous", False))
    raw_amt = raw_groq.get("amount")
    if not amount_ambiguous and raw_amt is not None:
        try:
            amt_val = round(float(str(raw_amt).replace(",", "").replace("₹", "").strip()), 2)
            if 0 < amt_val <= 10_000_000:
                amount = amt_val
        except (ValueError, TypeError):
            amount = None

    # Validate date
    tx_date: date | None = None
    raw_date = str(raw_groq.get("transaction_date") or "").strip()
    if raw_date:
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
            try:
                tx_date = datetime.strptime(raw_date, fmt).date()
                break
            except ValueError:
                continue

    tx_time = str(raw_groq.get("transaction_time") or "").strip()[:32] or None
    raw_type = str(raw_groq.get("transaction_type") or "EXPENSE").upper().strip()
    tx_type = "INCOME" if raw_type == "INCOME" else "EXPENSE"

    raw_status = str(raw_groq.get("payment_status") or "UNKNOWN").upper().strip()
    payment_status = raw_status if raw_status in ("SUCCESS", "FAILED", "PENDING", "REFUNDED", "UNKNOWN") else "UNKNOWN"

    raw_app = str(raw_groq.get("payment_app") or "").strip()
    payment_app = raw_app if raw_app in ("Google Pay", "PhonePe", "Paytm", "Amazon Pay", "BHIM UPI", "CRED", "Navi UPI", "MobiKwik", "UPI") else _detect_payment_app(extra_text, filename)

    raw_mode = str(raw_groq.get("payment_mode") or "").strip()
    payment_mode = raw_mode if raw_mode in ("UPI", "Credit Card", "Debit Card", "Cash") else _detect_payment_mode(extra_text)

    tx_id = str(raw_groq.get("upi_transaction_id") or "").strip()[:128] or None
    if tx_id and tx_id.lower() in ("null", "none", "n/a", "na"):
        tx_id = None

    action_word = "Received via" if tx_type == "INCOME" else "Paid via"
    prep_word = "from" if tx_type == "INCOME" else "to"
    desc_parts = [f"{action_word} {payment_app}"]
    if merchant:
        desc_parts.append(f"{prep_word} {merchant}")
    if tx_time:
        desc_parts.append(f"at {tx_time}")
    if tx_id:
        desc_parts.append(f"(Ref: {tx_id})")
    description = " ".join(desc_parts)

    # Confidence scoring
    try:
        model_conf = float(raw_groq.get("confidence") or 0.0)
    except (ValueError, TypeError):
        model_conf = 0.0
    score = max(0.0, min(1.0, model_conf))
    if amount is not None and not amount_ambiguous and merchant:
        score = max(score, 0.85 if canonical_merchant else 0.78)
    if amount_ambiguous or amount is None:
        score = min(score, 0.45)

    confirmation_message = None
    if payment_status == "FAILED":
        confirmation_message = (
            "WARNING: This screenshot shows a FAILED or cancelled payment. "
            "Do NOT save it unless money was actually debited from your account."
        )
    elif payment_status == "PENDING":
        confirmation_message = (
            "This payment is still PENDING/processing. Please verify final bank status before saving."
        )
    elif amount_ambiguous:
        confirmation_message = "Multiple amounts were detected in this screenshot. Please confirm the exact transaction amount before saving."
    elif amount is None:
        confirmation_message = "Could not clearly detect the transaction amount. Please enter and confirm the amount before saving."
    elif not merchant:
        confirmation_message = "Merchant name could not be identified clearly. Please verify before saving."

    status_tag = f"Payment Status: {payment_status}" if payment_status != "UNKNOWN" else ""
    raw_summary = "\n".join(p for p in (summary or description, status_tag) if p)

    return {
        "amount": amount,
        "amount_ambiguous": amount_ambiguous,
        "transaction_date": tx_date or date.today(),
        "transaction_time": tx_time,
        "transaction_type": tx_type,
        "payment_mode": payment_mode,
        "payment_status": payment_status,
        "date_was_extracted": tx_date is not None,
        "merchant_name": merchant,
        "transaction_id": tx_id,
        "payment_app": payment_app,
        "payment_description": description,
        "category": category,
        "raw_ocr_text": raw_summary,
        "confidence": round(min(1.0, score), 2),
        "confirmation_message": confirmation_message,
    }


def analyze_screenshot_and_check_duplicates(
    db: Session,
    user_id: str,
    filename: str,
    mime_type: str,  # kept for signature compatibility
    image_bytes: bytes,
    client_ocr_text: str | None = None,
) -> dict[str, Any]:
    """Run fast Groq Vision (when configured) with local OCR fallback, enforce merchant rules, and check duplicates."""
    started = time.perf_counter()
    file_hash = compute_sha256(image_bytes)

    # 1. Validate image safely with Pillow (fast header check)
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img.verify()
    except Exception:
        raise ValueError("Uploaded file is not a valid image (PNG, JPG, WEBP supported).")

    # 2. Fast-path text assembly: avoid running Vision/OCR when clear text hint is already provided
    ocr_chunks: list[str] = []
    if client_ocr_text and client_ocr_text.strip():
        ocr_chunks.append(client_ocr_text.strip())

    meta_text = _extract_embedded_metadata(image_bytes)
    if meta_text:
        ocr_chunks.append(meta_text)

    combined_text = "\n".join(ocr_chunks).strip()
    extracted = parse_upi_ocr_text(combined_text, filename=filename)

    # 2A. Primary fast AI Vision path via Groq (skips slow CPU Tesseract completely!)
    if not _has_sufficient_details(extracted):
        cached_groq = _cache_get(_GROQ_RESULT_CACHE, file_hash)
        if cached_groq is not None and not (client_ocr_text and client_ocr_text.strip()):
            extracted = dict(cached_groq)
        else:
            try:
                from app.services.groq_ai import analyze_screenshot_with_groq

                groq_raw = analyze_screenshot_with_groq(
                    image_bytes,
                    client_ocr_text=client_ocr_text,
                    filename=filename,
                )
            except Exception:
                groq_raw = None

            if groq_raw:
                extracted = _normalize_groq_extraction(
                    groq_raw,
                    filename=filename,
                    client_ocr_text=client_ocr_text,
                )
                if not (client_ocr_text and client_ocr_text.strip()):
                    _cache_set(_GROQ_RESULT_CACHE, file_hash, dict(extracted), _GROQ_CACHE_MAX)
            else:
                # 2B. Fallback to fast local OCR (Tesseract/RapidOCR) when Groq is unset or unreachable
                cached_ocr = _cache_get(_OCR_TEXT_CACHE, file_hash)
                if cached_ocr is not None:
                    local_text = cached_ocr
                else:
                    local_text = _run_fast_local_ocr(image_bytes)
                    if local_text:
                        _cache_set(_OCR_TEXT_CACHE, file_hash, local_text, _OCR_CACHE_MAX)
                if local_text:
                    ocr_chunks.append(local_text)
                    combined_text = "\n".join(ocr_chunks).strip()
                    extracted = parse_upi_ocr_text(combined_text, filename=filename)

    # 3. Efficient duplicate detection (uses indexed user_id + file_hash / external_ref_id / amount+date)
    is_duplicate = False
    duplicate_reason = None

    dup_file = (
        db.query(PaymentScreenshot.id)
        .filter(
            PaymentScreenshot.user_id == user_id,
            PaymentScreenshot.file_hash == file_hash,
            PaymentScreenshot.status == "CONFIRMED",
        )
        .first()
    )
    if dup_file:
        is_duplicate = True
        duplicate_reason = "This exact payment screenshot was already imported and confirmed."

    tx_ref = extracted.get("transaction_id")
    if not is_duplicate and tx_ref:
        dup_ref = (
            db.query(Transaction.title)
            .filter(Transaction.user_id == user_id, Transaction.external_ref_id == tx_ref)
            .first()
        )
        if dup_ref:
            is_duplicate = True
            duplicate_reason = f"A transaction with UPI Reference / ID '{tx_ref}' already exists ({dup_ref.title})."

    if not is_duplicate and extracted.get("amount") and extracted.get("transaction_date"):
        amt_dec = Decimal(str(extracted["amount"])).quantize(Decimal("0.01"))
        possible_same = (
            db.query(Transaction.title)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == extracted["transaction_type"],
                Transaction.amount == amt_dec,
                Transaction.transaction_date == extracted["transaction_date"],
            )
            .first()
        )
        if possible_same:
            is_duplicate = True
            duplicate_reason = (
                f"Possible duplicate: a transaction '{possible_same.title}' for ₹{float(amt_dec):,.2f} "
                f"already exists on {extracted['transaction_date'].isoformat()}."
            )

    requires_attention = (
        extracted.get("payment_status") in ("FAILED", "PENDING")
        or extracted.get("amount") is None
        or bool(extracted.get("amount_ambiguous"))
        or float(extracted.get("confidence") or 0) < 0.6
    )

    record = PaymentScreenshot(
        user_id=user_id,
        filename=filename[:255],
        file_hash=file_hash,
        upi_transaction_id=tx_ref[:128] if tx_ref else None,
        payment_app=extracted.get("payment_app"),
        merchant_name=extracted.get("merchant_name"),
        extracted_amount=Decimal(str(extracted["amount"])).quantize(Decimal("0.01")) if extracted.get("amount") is not None else None,
        extracted_date=extracted.get("transaction_date"),
        extracted_time=extracted.get("transaction_time"),
        transaction_type=extracted.get("transaction_type") or "EXPENSE",
        payment_mode=extracted.get("payment_mode") or "UPI",
        extracted_category=extracted.get("category") or "Others",
        payment_description=extracted.get("payment_description"),
        raw_ocr_text=extracted.get("raw_ocr_text") or None,
        confidence_score=float(extracted.get("confidence") or 0.0),
        is_duplicate=is_duplicate,
        duplicate_reason=duplicate_reason,
        status="PENDING_REVIEW",
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return {
        "screenshot": record,
        "payment_status": extracted.get("payment_status") or "UNKNOWN",
        "requires_attention": requires_attention,
        "date_was_extracted": bool(extracted.get("date_was_extracted")),
        "confirmation_message": extracted.get("confirmation_message"),
        "processing_time_ms": elapsed_ms,
    }
