<<<<<<< HEAD
import difflib
=======
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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

<<<<<<< HEAD
from PIL import Image, ImageOps, ImageStat
from sqlalchemy.orm import Session

=======
from PIL import Image, ImageEnhance, ImageOps
from sqlalchemy.orm import Session, joinedload

from app.models.category import Category
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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

<<<<<<< HEAD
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
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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
_LABELED_AMT_PATTERNS = [
    re.compile(
        r"(?:total\s*(?:amount|paid|bill|fare)?|grand\s*total|amount\s*(?:paid|received|debited|credited|sent)?|you\s*paid|paid|debited|sent|received|credited|bill\s*amount|order\s*total|ride\s*fare|fare)\s*[:\-]?\s*(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:paid|amount|debited|sent|received|credited|total|fare)\s*[:\-]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b",
        re.IGNORECASE,
    ),
]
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
<<<<<<< HEAD
    if "phonepe" in combined or "phone pe" in combined:
=======
    if "phonepe" in combined or ("utr" in combined and "phonepe" in combined):
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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


<<<<<<< HEAD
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
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8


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


<<<<<<< HEAD
def preprocess_image_for_ocr(
    image_bytes: bytes,
    max_dim: int = 1400,
    crop_box: tuple[float, float, float, float] | None = None,
) -> bytes:
    """Resize, optionally crop ROI, convert to high-contrast grayscale, and optimize for fast local OCR."""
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

        # Convert to grayscale and auto-contrast for sharp text edges
        gray = img.convert("L")
        stat = ImageStat.Stat(gray)
        # If dark-mode screenshot (low mean brightness), invert so OCR sees dark text on light background
        if stat.mean[0] < 95:
            gray = ImageOps.invert(gray)
        gray = ImageOps.autocontrast(gray, cutoff=1)

        out = io.BytesIO()
        gray.save(out, format="PNG", optimize=False, compress_level=1)
        return out.getvalue()


def _run_tesseract_on_bytes(png_bytes: bytes, psm: str = "6") -> str | None:
    tess_bin = _get_tesseract_bin()
=======
def _run_local_tesseract(image_bytes: bytes) -> str | None:
    """Run local Tesseract CLI (zero external APIs) with contrast preprocessing if installed."""
    tess_bin = shutil.which("tesseract")
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
    if not tess_bin:
        win_default = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
        if os.path.exists(win_default):
            tess_bin = win_default
    if not tess_bin:
        return None

    tmp_path = None
    try:
<<<<<<< HEAD
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
            tf.write(png_bytes)
            tmp_path = tf.name
=======
        with Image.open(io.BytesIO(image_bytes)) as img:
            gray = ImageOps.grayscale(img)
            enhanced = ImageEnhance.Contrast(gray).enhance(1.8)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                enhanced.save(tf, format="PNG")
                tmp_path = tf.name
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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


<<<<<<< HEAD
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
    return _ocr_buf(full_buf)


def _extract_amount_with_confidence(text: str) -> tuple[float | None, bool]:
    """Extract monetary amount carefully without guessing ambiguous values.

    Returns (amount_or_none, is_ambiguous).
    """
    if not text:
        return None, False

    # Priority 1: Explicitly labeled total/paid/received amount with currency symbol
    labeled_vals: list[float] = []
    for pat in (_LABELED_AMT_PATTERNS[0],):
        for m in pat.finditer(text):
            val_str = m.group(1).replace(",", "")
            try:
                val = round(float(val_str), 2)
                if 0 < val <= 10_000_000:
                    labeled_vals.append(val)
            except ValueError:
                continue
    if labeled_vals:
        # Prefer the last/total explicit match if "Total ₹X" appears, or unique value
        unique = list(dict.fromkeys(labeled_vals))
        return unique[0], False

    # Priority 2: Currency symbol amounts (₹ / Rs. / INR)
    curr_vals: list[float] = []
    for m in _LABELED_AMT_PATTERNS[1].finditer(text):
        # Skip cashback/discount/saved lines when identifying the primary transaction total
        line_start = text.rfind("\n", 0, m.start()) + 1
        line_end = text.find("\n", m.end())
        line = text[line_start : len(text) if line_end == -1 else line_end].lower()
        if any(skip in line for skip in ("save ", "saved ", "discount", "coupon", "off on", "minimum", "cashback up to")):
            continue
        val_str = m.group(1).replace(",", "")
        try:
            val = round(float(val_str), 2)
            if 0 < val <= 10_000_000:
                curr_vals.append(val)
        except ValueError:
            continue

    if curr_vals:
        unique = list(dict.fromkeys(curr_vals))
        if len(unique) == 1:
            return unique[0], False
        # Multiple distinct ₹ values without a clear "Total"/"Paid" label -> ask user confirmation instead of guessing!
        return None, True

    # Priority 3: Action-labeled bare numeric amount (e.g. "Paid 250")
    action_vals: list[float] = []
    for m in _LABELED_AMT_PATTERNS[2].finditer(text):
        val_str = m.group(1).replace(",", "")
        # Guard against years, 10-digit phone numbers, or 12-digit UTRs
        if "." not in val_str and len(val_str) >= 7:
            continue
        try:
            val = round(float(val_str), 2)
            if val in {2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028}:
                continue
            if 0 < val <= 10_000_000:
                action_vals.append(val)
        except ValueError:
            continue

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
    tx_type = _detect_transaction_type(text)
