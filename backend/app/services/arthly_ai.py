import calendar
import difflib
import re
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Session, joinedload

from app.models.category import Category
from app.models.finance_plus import Budget, SavingsGoal
from app.models.transaction import Transaction
from app.services.screenshot_ocr import MERCHANT_RULES, _FUZZY_KEYS, _FUZZY_MERCHANT_MAP
from app.services.voice_parser import VoiceParserService

# Constants
MAX_CONVERSATIONS_PER_USER = 10
MAX_USER_MESSAGES_PER_CONVERSATION = 15
LIMIT_REACHED_MESSAGE = (
    "You have reached the 15-message limit for this chat. Start a new chat to continue."
)

# Month aliases (English, Gujarati, Hindi)
MONTH_ALIASES: dict[str, int] = {
    "jan": 1, "january": 1, "જાન્યુઆરી": 1, "जनवरी": 1,
    "feb": 2, "february": 2, "ફેબ્રુઆરી": 2, "फरवरी": 2,
    "mar": 3, "march": 3, "માર્ચ": 3, "मार्च": 3,
    "apr": 4, "april": 4, "એપ્રિલ": 4, "अप्रैल": 4,
    "may": 5, "મે": 5, "मई": 5,
    "jun": 6, "june": 6, "જૂન": 6, "जून": 6,
    "jul": 7, "july": 7, "જુલાઈ": 7, "जुलाई": 7,
    "aug": 8, "august": 8, "ઓગસ્ટ": 8, "अगस्त": 8,
    "sep": 9, "sept": 9, "september": 9, "સપ્ટેમ્બર": 9, "सितंबर": 9, "सितम्बर": 9,
    "oct": 10, "october": 10, "ઓક્ટોબર": 10, "अक्टूबर": 10,
    "nov": 11, "november": 11, "નવેમ્બર": 11, "नवंबर": 11, "नवम्बर": 11,
    "dec": 12, "december": 12, "ડિસેમ્બર": 12, "दिसंबर": 12, "दिसम्बर": 12,
}

# Gujarati & Hindi transliteration tokens (strictly distinct so English never misclassifies as Gujarati!)
_GU_TRANSLIT_TOKENS = {
    "ketlo", "ketla", "ketli", "kharcho", "kharchya", "kharchyo", "aaje", "aavak",
    "javak", "bachat", "sauthi", "vadhare", "ochhu", "mahino", "mahina", "mahinano",
    "mahinani", "mahinanu", "batavo", "kategorima", "rupiya", "rupiyanu", "ane",
    "tamara", "maro", "maru", "mari", "tamaru", "kya", "kyare", "gai", "gaikale",
    "pachhla", "pachhlo", "kul", "chhe", "hato", "hati", "hatu", "thayo", "thay",
    "karyo", "aapya", "malya", "bharavyu", "karto", "tulna", "karo",
}
_HI_TRANSLIT_TOKENS = {
    "kitna", "kitne", "kitni", "kharcha", "kharch", "kamai", "aay", "vyay",
    "bachat", "sabse", "zyada", "jyada", "kam", "mahine", "mahina", "batao",
    "bataiye", "rupaye", "rupye", "paisa", "paise", "aaj", "mera", "mere",
    "meri", "hai", "hain", "hua", "hui", "huye", "tha", "thi", "the", "pichle",
    "pichhle", "pichla", "kul", "kaise", "kahan", "kaha", "kiya", "kiye",
    "aur", "par", "mein", "me", "tulna", "karo", "dikhao", "dikhaiye",
}
# Tokens shared by both gu and hi transliteration — only tip balance if combined with unique tokens
_SHARED_INDIC_TOKENS = {"mahine", "bachat", "kul", "tulna", "karo", "aaj", "kal", "kharch"}

_CATEGORY_ALIASES: dict[str, list[str]] = {
    "food": ["food", "dining", "restaurant", "restaurants", "khana", "khavanu", "breakfast", "lunch", "dinner", "નાસ્તો", "જમવાનું", "ખાવાનું", "खाना", "भोजन"],
    "groceries": ["grocery", "groceries", "kirana", "supermarket", "ration", "vegetables", "ગ્રોસરી", "કરીયાણું", "किराना", "राशन", "सब्जी"],
    "travel": ["travel", "transport", "transportation", "cab", "taxi", "ride", "commute", "petrol", "fuel", "rickshaw", "auto", "મુસાફરી", "પેટ્રોલ", "રિક્શા", "यात्रा", "पेट्रोल", "किराया"],
    "rent": ["rent", "bhadu", "room rent", "house rent", "ભાડું", "किराया"],
    "shopping": ["shopping", "clothes", "apparel", "fashion", "શોપિંગ", "खरीदारी"],
    "medical": ["medical", "medicine", "doctor", "hospital", "healthcare", "health", "દવા", "મેડિકલ", "दवा", "अस्पताल", "स्वास्थ्य"],
    "electricity": ["electricity", "light bill", "power bill", "bijli", "વીજળી", "લાઈટ બિલ", "बिजली"],
    "mobile recharge": ["mobile recharge", "recharge", "phone bill", "રિચાર્જ", "रिचार्ज"],
    "internet": ["internet", "wifi", "broadband", "fiber", "ઇન્ટરનેટ", "इंटरनेट", "वाईफाई"],
    "bills": ["bill", "bills", "utility", "utilities", "બિલ", "बिल"],
    "entertainment": ["entertainment", "movie", "movies", "cinema", "netflix", "મનોરંજન", "મૂવી", "मनोरंजन", "मूवी"],
    "education": ["education", "tuition", "course", "school", "college", "fees", "શિક્ષણ", "शिक्षा", "फीस"],
    "personal": ["personal", "gym", "salon", "haircut", "વ્યક્તિગત", "व्यक्तिगत"],
    "other": ["other", "others", "misc", "miscellaneous"],
}

_MONTH_NAMES_GU = {
    1: "જાન્યુઆરી", 2: "ફેબ્રુઆરી", 3: "માર્ચ", 4: "એપ્રિલ",
    5: "મે", 6: "જૂન", 7: "જુલાઈ", 8: "ઓગસ્ટ",
    9: "સપ્ટેમ્બર", 10: "ઓક્ટોબર", 11: "નવેમ્બર", 12: "ડિસેમ્બર",
}
_MONTH_NAMES_HI = {
    1: "जनवरी", 2: "फरवरी", 3: "मार्च", 4: "अप्रैल",
    5: "मई", 6: "जून", 7: "जुलाई", 8: "अगस्त",
    9: "सितंबर", 10: "अक्टूबर", 11: "नवंबर", 12: "दिसंबर",
}


def _fmt_inr(amount: float, symbol: str = "₹") -> str:
    return f"{symbol}{amount:,.2f}"


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def _prev_month(year: int, month: int) -> tuple[int, int]:
    return (year - 1, 12) if month == 1 else (year, month - 1)


def _period_label(start: date, end: date, lang: str = "en", custom_label: str | None = None) -> str:
    if custom_label:
        return custom_label
    if start == end:
        return start.strftime("%d %b %Y")
    if start.year == end.year and start.month == end.month:
        last_day = calendar.monthrange(start.year, start.month)[1]
        if start.day == 1 and end.day == last_day:
            if lang == "gu":
                return f"{_MONTH_NAMES_GU[start.month]} {start.year}"
            if lang == "hi":
                return f"{_MONTH_NAMES_HI[start.month]} {start.year}"
            return f"{calendar.month_name[start.month]} {start.year}"
    if start.month == 1 and start.day == 1 and end.month == 12 and end.day == 31 and start.year == end.year:
        return str(start.year)
    return f"{start.strftime('%d %b %Y')} – {end.strftime('%d %b %Y')}"


def detect_chat_language(text: str, current_lang: str = "en", explicit_lang: str | None = None) -> str:
    """Detect response language strictly from the user's actual message.

    Defaults to 'en' (English) for new chats. Never forces Gujarati.
    """
    if explicit_lang in ("en", "gu", "hi"):
        return explicit_lang

    raw = (text or "").strip()
    if not raw:
        return current_lang if current_lang in ("en", "gu", "hi") else "en"

    # 1. Unicode script detection (100% deterministic)
    if re.search(r"[\u0A80-\u0AFF]", raw):
        return "gu"
    if re.search(r"[\u0900-\u097F]", raw):
        return "hi"

    # 2. Transliteration token scoring (distinct gu vs hi indicators)
    tokens = re.findall(r"[a-zA-Z]+", raw.lower())
    token_set = set(tokens)
    gu_unique = token_set & (_GU_TRANSLIT_TOKENS - _SHARED_INDIC_TOKENS)
    hi_unique = token_set & (_HI_TRANSLIT_TOKENS - _SHARED_INDIC_TOKENS)

    if len(gu_unique) > len(hi_unique) and len(gu_unique) >= 1:
        # Require stronger confidence if sentence mostly looks English
        if len(gu_unique) >= 2 or any(t in gu_unique for t in {"ketlo", "ketla", "ketli", "kharcho", "kharchya", "aaje", "aavak", "mahinano", "sauthi", "vadhare", "ochhu", "batavo", "rupiya"}):
            return "gu"
    if len(hi_unique) > len(gu_unique) and len(hi_unique) >= 1:
        if len(hi_unique) >= 2 or any(t in hi_unique for t in {"kitna", "kitne", "kitni", "kharcha", "kamai", "sabse", "zyada", "jyada", "batao", "bataiye", "rupaye", "mera", "mere", "meri", "hai", "hain", "hua"}):
            return "hi"

    # 3. Clear English sentence indicators reset to English cleanly
    en_markers = {
        "how", "what", "which", "where", "when", "compare", "show", "list",
        "total", "spend", "spent", "spending", "expense", "expenses", "income",
        "salary", "savings", "balance", "category", "categories", "highest",
        "lowest", "month", "monthly", "year", "today", "yesterday", "week",
        "budget", "goal", "goals", "history", "transactions", "transaction",
        "did", "does", "much", "many", "money", "going", "my", "this", "last",
        "previous", "between", "from", "hello", "hi", "hey", "help",
    }
    if len(token_set & en_markers) >= 1:
        return "en"

    return current_lang if current_lang in ("en", "gu", "hi") else "en"


