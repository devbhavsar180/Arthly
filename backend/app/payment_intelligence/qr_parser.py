"""Strict NPCI-compatible UPI QR URI parser and intent URI builder."""
from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import parse_qs, quote, unquote_plus, urlparse

_VPA_RE = re.compile(r"^[a-zA-Z0-9._\-]{2,128}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$")
# Common merchant-only handles / prefixes (heuristic only — never guaranteed)
_MERCHANT_HANDLE_HINTS = (
    "paytmqr", "bharatpe", "merchant", "biz", "store", "shop", "pos",
    "rzp", "razorpay", "cashfree", "pinelabs", "payu",
)


def is_valid_vpa(vpa: str | None) -> bool:
    if not vpa:
        return False
    return bool(_VPA_RE.match(vpa.strip()))


def is_likely_personal_vpa(vpa: str | None, merchant_code: str | None) -> bool:
    """Heuristic indicating whether a VPA lacks P2M merchant markers (Google Pay may block prefilled intents)."""
    if merchant_code and merchant_code.strip() and merchant_code.strip() != "0000":
        return False
    if not vpa:
        return True
    local = vpa.split("@", 1)[0].lower()
    if re.match(r"^(?:paytmqr|bharatpe|rzp|pinelabs|q\d{4,}|m\d{4,})", local):
        return False
    if any(h in local for h in _MERCHANT_HANDLE_HINTS):
        return False
    return True


def parse_upi_qr(raw_qr: str) -> dict[str, Any]:
    """Parse and validate a UPI QR payload strictly.

    Supports both static QR (no amount) and dynamic QR (includes `am`).
    Rejects non-UPI payloads (HTTP URLs, plain text, vCards, etc.) safely.
    """
    raw = (raw_qr or "").strip()
    if not raw:
        return {"is_valid_upi": False, "qr_type": "INVALID", "warning": "QR code is empty."}

    if not raw.lower().startswith("upi://pay"):
        return {
            "is_valid_upi": False,
            "qr_type": "INVALID",
            "warning": "This is not a valid UPI payment QR code.",
        }

    try:
        parsed = urlparse(raw)
        if parsed.scheme.lower() != "upi" or parsed.netloc.lower() != "pay":
            return {
                "is_valid_upi": False,
                "qr_type": "INVALID",
                "warning": "Unsupported UPI URI format.",
            }
        params = parse_qs(parsed.query, keep_blank_values=False)
    except Exception:
        return {
            "is_valid_upi": False,
            "qr_type": "INVALID",
            "warning": "Could not parse UPI QR code data.",
        }

    def _first(key: str) -> str | None:
        vals = params.get(key) or params.get(key.upper())
        if not vals:
            return None
        val = unquote_plus(str(vals[0])).strip()
        return val or None

    pa = _first("pa")
    if not is_valid_vpa(pa):
        return {
            "is_valid_upi": False,
            "qr_type": "INVALID",
            "warning": "QR code does not contain a valid payee UPI ID (VPA).",
        }

    pn = _first("pn")
    mc = _first("mc")
    tr = _first("tr")
    tn = _first("tn")
    cu = (_first("cu") or "INR").upper()[:8]

    raw_am = _first("am")
    amount: float | None = None
    warning: str | None = None
    if raw_am:
        try:
            d = Decimal(raw_am.replace(",", ""))
            if d > 0 and d <= Decimal("10000000"):
                amount = round(float(d), 2)
            else:
                warning = "QR amount is invalid. Please enter the amount manually."
        except (InvalidOperation, ValueError):
            warning = "QR amount could not be parsed. Please enter the amount manually."

    if cu != "INR":
        warning = (warning + " " if warning else "") + f"Non-INR currency ({cu}) detected; verify amount carefully."

    personal_flag = is_likely_personal_vpa(pa, mc)
    if personal_flag and not warning:
        warning = (
            "This looks like a personal UPI ID (no merchant code). Google Pay may restrict "
            "pre-filled intents or omit callbacks—you can import the payment screenshot afterward."
        )

    qr_type = "DYNAMIC" if amount is not None else "STATIC"
    return {
        "is_valid_upi": True,
        "qr_type": qr_type,
        "merchant_name": (pn or pa.split("@", 1)[0])[:160],
        "merchant_upi_id": pa.lower(),
        "merchant_code": mc[:16] if mc else None,
        "amount": amount,
        "currency": cu,
        "transaction_note": tn[:120] if tn else None,
        "reference_id": tr[:128] if tr else None,
        "is_likely_personal_vpa": personal_flag,
        "warning": warning,
    }


def _extract_raw_param(query_str: str, key: str) -> str | None:
    target = key.lower()
    for item in query_str.split("&"):
        if "=" not in item:
            continue
        k, v = item.split("=", 1)
        if k.strip().lower() == target and v:
            return unquote_plus(v).strip()
    return None


def _clean_upi_note(note: str | None) -> str | None:
    if not note:
        return None
    cleaned = re.sub(r"[^A-Za-z0-9 .,_\-/]", "", note).strip()
    return cleaned[:40] if cleaned else None