=======
def parse_upi_ocr_text(raw_text: str, filename: str = "") -> dict[str, Any]:
    """Extract structured payment fields & status from raw UPI / GPay / PhonePe / Paytm text."""
    text = (raw_text or "").strip()
    payment_app = _detect_payment_app(text, filename)
    payment_status = detect_payment_status(text)
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8

    # 1. Extract Transaction ID / UTR / Order Ref
    tx_id = None
<<<<<<< HEAD
    for pat in _TX_ID_PATTERNS:
        m = pat.search(text)
=======
    id_patterns = [
        r"(?:upi\s*(?:transaction|txn)?\s*(?:id|ref(?:erence)?(?:\s*no\.?)?)|utr(?:\s*no\.?)?|transaction\s*id|ref(?:erence)?\s*(?:no|number|id))\s*[:\-]?\s*([A-Za-z0-9]{8,36})",
        r"\b([0-9]{12})\b",
        r"\b(CICAg[A-Za-z0-9_-]{6,30})\b",
    ]
    for pat in id_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
        if m:
            tx_id = m.group(1).strip()
            break

<<<<<<< HEAD
    # 2. Extract Amount safely (do NOT guess if ambiguous or missing)
    amount, amount_ambiguous = _extract_amount_with_confidence(text)

    # 3. Extract Date & Time
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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

<<<<<<< HEAD
    # 4. Extract raw merchant name label, then run prioritized canonical merchant detection
    raw_merchant = None
    for pat in _MERCHANT_LABEL_PATTERNS:
        m = pat.search(text)
        if m:
            cand = m.group(1).strip().split("\n")[0].strip(" -.,:")
            if cand and cand.lower() not in _GENERIC_MERCHANT_NAMES:
                raw_merchant = cand[:120]
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
                break

    # Check canonical merchant + category across merchant label, OCR text, and filename
    canonical_merchant, category = detect_merchant_and_category(raw_merchant or "", f"{text}\n{filename}")

    merchant = canonical_merchant or raw_merchant
    if not merchant and text:
        for line in text.splitlines():
            clean_line = line.strip()
<<<<<<< HEAD
            if 3 <= len(clean_line) <= 60 and not re.search(
                r"(paid|successful|completed|upi|utr|bank|₹|rs\.?|\d{6,}|transaction|debited|credited)",
                clean_line,
                re.IGNORECASE,
            ):
=======
            if 3 <= len(clean_line) <= 60 and not re.search(r"(paid|successful|completed|failed|pending|refunded|upi|utr|bank|₹|\d{6,})", clean_line, re.I):
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
                merchant = clean_line
                break

    # Final category check if we fell back to a line
    if category == "Others" and merchant:
        _, category = detect_merchant_and_category(merchant, text)

    action_word = "Received via" if tx_type == "INCOME" else "Paid via"
    prep_word = "from" if tx_type == "INCOME" else "to"
    description_parts = [f"{action_word} {payment_app}"]
    if merchant:
<<<<<<< HEAD
        description_parts.append(f"{prep_word} {merchant}")
    if tx_time:
        description_parts.append(f"at {tx_time}")