def _parse_single_date(raw: str, default_year: int) -> date | None:
    s = raw.strip().replace(",", "").replace("Sept", "Sep").replace("sept", "sep")
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%d %b %Y", "%d %B %Y", "%b %d %Y", "%B %d %Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    for fmt in ("%d %b", "%d %B", "%b %d", "%B %d"):
        try:
            parsed = datetime.strptime(s, fmt).date()
            return date(default_year, parsed.month, parsed.day)
        except ValueError:
            continue
    return None


def _extract_months_mentioned(text: str, today: date) -> list[tuple[int, int]]:
    """Extract ordered list of (year, month) tuples mentioned in text."""
    results: list[tuple[int, int]] = []
    seen: set[tuple[int, int]] = set()
    low = text.lower()

    # Build regex matching English, Gujarati, or Hindi month names
    # Avoid matching English word "may" as modal verb unless capitalized or preceded by "in/for/of/during/compare/and/between"
    month_keys = sorted(MONTH_ALIASES.keys(), key=len, reverse=True)
    for mk in month_keys:
        if mk == "may":
            pat = re.compile(r"(?:\b(?:in|for|of|during|compare|and|vs|between|from|to)\s+may\b|\bmay\s+\d{4}\b|\bMay\b)")
            matches = list(pat.finditer(text))
        elif mk.isascii():
            pat = re.compile(r"\b" + re.escape(mk) + r"(?:\s+(\d{4}))?\b", re.IGNORECASE)
            matches = list(pat.finditer(low))
        else:
            pat = re.compile(re.escape(mk) + r"(?:\s+(\d{4}))?")
            matches = list(pat.finditer(text))

        for m in matches:
            month_num = MONTH_ALIASES[mk]
            year_num = None
            if m.groups():
                g1 = m.group(1)
                if g1 and g1.isdigit():
                    y = int(g1)
                    if 2000 <= y <= 2100:
                        year_num = y
            if year_num is None:
                # Look right after match for a 4-digit year (e.g. "May 2026")
                tail = text[m.end() : m.end() + 6]
                ym = re.match(r"\s*(\d{4})\b", tail)
                if ym:
                    year_num = int(ym.group(1))
            if year_num is None:
                # Default to current year if month <= today.month, else previous year
                year_num = today.year if month_num <= today.month else today.year - 1
            key = (year_num, month_num)
            if key not in seen:
                seen.add(key)
                results.append((m.start(), year_num, month_num))  # type: ignore[arg-type]

    results_sorted = sorted(results, key=lambda x: x[0])  # type: ignore[index]
    return [(y, mo) for _, y, mo in results_sorted]  # type: ignore[misc]


def extract_date_range(text: str, today: date | None = None) -> tuple[date, date, str | None, bool]:
    """Return (start_date, end_date, custom_label, is_explicit).

    is_explicit=True when the user specifically named a period/date range.
    Defaults to current month when unspecified.
    """
    ref = today or date.today()
    low = text.lower()

    # 1. Explicit date range: "from X to Y" / "between X and Y"
    range_match = re.search(
        r"(?:from|between)\s+(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+[a-zA-Z]+(?:\s+\d{4})?|[a-zA-Z]+\s+\d{1,2}(?:,?\s+\d{4})?)\s+(?:to|and|-|–)\s+(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+[a-zA-Z]+(?:\s+\d{4})?|[a-zA-Z]+\s+\d{1,2}(?:,?\s+\d{4})?)",
        text,
        re.IGNORECASE,
    )
    if range_match:
        d1 = _parse_single_date(range_match.group(1), ref.year)
        d2 = _parse_single_date(range_match.group(2), ref.year)
        if d1 and d2:
            if d1 > d2:
                d1, d2 = d2, d1
            return d1, d2, None, True

    # 2. ISO dates without "from"
    iso_dates = re.findall(r"\b(\d{4}-\d{2}-\d{2})\b", text)
    if len(iso_dates) >= 2:
        d1 = _parse_single_date(iso_dates[0], ref.year)
        d2 = _parse_single_date(iso_dates[1], ref.year)
        if d1 and d2:
            if d1 > d2:
                d1, d2 = d2, d1
            return d1, d2, None, True
    elif len(iso_dates) == 1:
        d1 = _parse_single_date(iso_dates[0], ref.year)
        if d1:
            return d1, d1, None, True

    # 3. Last N days
    last_n = re.search(r"\b(?:last|past)\s+(\d{1,3})\s+days?\b", low)
    if last_n:
        n = max(1, min(365, int(last_n.group(1))))
        return ref - timedelta(days=n - 1), ref, f"last {n} days", True

    # 4. Relative day / week / month / year phrases
    if any(w in low for w in ("all time", "all-time", "overall total", "lifetime", "ever spent")):
        return date(2000, 1, 1), ref, "all time", True
    if any(w in low for w in ("yesterday", "gai kale", "gaikale", "ગઈ કાલે", "ગઈકાલે", "बीते कल")):
        y = ref - timedelta(days=1)
        return y, y, None, True
    if re.search(r"\b(?:today|aaje|aaj)\b", low) or "આજે" in text or "आज" in text:
        return ref, ref, None, True
    if any(w in low for w in ("last week", "previous week", "pachhla aathvadiya", "पिछले हफ्ते")):
        end = ref - timedelta(days=ref.weekday() + 1)
        start = end - timedelta(days=6)
        return start, end, None, True
    if any(w in low for w in ("this week", "current week", "aa aathvadiya", "इस हफ्ते")):
        start = ref - timedelta(days=ref.weekday())
        return start, ref, None, True
    if any(w in low for w in ("last month", "previous month", "prev month", "pachhla mahin", "ગયા મહિને", "ગયા મહિના", "પાછલા મહિને", "पिछले महीने", "पिछला महीना")):
        py, pm = _prev_month(ref.year, ref.month)
        s, e = _month_bounds(py, pm)
        return s, e, None, True
    if any(w in low for w in ("this month", "current month", "aa mahin", "આ મહિને", "આ મહિના", "इस महीने", "इस माह")):
        s, e = _month_bounds(ref.year, ref.month)
        return s, e, None, True
    if any(w in low for w in ("last year", "previous year", "ગયા વર્ષે", "पिछले साल")):
        return date(ref.year - 1, 1, 1), date(ref.year - 1, 12, 31), str(ref.year - 1), True
    if any(w in low for w in ("this year", "current year", "aa varsh", "આ વર્ષે", "इस साल")):
        return date(ref.year, 1, 1), date(ref.year, 12, 31), str(ref.year), True

    # 5. Named month (single)
    months = _extract_months_mentioned(text, ref)
    if len(months) == 1:
        y, mo = months[0]
        s, e = _month_bounds(y, mo)
        return s, e, None, True

    # 6. Year-only query (e.g. "in 2026")
    yr_match = re.search(r"\b(20[2-3]\d)\b", text)
    if yr_match and not months:
        y = int(yr_match.group(1))
        return date(y, 1, 1), date(y, 12, 31), str(y), True

    # Default: current month (not explicit)
    s, e = _month_bounds(ref.year, ref.month)
    return s, e, None, False


def _detect_merchant_in_query(text: str) -> tuple[str | None, list[str]]:
    """Detect merchant name and search tokens (including fuzzy typos) from user query.

    Returns (display_name, list_of_lowercase_search_terms).
    """
    low = (text or "").lower()

    # 1. Canonical prioritized rules (Swiggy Instamart before Swiggy, Rapido/Uber/Ola exact!)
    for canonical, _cat, patterns in MERCHANT_RULES:
        for pat in patterns:
            if pat.search(low):
                canon_low = canonical.lower()
                terms = [canon_low]
                if canon_low == "swiggy instamart":
                    terms = ["instamart"]
                elif canon_low == "bigbasket":
                    terms = ["bigbasket", "big basket", "bbnow"]
                elif canon_low == "jiomart":
                    terms = ["jiomart", "jio mart"]
                elif canon_low == "dmart":
                    terms = ["dmart", "d-mart", "d mart"]
                return canonical, terms

    # 2. Fuzzy typo match for known merchants (e.g., "zpeto", "blnkit", "rapldo", "uberr", "bigbaskt")
    ignore_words = {
        "spent", "spend", "spending", "total", "month", "months", "november", "december",
        "october", "september", "august", "july", "june", "april", "march", "february",
        "january", "money", "going", "where", "which", "highest", "lowest", "compare",
        "category", "categories", "expense", "expenses", "income", "salary", "savings",
        "saving", "balance", "remaining", "history", "recent", "transaction", "transactions",
        "budget", "budgets", "goals", "daily", "today", "yesterday", "about", "there",
        "would", "could", "should", "please", "thank", "thanks", "hello", "rupees", "rupaye",
        "rupiya", "kharch", "kharcha", "kharcho", "ketlo", "kitna", "batao", "batavo",
    }
    for tok in re.findall(r"[a-zA-Z]{4,18}", low):
        if tok in ignore_words:
            continue
        close = difflib.get_close_matches(tok, _FUZZY_KEYS, n=1, cutoff=0.78)
        if close:
            canon = _FUZZY_MERCHANT_MAP[close[0]][0]
            key = close[0]
            terms = [canon.lower()] if key == canon.lower() else [canon.lower(), key]
            return canon, terms

    # 3. Explicit "at <Merchant>" / "to <Merchant>" / "from <Merchant>" phrase fallback
    m = re.search(r"\b(?:at|to|paid\s+to)\s+([A-Za-z][A-Za-z0-9 &'\-]{2,28})(?:\?|$|\s+(?:in|for|during|this|last|on|between|from)\b)", text, re.IGNORECASE)
    if m:
        cand = m.group(1).strip()
        if cand.lower() not in {"home", "work", "all", "least", "most", "the", "my", "this", "last"}:
            return cand, [cand.lower()]

    return None, []