def build_upi_no_amount_uri(
    *,
    merchant_upi_id: str,
    merchant_name: str,
    currency: str = "INR",
) -> str:
    """Minimal NPCI UPI URI with NO amount, NO `tr=`, NO `mc=`, and NO `sign=`.

    Some personal VPAs trigger Google Pay's 'UPI limit exceeded' block when an
    external app pre-fills `am=` or merchant metadata. Letting the user enter the
    amount inside Google Pay avoids that block.
    """
    parts = [
        f"pa={quote(merchant_upi_id.strip(), safe='@._-')}",
        f"pn={quote((merchant_name or 'Merchant').strip()[:60], safe='')}",
        f"cu={quote((currency or 'INR').upper()[:8], safe='')}",
    ]
    return "upi://pay?" + "&".join(parts)


def build_upi_intent_uri(
    *,
    merchant_upi_id: str,
    merchant_name: str,
    amount: Decimal,
    transaction_reference: str,  # kept for signature compatibility; NEVER injected unsigned!
    currency: str = "INR",
    merchant_code: str | None = None,
    transaction_note: str | None = None,
    raw_qr: str | None = None,
) -> str:
    """Build a safe NPCI `upi://pay` intent URI without triggering signature / limit errors.

    Rules:
    1. Dynamic signed QR with MATCHING amount: return `raw_qr` 100% verbatim so its
       NPCI cryptographic signature (`sign=`) stays intact.
    2. Static QR (no `am=` in QR) or modified amount: STRIP signature/session params
       (`sign`, `orgid`, `mode`, `purpose`, `url`, `mid`, `msid`, `mtid`, `tr`) because
       appending/changing `am=` invalidates `sign=` and causes Google Pay to reject the
       intent with the misleading 'UPI limit exceeded' error!
    3. Emit only a clean NPCI minimal URI (`pa`, `pn`, optional valid 4-digit `mc`,
       optional user-typed `tn`, `am`, `cu=INR`).
    """
    _ = transaction_reference  # tracked internally in DB only
    target_amt = amount.quantize(Decimal("0.01"))
    raw = (raw_qr or "").strip()

    if raw.lower().startswith("upi://pay?"):
        try:
            query_str = raw.split("?", 1)[1]
            orig_pa = _extract_raw_param(query_str, "pa")
            orig_am_raw = _extract_raw_param(query_str, "am")
            if orig_pa and orig_am_raw:
                try:
                    orig_am = Decimal(orig_am_raw.replace(",", "")).quantize(Decimal("0.01"))
                except (InvalidOperation, ValueError):
                    orig_am = None
                # Preserve exact signed/dynamic QR verbatim ONLY when amount is unchanged
                if orig_am is not None and orig_am == target_amt:
                    return raw
        except Exception:
            pass

    # Clean minimal URI (NO broken `sign=`, NO `mode=02`, NO synthetic unsigned `tr=ART...`!)
    parts = [
        f"pa={quote(merchant_upi_id.strip(), safe='@._-')}",
        f"pn={quote((merchant_name or 'Merchant').strip()[:60], safe='')}",
    ]
    mc_clean = (merchant_code or "").strip()
    if mc_clean and mc_clean != "0000" and re.fullmatch(r"\d{4}", mc_clean):
        parts.append(f"mc={mc_clean}")
    tn_clean = _clean_upi_note(transaction_note)
    if tn_clean:
        parts.append(f"tn={quote(tn_clean, safe='')}")
    parts.append(f"am={target_amt}")
    parts.append(f"cu={quote((currency or 'INR').upper()[:8], safe='')}")
    return "upi://pay?" + "&".join(parts)


def parse_upi_callback_string(raw_response: str | None) -> dict[str, str]:
    """Parse Android UPI intent response string (e.g. `txnId=...&responseCode=00&Status=SUCCESS&txnRef=...`)."""
    result: dict[str, str] = {}
    if not raw_response:
        return result
    for pair in raw_response.strip().split("&"):
        if "=" not in pair:
            continue
        k, v = pair.split("=", 1)
        key = k.strip().lower()
        val = unquote_plus(v).strip()
        if key and val:
            result[key] = val
    return result


def normalize_payment_status(raw_status: str | None, response_code: str | None = None) -> str:
    """Map heterogeneous PSP status strings into canonical Arthly PaymentStatus."""
    s = (raw_status or "").strip().lower()
    rc = (response_code or "").strip().upper()
    if s in ("success", "succeeded", "completed", "ok", "paid"):
        return "SUCCESS"
    if s in ("failure", "failed", "declined", "error", "unsuccessful"):
        return "FAILED"
    if s in ("cancelled", "canceled", "user_cancelled", "aborted"):
        return "CANCELLED"
    if s in ("submitted", "pending", "processing", "in_progress"):
        return "PENDING"
    if rc == "00":
        return "SUCCESS"
    if rc in ("ZM", "Z9", "U16", "U30", "BT", "BR"):
        return "FAILED"
    return "UNKNOWN"