=======
        description_parts.append(f"to {merchant}")
    if tx_time_str:
        description_parts.append(f"at {tx_time_str}")
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
    if tx_id:
        description_parts.append(f"(Ref: {tx_id})")
    description = " ".join(description_parts)

<<<<<<< HEAD
    # Confidence scoring
    score = 0.15 if text else 0.0
=======
    score = 0.2 if text else 0.0
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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
    if amount_ambiguous:
        confirmation_message = "Multiple amounts were detected in this screenshot. Please confirm the exact transaction amount before saving."
    elif amount is None:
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
        "date_was_extracted": tx_date is not None,
        "merchant_name": merchant,
        "transaction_id": tx_id,
        "payment_app": payment_app,
        "payment_status": payment_status,
        "payment_description": description,
        "category": category,
        "raw_ocr_text": text,
        "confidence": round(min(1.0, score), 2),
        "confirmation_message": confirmation_message,
    }


<<<<<<< HEAD
def _has_sufficient_details(parsed: dict[str, Any]) -> bool:
    """Return True if parsed text already has merchant + clear amount (skip redundant OCR pass)."""
    return bool(parsed.get("amount") is not None and not parsed.get("amount_ambiguous") and parsed.get("merchant_name"))
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8


def analyze_screenshot_and_check_duplicates(
    db: Session,
    user_id: str,
    filename: str,
    mime_type: str,  # kept for signature compatibility
    image_bytes: bytes,
    client_ocr_text: str | None = None,
    auto_save: bool = False,
) -> dict[str, Any]:
<<<<<<< HEAD
    """Run fast, local-only OCR & merchant detection, check duplicates, and save PENDING_REVIEW record."""
    started = time.perf_counter()
    file_hash = compute_sha256(image_bytes)

    # 1. Validate image safely with Pillow (fast header check)
=======
    """Run local-only OCR/NLP extraction on UPI screenshots, detect status & duplicates, and optionally auto-save."""
    file_hash = compute_sha256(image_bytes)

>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img.verify()
    except Exception:
        raise ValueError("Uploaded file is not a valid image (PNG, JPG, WEBP supported).")

<<<<<<< HEAD
    # 2. Fast-path text assembly: avoid running slow OCR more than once or unnecessarily
    ocr_chunks: list[str] = []
    if client_ocr_text and client_ocr_text.strip():
        ocr_chunks.append(client_ocr_text.strip())

    meta_text = _extract_embedded_metadata(image_bytes)
    if meta_text:
        ocr_chunks.append(meta_text)

    combined_text = "\n".join(ocr_chunks).strip()
    extracted = parse_upi_ocr_text(combined_text, filename=filename)

    # Only invoke local image OCR if we don't already have clear merchant + amount
    if not _has_sufficient_details(extracted):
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
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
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
        duplicate_reason = "This exact payment screenshot was already imported and saved."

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

<<<<<<< HEAD
    requires_attention = (
        extracted.get("amount") is None
        or bool(extracted.get("amount_ambiguous"))
        or float(extracted.get("confidence") or 0) < 0.6
    )
=======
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
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8

    record = PaymentScreenshot(
        user_id=user_id,
        filename=filename[:255],
        file_hash=file_hash,
        upi_transaction_id=tx_ref[:128] if tx_ref else None,
        payment_app=extracted.get("payment_app"),
        merchant_name=extracted.get("merchant_name"),
<<<<<<< HEAD
        extracted_amount=Decimal(str(extracted["amount"])).quantize(Decimal("0.01")) if extracted.get("amount") is not None else None,
=======
        extracted_amount=Decimal(str(amount_val)).quantize(Decimal("0.01")) if amount_val else None,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
        extracted_date=extracted.get("transaction_date"),
        extracted_time=extracted.get("transaction_time"),
        transaction_type=extracted.get("transaction_type") or "EXPENSE",
        payment_mode=extracted.get("payment_mode") or "UPI",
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

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return {
        "screenshot": record,
        "requires_attention": requires_attention,
        "date_was_extracted": bool(extracted.get("date_was_extracted")),
<<<<<<< HEAD
        "confirmation_message": extracted.get("confirmation_message"),
        "processing_time_ms": elapsed_ms,
=======
        "payment_status": payment_status,
        "auto_saved": auto_saved,
        "auto_save_reason": auto_save_reason,
        "saved_transaction_id": saved_tx_id,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
    }