def _detect_category_in_query(text: str, user_category_names: list[str]) -> str | None:
    low = (text or "").lower()
    # First check exact user category names (longest first to avoid partial collisions)
    for cname in sorted(user_category_names, key=len, reverse=True):
        c_low = cname.lower()
        if c_low in {"other", "other income"}:
            continue
        if re.search(r"\b" + re.escape(c_low) + r"\b", low):
            return cname

    # Next check multilingual category aliases
    for canon, aliases in _CATEGORY_ALIASES.items():
        if canon == "other":
            continue
        for alias in aliases:
            if alias.isascii():
                if re.search(r"\b" + re.escape(alias) + r"\b", low):
                    # Prefer matching user category name if exists
                    for uc in user_category_names:
                        if uc.lower() == canon:
                            return uc
                    return canon.title()
            elif alias in text:
                for uc in user_category_names:
                    if uc.lower() == canon:
                        return uc
                return canon.title()
    return None


def _is_add_transaction_intent(text: str) -> bool:
    """Return True when the user is clearly asking to record/log/add a transaction."""
    raw = (text or "").strip()
    low = raw.lower()
    if not raw:
        return False

    # Never confuse questions / analytics queries with transaction creation
    if any(
        p in low
        for p in (
            "how much", "how many", "what is", "what was", "what are", "which category",
            "where is my", "where did", "compare", "comparison", "difference between",
            "show my", "list my", "transaction history", "recent transactions",
            "total expense", "total income", "total spent", "monthly expense",
            "category-wise", "category wise", "breakdown", "highest", "lowest",
            "ketlo", "ketla", "ketli", "kitna", "kitne", "kitni", "batavo", "batao",
            "કેટલો", "કેટલા", "કેટલી", "કઈ કેટેગરી", "कितना", "कितने", "कितनी", "कौन सी",
        )
    ):
        return False
    if raw.endswith("?"):
        return False

    # Explicit English command verbs
    if re.search(r"^(?:please\s+)?(?:add|log|record|enter|save|create|insert|register|spent|paid|bought|received|earned|got)\b", low):
        return True
    if re.search(r"\b(?:i\s+spent|i\s+paid|i\s+bought|i\s+received|i\s+earned|i\s+got|add\s+an?\s+(?:expense|income)|add\s+\d+|log\s+\d+|record\s+\d+)\b", low):
        return True
    # Gujarati & Hindi transaction logging verbs (script + transliteration)
    if any(
        tok in raw
        for tok in (
            "ખર્ચ્યા", "ખર્ચ્યો", "ખર્ચ્યું", "આપ્યા", "ભરાવ્યું", "ભર્યું", "ચૂકવ્યું",
            "ઉમેરો", "એડ કરો", "મળ્યા", "મળ્યો", "મળ્યું",
            "खर्च किए", "खर्च किया", "खर्च हुए", "जोड़ो", "जोड़ें", "ऐड करो",
            "मिले", "मिला", "मिली", "दिए", "दिया", "भरा",
        )
    ):
        return True
    if re.search(r"\b(?:kharchya|kharchyo|kharch\s+kiya|kharch\s+kiye|aapya|bharavyu|chukavyu|umero|malya|malyo|mila|mile|diye)\b", low):
        return True

    return False


def detect_intent(text: str, user_category_names: list[str]) -> str:
    """Deterministic intent classification for Arthly AI financial assistant."""
    low = (text or "").lower().strip()

    # Check non-financial unsupported requests cleanly
    unsupported_patterns = [
        r"\b(?:weather|temperature|forecast|rain|cricket|football|score|news|stock\s+price|crypto\s+price|bitcoin|recipe|joke|poem|song|translate|write\s+code|python\s+code|javascript|prime\s+minister|president|capital\s+of)\b",
    ]
    for pat in unsupported_patterns:
        if re.search(pat, low):
            return "unsupported"

    # Voice / Text transaction entry intent (ALWAYS returns confirmation draft, NEVER auto-saves!)
    if _is_add_transaction_intent(text):
        return "add_transaction"

    # Greeting / Help
    if re.fullmatch(r"(?:hi|hello|hey|namaste|kem\s*cho|good\s*(?:morning|afternoon|evening)|help|start|menu)[!.\s]*", low):
        return "greeting"
    if any(p in low for p in ("what can you do", "how can you help", "what do you support", "તમે શું કરી શકો", "आप क्या कर सकते")):
        return "greeting"

    # Compare months
    if any(w in low for w in ("compare", "comparison", "difference between", "vs ", "versus", "tulna", "સરખામણી", "તુલના", "तुलना")):
        return "compare_months"

    # Personal finance advice / coaching (uses real SQL snapshot + Groq when enabled)
    if any(
        p in low
        for p in (
            "how can i save", "how to save", "saving tips", "save more", "reduce expense",
            "reduce my expense", "cut down", "cut expense", "budget tip", "budget plan",
            "financial advice", "money advice", "financial health", "suggestion", "suggestions",
            "tips to save", "bachat kaise", "bachat ke upay", "bachat kevi rite",
            "બચત કેવી રીતે", "સલાહ", "बचत कैसे", "सलाह",
        )
    ):
        return "financial_advice"

    # Check merchant-specific spend query BEFORE generic expense summary
    merchant, _ = _detect_merchant_in_query(text)
    if merchant and any(
        w in low
        for w in ("spend", "spent", "spending", "paid", "pay", "total", "much", "expense", "expenses", "orders", "order", "at ", "on ", "to ", "ketlo", "ketla", "kitna", "kitne", "kharch", "ખર્ચ", "खर्च", "transactions", "history", "show", "list")
    ):
        return "merchant_spend"

    # Highest spending category
    if (
        any(w in low for w in ("highest", "top", "most", "biggest", "largest", "maximum", "max ", "sauthi vadhare", "sabse zyada", "sabse jyada", "સૌથી વધુ", "સૌથી વધારે", "सबसे ज्यादा", "सबसे अधिक"))
        and any(w in low for w in ("category", "categories", "spend", "spent", "spending", "expense", "expenses", "money", "kharch", "કેટેગરી", "ખર્ચ", "श्रेणी", "कैटेगरी", "खर्च"))
    ):
        return "highest_category"

    # Lowest spending category
    if (
        any(w in low for w in ("lowest", "least", "smallest", "minimum", "min ", "sauthi ochh", "sabse kam", "સૌથી ઓછ", "सबसे कम"))
        and any(w in low for w in ("category", "categories", "spend", "spent", "spending", "expense", "expenses", "kharch", "કેટેગરી", "ખર્ચ", "श्रेणी", "कैटेगरी", "खर्च"))
    ):
        return "lowest_category"

    # Category breakdown / "Where is my money going?"
    if any(
        p in low
        for p in (
            "where is my money going", "where did my money go", "where am i spending",
            "category-wise", "category wise", "by category", "breakdown", "category breakdown",
            "all categories", "each category", "મની ક્યાં", "ક્યાં ખર્ચ", "પૈસા ક્યાં",
            "पैसा कहां", "पैसे कहां", "कहां खर्च", "કેટેગરી મુજબ", "श्रेणी अनुसार",
        )
    ):
        return "category_breakdown"

    # Budget status
    if any(w in low for w in ("budget", "budgets", "limit", "બજેટ", "बजट")):
        return "budget_status"

    # Savings goals status
    if any(w in low for w in ("goal", "goals", "target", "લક્ષ્ય", "लक्ष्य")):
        return "goals_status"

    # Transaction history / list
    if any(
        p in low
        for p in (
            "transaction history", "recent transactions", "last transactions", "show transactions",
            "list transactions", "my transactions", "all transactions", "show expenses",
            "recent expenses", "last 5", "last 10", "history", "ટ્રાન્ઝેક્શન", "लेनदेन",
        )
    ):
        return "transaction_history"

    # Income summary
    if (
        any(w in low for w in ("income", "salary", "earned", "earning", "received", "credited", "aavak", "kamai", "aay", "આવક", "પગાર", "कमाई", "आय", "वेतन", "सैलरी"))
        and not any(w in low for w in ("saving", "savings", "balance", "remaining", "left"))
    ):
        return "income_summary"

    # Savings & remaining balance
    if any(w in low for w in ("saving", "savings", "saved", "balance", "remaining", "left", "bachat", "બચત", "બેલેન્સ", "બચેલ", "बचत", "बैलेंस", "बचा")):
        return "savings_balance"

    # Daily spending
    if any(
        w in low
        for w in ("daily", "per day", "each day", "day-wise", "day wise", "today", "yesterday", "average daily", "રોજ", "દરરોજ", "આજે", "ગઈકાલે", "दैनिक", "रोज", "आज", "कल")
    ):
        return "daily_spending"

    # Specific category spend query
    cat = _detect_category_in_query(text, user_category_names)
    if cat:
        return "category_detail"

    # Standalone merchant mention
    if merchant:
        return "merchant_spend"

    # General expense summary
    if any(
        w in low
        for w in (
            "spend", "spent", "spending", "expense", "expenses", "cost", "paid", "outflow",
            "kharch", "kharcha", "kharcho", "javak", "ખર્ચ", "જાવક", "खर्च", "व्यय",
            "how much", "total", "ketlo", "ketla", "kitna", "kitne",
        )
    ):
        if low.strip("?.! ") in {"how much", "how much?", "total", "total?", "ketlo", "kitna"}:
            return "clarification"
        return "expense_summary"

    # If user just typed a month name (e.g. "November?")
    if _extract_months_mentioned(text, date.today()):
        return "expense_summary"

    # Ambiguous short prompt
    if len(low.split()) <= 2:
        return "clarification"

    return "unsupported"


class ArthlyAIService:
    """Deterministic, SQL-backed local financial intelligence engine. Zero external LLM APIs."""

    @staticmethod
    def _sql_period_totals(db: Session, user_id: str, start: date, end: date) -> dict[str, Any]:
        row = (
            db.query(
                func.coalesce(
                    func.sum(case((Transaction.transaction_type == "EXPENSE", Transaction.amount), else_=0)),
                    0,
                ).label("expenses"),
                func.coalesce(
                    func.sum(case((Transaction.transaction_type == "INCOME", Transaction.amount), else_=0)),
                    0,
                ).label("income"),
                func.coalesce(
                    func.sum(case((Transaction.transaction_type == "EXPENSE", 1), else_=0)),
                    0,
                ).label("expense_count"),
                func.coalesce(
                    func.sum(case((Transaction.transaction_type == "INCOME", 1), else_=0)),
                    0,
                ).label("income_count"),
            )
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_date >= start,
                Transaction.transaction_date <= end,
            )
            .one()
        )
        expenses = round(float(Decimal(str(row.expenses))), 2)
        income = round(float(Decimal(str(row.income))), 2)
        exp_cnt = int(row.expense_count or 0)
        inc_cnt = int(row.income_count or 0)
        return {
            "expenses": expenses,
            "income": income,
            "savings": round(income - expenses, 2),
            "savings_rate": round(((income - expenses) / income) * 100, 1) if income > 0 else 0.0,
            "expense_count": exp_cnt,
            "income_count": inc_cnt,
            "total_count": exp_cnt + inc_cnt,
        }

    @staticmethod
    def _sql_category_breakdown(db: Session, user_id: str, start: date, end: date) -> list[dict[str, Any]]:
        rows = (
            db.query(
                Category.name,
                func.coalesce(func.sum(Transaction.amount), 0).label("total"),
                func.count(Transaction.id).label("tx_count"),
            )
            .join(Category, Category.id == Transaction.category_id)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= start,
                Transaction.transaction_date <= end,
            )
            .group_by(Category.id, Category.name)
            .order_by(func.sum(Transaction.amount).desc())
            .all()
        )
        grand_total = sum(float(Decimal(str(r.total))) for r in rows)
        items: list[dict[str, Any]] = []
        for r in rows:
            amt = round(float(Decimal(str(r.total))), 2)
            items.append(
                {
                    "category": r.name,
                    "amount": amt,
                    "count": int(r.tx_count),
                    "percentage": round((amt / grand_total) * 100, 1) if grand_total > 0 else 0.0,
                }
            )
        return items

    @staticmethod
    def _sql_merchant_stats(
        db: Session,
        user_id: str,
        start: date,
        end: date,
        canonical: str,
        search_terms: list[str],
    ) -> dict[str, Any]:
        filters = []
        for term in search_terms:
            pattern = f"%{term.lower()}%"
            filters.append(func.lower(Transaction.title).like(pattern))
            filters.append(func.lower(func.coalesce(Transaction.notes, "")).like(pattern))

        q = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= start,
                Transaction.transaction_date <= end,
                or_(*filters),
            )
        )
        # Prevent "Swiggy" queries from accidentally mixing in "Swiggy Instamart"
        if canonical.lower() == "swiggy":
            q = q.filter(
                ~func.lower(Transaction.title).like("%instamart%"),
                ~func.lower(func.coalesce(Transaction.notes, "")).like("%instamart%"),
            )

        rows = q.order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc()).all()
        # Deduplicate strictly by Transaction.id
        unique_txs = list({tx.id: tx for tx in rows}.values())
        total = round(sum(float(Decimal(str(tx.amount))) for tx in unique_txs), 2)
        return {
            "merchant": canonical,
            "total": total,
            "count": len(unique_txs),
            "transactions": [
                {
                    "id": tx.id,
                    "title": tx.title,
                    "amount": round(float(tx.amount), 2),
                    "date": tx.transaction_date.isoformat(),
                    "category": tx.category.name if tx.category else "Other",
                }
                for tx in unique_txs[:10]
            ],
        }

    @staticmethod
    def _sql_daily_expenses_by_day(
        db: Session, user_id: str, start: date, end: date
    ) -> dict[int, float]:
        """Aggregate daily expense totals keyed by day-of-month (1..31) via SQL."""
        rows = (
            db.query(
                Transaction.transaction_date,
                func.coalesce(func.sum(Transaction.amount), 0).label("total"),
            )
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= start,
                Transaction.transaction_date <= end,
            )
            .group_by(Transaction.transaction_date)
            .all()
        )
        return {r.transaction_date.day: round(float(Decimal(str(r.total))), 2) for r in rows}

    @staticmethod
    def _resolve_user_category(
        db: Session, user_id: str, tx_type: str, requested_name: str
    ) -> tuple[str | None, str]:
        """Match parsed category strictly against the user's existing Category rows."""
        user_cats = (
            db.query(Category)
            .filter(Category.user_id == user_id, Category.type == tx_type)
            .all()
        )
        if not user_cats:
            return None, requested_name

        by_lower = {c.name.strip().lower(): c for c in user_cats}
        req_low = (requested_name or "").strip().lower()

        # Exact match first
        if req_low in by_lower:
            c = by_lower[req_low]
            return c.id, c.name

        # Canonical synonym lookup
        synonym_groups = [
            ["groceries", "grocery", "kirana", "vegetables", "ration", "supermarket"],
            ["food", "dining", "restaurant", "meals", "breakfast", "lunch", "dinner"],
            ["travel", "transportation", "transport", "cab", "petrol", "fuel", "commute"],
            ["healthcare", "medical", "medicine", "doctor", "hospital", "health"],
            ["bills", "electricity", "internet", "mobile recharge", "utilities", "recharge"],
            ["monthly salary", "salary", "wages", "paycheck"],
            ["freelancing", "freelance", "consulting"],
            ["business income", "business"],
            ["other income", "other", "others", "miscellaneous"],
        ]
        for group in synonym_groups:
            if req_low in group:
                for candidate in group:
                    if candidate in by_lower:
                        c = by_lower[candidate]
                        return c.id, c.name

        # Substring fallback
        for low_name, cat in by_lower.items():
            if req_low and (req_low in low_name or low_name in req_low):
                return cat.id, cat.name

        # Fallback to Other / Other Income (always report actual category name!)
        for fallback in ("other", "others", "other income"):
            if fallback in by_lower:
                c = by_lower[fallback]
                return c.id, c.name

        first = user_cats[0]
        return first.id, first.name

    @staticmethod
    def _has_any_transactions(db: Session, user_id: str) -> bool:
        return (
            db.query(Transaction.id)
            .filter(Transaction.user_id == user_id)
            .first()
            is not None
        )

    @staticmethod
    def _msg_no_data(lang: str, period: str, has_any: bool) -> str:
        if not has_any:
            if lang == "gu":
                return "તમારા Arthly ખાતામાં હજી સુધી કોઈ ટ્રાન્ઝેક્શન રેકોર્ડ નથી. પહેલા ખર્ચ અથવા આવક ઉમેરો, પછી હું તમને સચોટ ગણતરી આપી શકીશ."
            if lang == "hi":
                return "आपके Arthly खाते में अभी तक कोई लेनदेन रिकॉर्ड नहीं है। पहले खर्च या आय जोड़ें, फिर मैं आपको सटीक गणना बता पाऊंगा।"
            return "You don't have any transactions recorded in Arthly yet. Add an expense or income first, and I'll calculate accurate insights from your data."
        if lang == "gu":
            return f"{period} માટે કોઈ ટ્રાન્ઝેક્શન રેકોર્ડ મળ્યા નથી."
        if lang == "hi":
            return f"{period} के लिए कोई लेनदेन रिकॉर्ड नहीं मिला।"
        return f"No transaction records were found for {period}."

    @classmethod
    def answer_question(
        cls,
        db: Session,
        user_id: str,
        question: str,
        conversation_lang: str = "en",
        explicit_lang: str | None = None,
        currency_symbol: str = "₹",
    ) -> dict[str, Any]:
        today = date.today()
        lang = detect_chat_language(question, current_lang=conversation_lang, explicit_lang=explicit_lang)
        user_cats = [c.name for c in db.query(Category.name).filter(Category.user_id == user_id).all()]
        intent = detect_intent(question, user_cats)
        start, end, custom_label, is_explicit = extract_date_range(question, today=today)
        period = _period_label(start, end, lang=lang, custom_label=custom_label)

        has_any = cls._has_any_transactions(db, user_id)
        meta: dict[str, Any] = {"intent": intent, "language": lang, "period": period, "start_date": start.isoformat(), "end_date": end.isoformat()}

        # --- Voice / Text Add Transaction (NEVER auto-saves; always returns Confirmation Preview!) ---
        if intent == "add_transaction":
            parsed = VoiceParserService.parse_speech_text(question, preferred_language=lang)
            cand = parsed["transactions"][0] if parsed.get("transactions") else None
            amt = cand.get("amount") if cand else None

            if not cand or amt is None or float(amt) <= 0:
                if lang == "gu":
                    reply = "આ ટ્રાન્ઝેક્શન ઉમેરવા માટે રકમ સ્પષ્ટ નથી મળી. કૃપા કરીને રકમ અને કેટેગરી સાથે ફરી જણાવો — ઉદાહરણ: \"આજે 100 રૂપિયા ખાવામાં ખર્ચ્યા\"."
                elif lang == "hi":
                    reply = "यह लेनदेन जोड़ने के लिए राशि स्पष्ट नहीं मिली। कृपया राशि और श्रेणी के साथ दोबारा बताएं — उदाहरण: \"आज 250 रुपये सब्जी पर खर्च किए\"."
                else:
                    reply = "I couldn't clearly detect the amount for this transaction. Please include the amount and category — for example: \"Add 30 rupees in food expense\" or \"Add 5000 rupees salary income\"."
                meta["missing_fields"] = ["amount"]
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            tx_type = (cand.get("transaction_type") or "EXPENSE").upper()
            if tx_type not in ("EXPENSE", "INCOME"):
                tx_type = "EXPENSE"
            # Override from explicit words like "income" / "salary" / "expense"
            q_low = question.lower()
            if re.search(r"\b(?:income|salary|received|earned|credited)\b", q_low) and not re.search(r"\bexpense\b", q_low):
                tx_type = "INCOME"
            elif re.search(r"\b(?:expense|spent|paid|bought)\b", q_low) and not re.search(r"\bincome\b", q_low):
                tx_type = "EXPENSE"

            cat_id, resolved_cat_name = cls._resolve_user_category(
                db, user_id, tx_type, cand.get("category_name") or ("Other Income" if tx_type == "INCOME" else "Other")
            )
            merchant_name = cand.get("merchant_name")
            title = (merchant_name or cand.get("title") or resolved_cat_name).strip()
            tx_date_str = cand.get("transaction_date") or today.isoformat()
            payment_mode = cand.get("payment_mode") if tx_type == "EXPENSE" else None
            amt_val = round(float(amt), 2)

            draft = {
                "title": title[:120],
                "amount": amt_val,
                "transaction_type": tx_type,
                "category_id": cat_id,
                "category_name": resolved_cat_name,
                "merchant_name": merchant_name,
                "transaction_date": tx_date_str,
                "payment_mode": payment_mode,
                "notes": f"Added via Arthly AI: {question.strip()[:200]}",
                "status": "PENDING_CONFIRMATION",
                "idempotency_key": uuid.uuid4().hex,
            }
            meta["transaction_draft"] = draft

            date_disp = "Today" if tx_date_str == today.isoformat() else tx_date_str
            type_disp = "Income" if tx_type == "INCOME" else "Expense"
            if lang == "gu":
                type_gu = "આવક" if tx_type == "INCOME" else "ખર્ચ"
                reply = (
                    f"ટ્રાન્ઝેક્શન પૂર્વાવલોકન તૈયાર છે:\n"
                    f"• પ્રકાર: {type_gu}\n"
                    f"• રકમ: {_fmt_inr(amt_val, currency_symbol)}\n"
                    f"• કેટેગરી: {resolved_cat_name}\n"
                    f"• તારીખ: {date_disp}\n\n"
                    f"કૃપા કરીને નીચે Confirm & Add દબાવીને સાચવો."
                )
            elif lang == "hi":
                type_hi = "आय" if tx_type == "INCOME" else "खर्च"
                reply = (
                    f"लेनदेन पूर्वावलोकन तैयार है:\n"
                    f"• प्रकार: {type_hi}\n"
                    f"• राशि: {_fmt_inr(amt_val, currency_symbol)}\n"
                    f"• श्रेणी: {resolved_cat_name}\n"
                    f"• तारीख: {date_disp}\n\n"
                    f"कृपया नीचे Confirm & Add दबाकर सेव करें।"
                )
            else:
                reply = (
                    f"I prepared this transaction for you — please review and confirm before I save it:\n"
                    f"• Type: {type_disp}\n"
                    f"• Amount: {_fmt_inr(amt_val, currency_symbol)}\n"
                    f"• Category: {resolved_cat_name}\n"
                    f"• Date: {date_disp}"
                )
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Financial Advice (Real SQL Snapshot + optional Groq coaching) ---
        if intent == "financial_advice":
            totals = cls._sql_period_totals(db, user_id, start, end)
            top_cats = cls._sql_category_breakdown(db, user_id, start, end)[:5]
            meta["financial_snapshot"] = {
                "period": period,
                "income": totals["income"],
                "expenses": totals["expenses"],
                "savings": totals["savings"],
                "savings_rate": totals["savings_rate"],
                "top_categories": top_cats,
            }
            if totals["total_count"] == 0:
                return {"content": cls._msg_no_data(lang, period, has_any), "language": lang, "intent": intent, "metadata": meta}

            top_line = ", ".join(f"{c['category']} ({_fmt_inr(c['amount'], currency_symbol)}, {c['percentage']}%)" for c in top_cats[:3])
            if lang == "gu":
                reply = (
                    f"{period} ના તમારા વાસ્તવિક ડેટા પરથી:\n"
                    f"• આવક: {_fmt_inr(totals['income'], currency_symbol)} | ખર્ચ: {_fmt_inr(totals['expenses'], currency_symbol)} | બચત: {_fmt_inr(totals['savings'], currency_symbol)} ({totals['savings_rate']}%)\n"
                    + (f"• સૌથી વધુ ખર્ચ: {top_line}\n" if top_line else "")
                    + "સૂચન: તમારી મુખ્ય કેટેગરીમાં 10% બચત કરવાનું લક્ષ્ય રાખો અને તેના માટે માસિક બજેટ સેટ કરો."
                )
            elif lang == "hi":
                reply = (
                    f"{period} के आपके वास्तविक डेटा के आधार पर:\n"
                    f"• आय: {_fmt_inr(totals['income'], currency_symbol)} | खर्च: {_fmt_inr(totals['expenses'], currency_symbol)} | बचत: {_fmt_inr(totals['savings'], currency_symbol)} ({totals['savings_rate']}%)\n"
                    + (f"• प्रमुख खर्च: {top_line}\n" if top_line else "")
                    + "सुझाव: अपनी सबसे बड़ी खर्च श्रेणी में 10% कटौती का लक्ष्य रखें और मासिक बजट सेट करें।"
                )
            else:
                reply = (
                    f"Based on your real Arthly data for {period}:\n"
                    f"• Income: {_fmt_inr(totals['income'], currency_symbol)} | Expenses: {_fmt_inr(totals['expenses'], currency_symbol)} | Savings: {_fmt_inr(totals['savings'], currency_symbol)} ({totals['savings_rate']}%)\n"
                    + (f"• Top categories: {top_line}\n" if top_line else "")
                    + "Tip: Focus on trimming your top spending category by 10% and setting a monthly budget limit in Arthly."
                )
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Greeting / Help ---
        if intent == "greeting":
            if lang == "gu":
                reply = (
                    "નમસ્તે! હું Arthly AI છું — તમારો વ્યક્તિગત નાણાકીય સહાયક.\n\n"
                    "તમે મને તમારા વાસ્તવિક ડેટા પરથી પૂછી શકો છો:\n"
                    "• આ મહિને અથવા નવેમ્બરમાં મેં કેટલો ખર્ચ કર્યો?\n"
                    "• મારો સૌથી વધુ ખર્ચ કઈ કેટેગરીમાં છે?\n"
                    "• Zepto, Swiggy અથવા Rapido પર મેં કેટલો ખર્ચ કર્યો?\n"
                    "• નવેમ્બર અને ડિસેમ્બરના ખર્ચની સરખામણી કરો."
                )
            elif lang == "hi":
                reply = (
                    "नमस्ते! मैं Arthly AI हूँ — आपका व्यक्तिगत वित्तीय सहायक।\n\n"
                    "आप मुझसे अपने वास्तविक डेटा के बारे में पूछ सकते हैं:\n"
                    "• इस महीने या नवंबर में मैंने कितना खर्च किया?\n"
                    "• मेरा सबसे ज़्यादा खर्च किस श्रेणी में है?\n"
                    "• Zepto, Swiggy या Rapido पर कितना खर्च हुआ?\n"
                    "• नवंबर और दिसंबर के खर्च की तुलना करें।"
                )
            else:
                reply = (
                    "Hello! I'm Arthly AI, your personal finance assistant powered directly by your real Arthly database.\n\n"
                    "You can ask me:\n"
                    "• How much did I spend this month (or in November)?\n"
                    "• Which category has the highest or lowest expense?\n"
                    "• How much did I spend at Zepto, Rapido, or Uber?\n"
                    "• Compare November and December.\n"
                    "• Show my income, savings, balance, budgets, or recent transactions."
                )
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Clarification / Unsupported ---
        if intent == "clarification":
            if lang == "gu":
                reply = "તમે કઈ માહિતી જાણવા માંગો છો? ઉદાહરણ: \"આ મહિને મારો કુલ ખર્ચ કેટલો છે?\" અથવા \"મારી સૌથી વધુ ખર્ચવાળી કેટેગરી કઈ છે?\""
            elif lang == "hi":
                reply = "कृपया थोड़ा स्पष्ट बताएं कि आप क्या जानना चाहते हैं? उदाहरण: \"इस महीने मेरा कुल खर्च कितना है?\" या \"मेरी सबसे ज़्यादा खर्च वाली श्रेणी कौन सी है?\""
            else:
                reply = "Could you clarify what you'd like to check? For example: \"How much did I spend this month?\", \"What is my highest spending category?\", or \"How much did I spend at Zepto?\""
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        if intent == "unsupported":
            if lang == "gu":
                reply = "હું ફક્ત તમારા Arthly નાણાકીય ડેટા (ખર્ચ, આવક, બચત, કેટેગરી, મર્ચન્ટ ખર્ચ, બજેટ અને લક્ષ્યો) વિશે સચોટ જવાબ આપી શકું છું."
            elif lang == "hi":
                reply = "मैं केवल आपके Arthly वित्तीय डेटा (खर्च, आय, बचत, श्रेणी, मर्चेंट खर्च, बजट और लक्ष्य) पर आधारित सटीक उत्तर दे सकता हूँ।"
            else:
                reply = "I can only answer questions backed by your Arthly financial data—such as expenses, income, savings, balance, categories, merchant spending, monthly comparisons, budgets, goals, and transaction history."
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Compare Months (Rich SQL-backed Graphical Comparison) ---
        if intent == "compare_months":
            months = _extract_months_mentioned(question, today)
            if len(months) >= 2:
                (y1, m1), (y2, m2) = months[0], months[1]
            else:
                # Default: compare previous month vs current month
                y2, m2 = today.year, today.month
                y1, m1 = _prev_month(y2, m2)

            s1, e1 = _month_bounds(y1, m1)
            s2, e2 = _month_bounds(y2, m2)
            t1 = cls._sql_period_totals(db, user_id, s1, e1)
            t2 = cls._sql_period_totals(db, user_id, s2, e2)
            l1 = _period_label(s1, e1, lang=lang)
            l2 = _period_label(s2, e2, lang=lang)
            sl1 = f"{calendar.month_abbr[m1]} {y1}"
            sl2 = f"{calendar.month_abbr[m2]} {y2}"

            last_day_m1 = calendar.monthrange(y1, m1)[1]
            last_day_m2 = calendar.monthrange(y2, m2)[1]
            is_mtd = (
                (y2 == today.year and m2 == today.month and today.day < last_day_m2)
                or (y1 == today.year and m1 == today.month and today.day < last_day_m1)
            )

            exp_diff = round(t2["expenses"] - t1["expenses"], 2)
            pct_val: float | None = None
            pct_str = ""
            if t1["expenses"] > 0:
                pct_val = round(((t2["expenses"] - t1["expenses"]) / t1["expenses"]) * 100, 1)
                pct_str = f" ({pct_val:+.1f}%)"
            direction = "increase" if exp_diff > 0 else ("decrease" if exp_diff < 0 else "same")

            # SQL category-wise breakdown for BOTH months
            cats1 = cls._sql_category_breakdown(db, user_id, s1, e1)
            cats2 = cls._sql_category_breakdown(db, user_id, s2, e2)
            c1_map = {c["category"]: c for c in cats1}
            c2_map = {c["category"]: c for c in cats2}
            all_cat_names = sorted(
                set(c1_map.keys()) | set(c2_map.keys()),
                key=lambda name: (c2_map.get(name, {}).get("amount", 0.0) + c1_map.get(name, {}).get("amount", 0.0)),
                reverse=True,
            )
            category_comparison = []
            for cname in all_cat_names:
                p_amt = float(c1_map.get(cname, {}).get("amount", 0.0))
                c_amt = float(c2_map.get(cname, {}).get("amount", 0.0))
                c_diff = round(c_amt - p_amt, 2)
                c_pct = round(((c_amt - p_amt) / p_amt) * 100, 1) if p_amt > 0 else None
                category_comparison.append(
                    {
                        "category": cname,
                        "prev_amount": round(p_amt, 2),
                        "curr_amount": round(c_amt, 2),
                        "diff": c_diff,
                        "pct_change": c_pct,
                    }
                )

            highest_category = cats2[0] if cats2 else (cats1[0] if cats1 else None)
            lowest_category = cats2[-1] if cats2 else (cats1[-1] if cats1 else None)

            # SQL daily trend series for line chart
            daily1 = cls._sql_daily_expenses_by_day(db, user_id, s1, e1)
            daily2 = cls._sql_daily_expenses_by_day(db, user_id, s2, e2)
            max_day = max(last_day_m1, last_day_m2)
            daily_trend_series = [
                {
                    "day": d,
                    "prev_expense": daily1.get(d, 0.0),
                    "curr_expense": daily2.get(d, 0.0),
                }
                for d in range(1, max_day + 1)
            ]

            meta["comparison"] = {
                "month_1": {"label": l1, "short_label": sl1, "year": y1, "month": m1, **t1},
                "month_2": {"label": l2, "short_label": sl2, "year": y2, "month": m2, **t2},
                "is_month_to_date": is_mtd,
                "expense_diff": exp_diff,
                "expense_pct_change": pct_val,
                "direction": direction,
                "highest_category": highest_category,
                "lowest_category": lowest_category,
                "monthly_bar_series": [
                    {"label": sl1, "expenses": t1["expenses"], "income": t1["income"], "savings": t1["savings"]},
                    {"label": sl2, "expenses": t2["expenses"], "income": t2["income"], "savings": t2["savings"]},
                ],
                "category_comparison": category_comparison,
                "daily_trend_series": daily_trend_series,
            }

            if t1["total_count"] == 0 and t2["total_count"] == 0:
                return {"content": cls._msg_no_data(lang, f"{l1} & {l2}", has_any), "language": lang, "intent": intent, "metadata": meta}

            mtd_tag_en = " (Month-to-Date)" if is_mtd else ""
            mtd_tag_gu = " (ચાલુ મહિના સુધી)" if is_mtd else ""
            mtd_tag_hi = " (माह-दर-तिथि)" if is_mtd else ""
            if lang == "gu":
                trend = "વધારે" if exp_diff > 0 else ("ઓછો" if exp_diff < 0 else "સમાન")
                reply = (
                    f"{l1} vs {l2}{mtd_tag_gu}: {l2} નો ખર્ચ {_fmt_inr(t2['expenses'], currency_symbol)} "
                    f"({l1}: {_fmt_inr(t1['expenses'], currency_symbol)}) — {_fmt_inr(abs(exp_diff), currency_symbol)}{pct_str} {trend}."
                )
            elif lang == "hi":
                trend = "ज़्यादा" if exp_diff > 0 else ("कम" if exp_diff < 0 else "बराबर")
                reply = (
                    f"{l1} बनाम {l2}{mtd_tag_hi}: {l2} का खर्च {_fmt_inr(t2['expenses'], currency_symbol)} "
                    f"({l1}: {_fmt_inr(t1['expenses'], currency_symbol)}) — {_fmt_inr(abs(exp_diff), currency_symbol)}{pct_str} {trend}।"
                )
            else:
                direction_word = "more" if exp_diff > 0 else ("less" if exp_diff < 0 else "the same")
                reply = (
                    f"Monthly Expense Comparison{mtd_tag_en}: {l1} ({_fmt_inr(t1['expenses'], currency_symbol)}) "
                    f"vs {l2} ({_fmt_inr(t2['expenses'], currency_symbol)}). "
                    f"Difference: {_fmt_inr(abs(exp_diff), currency_symbol)} {direction_word}{pct_str}."
                )
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Merchant Spend ---
        if intent == "merchant_spend":
            merchant, terms = _detect_merchant_in_query(question)
            if not merchant:
                return {"content": cls._msg_no_data(lang, period, has_any), "language": lang, "intent": intent, "metadata": meta}
            stats = cls._sql_merchant_stats(db, user_id, start, end, merchant, terms)
            # If user didn't specify a period and current month has 0 matches, check all-time honestly
            if stats["count"] == 0 and not is_explicit:
                all_stats = cls._sql_merchant_stats(db, user_id, date(2000, 1, 1), today, merchant, terms)
                if all_stats["count"] > 0:
                    stats = all_stats
                    period = "all time" if lang == "en" else ("અત્યાર સુધી" if lang == "gu" else "अब तक")
            meta["merchant"] = stats
            if stats["count"] == 0:
                if lang == "gu":
                    reply = f"{period} દરમિયાન {merchant} પર કોઈ ખર્ચ રેકોર્ડ મળ્યો નથી."
                elif lang == "hi":
                    reply = f"{period} के दौरान {merchant} पर कोई खर्च रिकॉर्ड नहीं मिला।"
                else:
                    reply = f"No expenses matching {merchant} were found for {period}."
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            lines = [f"• {t['date']}: {t['title']} — {_fmt_inr(t['amount'], currency_symbol)} ({t['category']})" for t in stats["transactions"][:5]]
            if lang == "gu":
                reply = f"{period} દરમિયાન {merchant} પર તમારો કુલ ખર્ચ {_fmt_inr(stats['total'], currency_symbol)} ({stats['count']} ટ્રાન્ઝેક્શન) છે.\n" + "\n".join(lines)
            elif lang == "hi":
                reply = f"{period} के दौरान {merchant} पर आपका कुल खर्च {_fmt_inr(stats['total'], currency_symbol)} ({stats['count']} लेनदेन) है।\n" + "\n".join(lines)
            else:
                tx_word = "transaction" if stats["count"] == 1 else "transactions"
                reply = f"You spent {_fmt_inr(stats['total'], currency_symbol)} at {merchant} in {period} ({stats['count']} {tx_word}):\n" + "\n".join(lines)
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Category Breakdown / Highest / Lowest ---
        if intent in ("highest_category", "lowest_category", "category_breakdown"):
            breakdown = cls._sql_category_breakdown(db, user_id, start, end)
            # If user didn't specify a period and current month is empty, try all time only for clarity?
            # No — strictly report current month if empty, and mention all-time only if helpful!
            meta["categories"] = breakdown
            if not breakdown:
                if lang == "gu":
                    reply = f"{period} માં કોઈ ખર્ચ રેકોર્ડ નથી." if has_any else cls._msg_no_data(lang, period, False)
                elif lang == "hi":
                    reply = f"{period} में कोई खर्च रिकॉर्ड नहीं है।" if has_any else cls._msg_no_data(lang, period, False)
                else:
                    reply = cls._msg_no_data(lang, period, has_any)
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            grand = round(sum(item["amount"] for item in breakdown), 2)
            top = breakdown[0]
            low_item = breakdown[-1]

            if intent == "highest_category":
                lines = [f"• {c['category']}: {_fmt_inr(c['amount'], currency_symbol)} ({c['percentage']}%)" for c in breakdown[:5]]
                if lang == "gu":
                    reply = f"{period} માં તમારો સૌથી વધુ ખર્ચ {top['category']} કેટેગરીમાં {_fmt_inr(top['amount'], currency_symbol)} ({top['percentage']}%) છે.\n\nમુખ્ય કેટેગરીઓ:\n" + "\n".join(lines)
                elif lang == "hi":
                    reply = f"{period} में आपका सबसे ज़्यादा खर्च {top['category']} श्रेणी में {_fmt_inr(top['amount'], currency_symbol)} ({top['percentage']}%) है।\n\nप्रमुख श्रेणियां:\n" + "\n".join(lines)
                else:
                    reply = (
                        f"Your highest spending category in {period} is {top['category']} at {_fmt_inr(top['amount'], currency_symbol)} "
                        f"({top['percentage']}% of {_fmt_inr(grand, currency_symbol)} total expenses).\n\nTop breakdown:\n" + "\n".join(lines)
                    )
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            if intent == "lowest_category":
                if lang == "gu":
                    reply = f"{period} માં તમારો સૌથી ઓછો ખર્ચ {low_item['category']} કેટેગરીમાં {_fmt_inr(low_item['amount'], currency_symbol)} ({low_item['percentage']}%) છે."
                elif lang == "hi":
                    reply = f"{period} में आपका सबसे कम खर्च {low_item['category']} श्रेणी में {_fmt_inr(low_item['amount'], currency_symbol)} ({low_item['percentage']}%) है।"
                else:
                    reply = (
                        f"Your lowest spending category (with recorded expenses) in {period} is {low_item['category']} "
                        f"at {_fmt_inr(low_item['amount'], currency_symbol)} ({low_item['percentage']}% of {_fmt_inr(grand, currency_symbol)})."
                    )
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            # Full category breakdown
            lines = [f"• {c['category']}: {_fmt_inr(c['amount'], currency_symbol)} ({c['percentage']}%, {c['count']} tx)" for c in breakdown[:8]]
            if lang == "gu":
                reply = f"{period} નો કેટેગરી મુજબ ખર્ચ (કુલ {_fmt_inr(grand, currency_symbol)}):\n" + "\n".join(lines)
            elif lang == "hi":
                reply = f"{period} का श्रेणी अनुसार खर्च (कुल {_fmt_inr(grand, currency_symbol)}):\n" + "\n".join(lines)
            else:
                reply = f"Category-wise expenses for {period} (Total: {_fmt_inr(grand, currency_symbol)}):\n" + "\n".join(lines)
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Specific Category Detail ---
        if intent == "category_detail":
            cat_name = _detect_category_in_query(question, user_cats) or ""
            cat_row = (
                db.query(
                    Category.name,
                    func.coalesce(func.sum(Transaction.amount), 0).label("total"),
                    func.count(Transaction.id).label("cnt"),
                )
                .join(Category, Category.id == Transaction.category_id)
                .filter(
                    Transaction.user_id == user_id,
                    Transaction.transaction_type == "EXPENSE",
                    func.lower(Category.name) == cat_name.lower(),
                    Transaction.transaction_date >= start,
                    Transaction.transaction_date <= end,
                )
                .group_by(Category.name)
                .first()
            )
            amt = round(float(Decimal(str(cat_row.total))), 2) if cat_row else 0.0
            cnt = int(cat_row.cnt) if cat_row else 0
            meta["category_detail"] = {"category": cat_name, "amount": amt, "count": cnt}
            if cnt == 0:
                if lang == "gu":
                    reply = f"{period} દરમિયાન {cat_name} કેટેગરીમાં કોઈ ખર્ચ નોંધાયેલો નથી."
                elif lang == "hi":
                    reply = f"{period} के दौरान {cat_name} श्रेणी में कोई खर्च दर्ज नहीं है।"
                else:
                    reply = f"You have no recorded expenses in {cat_name} for {period}."
            else:
                if lang == "gu":
                    reply = f"{period} દરમિયાન {cat_name} કેટેગરીમાં તમારો કુલ ખર્ચ {_fmt_inr(amt, currency_symbol)} ({cnt} ટ્રાન્ઝેક્શન) છે."
                elif lang == "hi":
                    reply = f"{period} के दौरान {cat_name} श्रेणी में आपका कुल खर्च {_fmt_inr(amt, currency_symbol)} ({cnt} लेनदेन) है।"
                else:
                    tx_word = "transaction" if cnt == 1 else "transactions"
                    reply = f"Your {cat_name} expenses for {period} total {_fmt_inr(amt, currency_symbol)} across {cnt} {tx_word}."
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Income Summary ---
        if intent == "income_summary":
            totals = cls._sql_period_totals(db, user_id, start, end)
            meta["totals"] = totals
            if totals["income_count"] == 0:
                if lang == "gu":
                    reply = f"{period} માટે કોઈ આવક રેકોર્ડ મળ્યો નથી."
                elif lang == "hi":
                    reply = f"{period} के लिए कोई आय रिकॉर्ड नहीं मिला।"
                else:
                    reply = f"No income records were found for {period}."
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            if lang == "gu":
                reply = f"{period} માટે તમારી કુલ આવક {_fmt_inr(totals['income'], currency_symbol)} ({totals['income_count']} ટ્રાન્ઝેક્શન) છે."
            elif lang == "hi":
                reply = f"{period} के लिए आपकी कुल आय {_fmt_inr(totals['income'], currency_symbol)} ({totals['income_count']} लेनदेन) है।"
            else:
                reply = f"Your total income for {period} is {_fmt_inr(totals['income'], currency_symbol)} ({totals['income_count']} transactions)."
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Savings & Remaining Balance ---
        if intent == "savings_balance":
            totals = cls._sql_period_totals(db, user_id, start, end)
            meta["totals"] = totals
            if totals["total_count"] == 0:
                return {"content": cls._msg_no_data(lang, period, has_any), "language": lang, "intent": intent, "metadata": meta}

            if lang == "gu":
                reply = (
                    f"{period} ની બચત અને બેલેન્સ વિગત:\n"
                    f"• કુલ આવક: {_fmt_inr(totals['income'], currency_symbol)}\n"
                    f"• કુલ ખર્ચ: {_fmt_inr(totals['expenses'], currency_symbol)}\n"
                    f"• બાકી બેલેન્સ / બચત: {_fmt_inr(totals['savings'], currency_symbol)} ({totals['savings_rate']}%)"
                )
            elif lang == "hi":
                reply = (
                    f"{period} की बचत और बैलेंस विवरण:\n"
                    f"• कुल आय: {_fmt_inr(totals['income'], currency_symbol)}\n"
                    f"• कुल खर्च: {_fmt_inr(totals['expenses'], currency_symbol)}\n"
                    f"• शेष बैलेंस / बचत: {_fmt_inr(totals['savings'], currency_symbol)} ({totals['savings_rate']}%)"
                )
            else:
                reply = (
                    f"Savings & balance summary for {period}:\n"
                    f"• Total Income: {_fmt_inr(totals['income'], currency_symbol)}\n"
                    f"• Total Expenses: {_fmt_inr(totals['expenses'], currency_symbol)}\n"
                    f"• Remaining Balance / Savings: {_fmt_inr(totals['savings'], currency_symbol)} ({totals['savings_rate']}% savings rate)"
                )
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Daily Spending ---
        if intent == "daily_spending":
            daily_rows = (
                db.query(
                    Transaction.transaction_date,
                    func.coalesce(func.sum(Transaction.amount), 0).label("total"),
                    func.count(Transaction.id).label("cnt"),
                )
                .filter(
                    Transaction.user_id == user_id,
                    Transaction.transaction_type == "EXPENSE",
                    Transaction.transaction_date >= start,
                    Transaction.transaction_date <= end,
                )
                .group_by(Transaction.transaction_date)
                .order_by(Transaction.transaction_date.desc())
                .all()
            )
            if not daily_rows:
                return {"content": cls._msg_no_data(lang, period, has_any), "language": lang, "intent": intent, "metadata": meta}

            grand = round(sum(float(Decimal(str(r.total))) for r in daily_rows), 2)
            active_days = len(daily_rows)
            avg_per_active = round(grand / active_days, 2)
            span_days = max(1, (min(end, today) - start).days + 1)
            avg_calendar = round(grand / span_days, 2)
            lines = [f"• {r.transaction_date.strftime('%d %b %Y')}: {_fmt_inr(float(r.total), currency_symbol)} ({r.cnt} tx)" for r in daily_rows[:7]]
            meta["daily"] = {"total": grand, "active_days": active_days, "avg_daily": avg_calendar}

            if lang == "gu":
                reply = f"{period} નો દૈનિક ખર્ચ (કુલ {_fmt_inr(grand, currency_symbol)}, સરેરાશ {_fmt_inr(avg_calendar, currency_symbol)}/દિવસ):\n" + "\n".join(lines)
            elif lang == "hi":
                reply = f"{period} का दैनिक खर्च (कुल {_fmt_inr(grand, currency_symbol)}, औसत {_fmt_inr(avg_calendar, currency_symbol)}/दिन):\n" + "\n".join(lines)
            else:
                reply = (
                    f"Daily spending for {period}: {_fmt_inr(grand, currency_symbol)} total "
                    f"(avg {_fmt_inr(avg_calendar, currency_symbol)}/day across {span_days} days, {_fmt_inr(avg_per_active, currency_symbol)} per active day).\n"
                    + "\n".join(lines)
                )
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Transaction History ---
        if intent == "transaction_history":
            limit_match = re.search(r"\b(?:last|recent|top)\s+(\d{1,2})\b", question.lower())
            limit = min(15, max(1, int(limit_match.group(1)))) if limit_match else 8
            q = (
                db.query(Transaction)
                .options(joinedload(Transaction.category))
                .filter(Transaction.user_id == user_id)
            )
            if is_explicit:
                q = q.filter(Transaction.transaction_date >= start, Transaction.transaction_date <= end)
            rows = q.order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc()).limit(limit).all()
            if not rows:
                return {"content": cls._msg_no_data(lang, period if is_explicit else "your account", has_any), "language": lang, "intent": intent, "metadata": meta}

            lines = [
                f"• {tx.transaction_date.strftime('%d %b %Y')} | {tx.transaction_type} | {tx.title}: {_fmt_inr(float(tx.amount), currency_symbol)} ({tx.category.name if tx.category else 'Other'})"
                for tx in rows
            ]
            meta["transaction_count"] = len(rows)
            if lang == "gu":
                reply = f"તમારા છેલ્લા {len(rows)} ટ્રાન્ઝેક્શન:\n" + "\n".join(lines)
            elif lang == "hi":
                reply = f"आपके अंतिम {len(rows)} लेनदेन:\n" + "\n".join(lines)
            else:
                reply = f"Your latest {len(rows)} transactions:\n" + "\n".join(lines)
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        # --- Budgets Status ---
        if intent == "budget_status":
            target_year, target_month = start.year, start.month
            budgets = (
                db.query(Budget)
                .options(joinedload(Budget.category))
                .filter(Budget.user_id == user_id, Budget.year == target_year, Budget.month == target_month)
                .all()
            )
            if not budgets:
                if lang == "gu":
                    reply = f"{period} માટે કોઈ બજેટ સેટ કરેલ નથી."
                elif lang == "hi":
                    reply = f"{period} के लिए कोई बजट सेट नहीं है।"
                else:
                    reply = f"You haven't set any budgets for {period}."
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

            b_start, b_end = _month_bounds(target_year, target_month)
            cat_spend_rows = (
                db.query(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
                .filter(
                    Transaction.user_id == user_id,
                    Transaction.transaction_type == "EXPENSE",
                    Transaction.transaction_date >= b_start,
                    Transaction.transaction_date <= b_end,
                )
                .group_by(Transaction.category_id)
                .all()
            )
            spend_map = {cid: float(Decimal(str(tot))) for cid, tot in cat_spend_rows}
            total_spend = sum(spend_map.values())
            lines = []
            for b in budgets:
                bname = b.category.name if b.category else "Overall Monthly"
                spent = round(total_spend if b.category_id is None else spend_map.get(b.category_id, 0.0), 2)
                lim = round(float(b.limit_amount), 2)
                pct = round((spent / lim) * 100, 1) if lim > 0 else 0.0
                lines.append(f"• {bname}: {_fmt_inr(spent, currency_symbol)} / {_fmt_inr(lim, currency_symbol)} ({pct}%)")
            header = f"{period} બજેટ સ્થિતિ:" if lang == "gu" else (f"{period} बजट स्थिति:" if lang == "hi" else f"Budget status for {period}:")
            return {"content": header + "\n" + "\n".join(lines), "language": lang, "intent": intent, "metadata": meta}

        # --- Savings Goals ---
        if intent == "goals_status":
            goals = db.query(SavingsGoal).filter(SavingsGoal.user_id == user_id).order_by(SavingsGoal.target_date.asc()).all()
            if not goals:
                if lang == "gu":
                    reply = "તમારું હજી સુધી કોઈ બચત લક્ષ્ય સેટ કરેલ નથી."
                elif lang == "hi":
                    reply = "आपका अभी तक कोई बचत लक्ष्य सेट नहीं है।"
                else:
                    reply = "You don't have any savings goals yet. You can create one from the Savings & Goals page."
                return {"content": reply, "language": lang, "intent": intent, "metadata": meta}
            lines = []
            for g in goals[:8]:
                cur = round(float(g.current_amount), 2)
                tgt = round(float(g.target_amount), 2)
                pct = round((cur / tgt) * 100, 1) if tgt > 0 else 0.0
                lines.append(f"• {g.name}: {_fmt_inr(cur, currency_symbol)} / {_fmt_inr(tgt, currency_symbol)} ({pct}%, {g.status})")
            header = "તમારા બચત લક્ષ્યો:" if lang == "gu" else ("आपके बचत लक्ष्य:" if lang == "hi" else "Your savings goals:")
            return {"content": header + "\n" + "\n".join(lines), "language": lang, "intent": intent, "metadata": meta}

        # --- Default: Expense Summary ---
        totals = cls._sql_period_totals(db, user_id, start, end)
        meta["totals"] = totals
        if totals["expense_count"] == 0:
            if not has_any:
                return {"content": cls._msg_no_data(lang, period, False), "language": lang, "intent": intent, "metadata": meta}
            if lang == "gu":
                reply = f"{period} દરમિયાન કોઈ ખર્ચ રેકોર્ડ મળ્યો નથી (આવક: {_fmt_inr(totals['income'], currency_symbol)})."
            elif lang == "hi":
                reply = f"{period} के दौरान कोई खर्च रिकॉर्ड नहीं मिला (आय: {_fmt_inr(totals['income'], currency_symbol)})।"
            else:
                reply = f"You have no recorded expenses for {period}." + (f" (Recorded income: {_fmt_inr(totals['income'], currency_symbol)}.)" if totals["income"] > 0 else "")
            return {"content": reply, "language": lang, "intent": intent, "metadata": meta}

        top_cats = cls._sql_category_breakdown(db, user_id, start, end)[:3]
        cat_line = ", ".join(f"{c['category']}: {_fmt_inr(c['amount'], currency_symbol)}" for c in top_cats)
        if lang == "gu":
            reply = (
                f"{period} માં તમારો કુલ ખર્ચ {_fmt_inr(totals['expenses'], currency_symbol)} છે ({totals['expense_count']} ટ્રાન્ઝેક્શન).\n"
                f"• આવક: {_fmt_inr(totals['income'], currency_symbol)} | બચત: {_fmt_inr(totals['savings'], currency_symbol)}"
                + (f"\n• મુખ્ય કેટેગરીઓ: {cat_line}" if cat_line else "")
            )
        elif lang == "hi":
            reply = (
                f"{period} में आपका कुल खर्च {_fmt_inr(totals['expenses'], currency_symbol)} है ({totals['expense_count']} लेनदेन)।\n"
                f"• आय: {_fmt_inr(totals['income'], currency_symbol)} | बचत: {_fmt_inr(totals['savings'], currency_symbol)}"
                + (f"\n• प्रमुख श्रेणियां: {cat_line}" if cat_line else "")
            )
        else:
            tx_word = "transaction" if totals["expense_count"] == 1 else "transactions"
            reply = (
                f"Your total expenses for {period} are {_fmt_inr(totals['expenses'], currency_symbol)} across {totals['expense_count']} {tx_word}.\n"
                f"• Income: {_fmt_inr(totals['income'], currency_symbol)} | Remaining Balance: {_fmt_inr(totals['savings'], currency_symbol)}"
                + (f"\n• Top categories: {cat_line}" if cat_line else "")
            )
        return {"content": reply, "language": lang, "intent": intent, "metadata": meta}
