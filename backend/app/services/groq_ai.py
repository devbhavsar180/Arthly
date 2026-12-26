"""Optional Groq AI natural-language layer strictly grounded in SQL-verified Arthly data.

Rules:
- Never invents, estimates, or alters financial numbers.
- Keeps add_transaction previews 100% deterministic (never calls Groq).
- Never sends PII (emails, phone numbers, passwords, OTPs, tokens).
- Automatically falls back to the exact SQL-backed deterministic reply if GROQ_API_KEY
  is unset, rate-limited, offline, or times out.
"""
from __future__ import annotations

import json
import logging
from typing import Any

import httpx

from app.core.config import get_settings

logger = logging.getLogger(__name__)

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
FALLBACK_MODELS = ("openai/gpt-oss-20b", "openai/gpt-oss-120b")

_LANG_NAME = {
    "en": "English",
    "gu": "Gujarati (ગુજરાતી)",
    "hi": "Hindi (हिंदी)",
}


def _sanitize_verified_context(metadata: dict[str, Any] | None) -> str:
    """Build a compact, PII-free JSON snapshot of SQL-verified figures for Groq grounding."""
    if not metadata:
        return "{}"
    keep_keys = (
        "intent",
        "period",
        "start_date",
        "end_date",
        "totals",
        "categories",
        "category_detail",
        "merchant",
        "daily",
        "transaction_count",
        "financial_snapshot",
    )
    compact: dict[str, Any] = {}
    for k in keep_keys:
        val = metadata.get(k)
        if val is not None:
            compact[k] = val

    # Include concise comparison summary without huge daily arrays
    comp = metadata.get("comparison")
    if isinstance(comp, dict):
        compact["comparison"] = {
            "month_1": comp.get("month_1"),
            "month_2": comp.get("month_2"),
            "is_month_to_date": comp.get("is_month_to_date"),
            "expense_diff": comp.get("expense_diff"),
            "expense_pct_change": comp.get("expense_pct_change"),
            "direction": comp.get("direction"),
            "highest_category": comp.get("highest_category"),
            "lowest_category": comp.get("lowest_category"),
            "top_categories": (comp.get("category_comparison") or [])[:6],
        }

    try:
        return json.dumps(compact, ensure_ascii=False, default=str)[:3200]
    except Exception:
        return "{}"


def enhance_reply_with_groq(
    *,
    question: str,
    base_reply: str,
    intent: str,
    language: str,
    metadata: dict[str, Any] | None,
    currency_symbol: str = "₹",
    recent_history: list[dict[str, str]] | None = None,
) -> tuple[str | None, str | None]:
    """Generate a natural, SQL-grounded reply via Groq API.

    Returns (reply_text, model_used) or (None, None) to trigger clean local fallback.
    """
    settings = get_settings()
    api_key = (settings.GROQ_API_KEY or "").strip()
    if not api_key or settings.APP_ENV == "test":
        return None, None

    # Keep transaction confirmation drafts & pure non-finance rejections instant and deterministic
    if intent in ("add_transaction", "unsupported"):
        return None, None

    lang_label = _LANG_NAME.get(language, "English")
    verified_json = _sanitize_verified_context(metadata)

    system_prompt = (
        "You are Arthly AI, a sharp, warm, trustworthy personal finance assistant inside the Arthly app.\n"
        f"CRITICAL RULES:\n"
        f"1. Respond ONLY in {lang_label}.\n"
        f"2. Use ONLY standard Western digits (0-9) for numbers and currency (example: {currency_symbol}17,500.00).\n"
        "3. NEVER invent, guess, round weirdly, or alter ANY monetary figure, count, date, merchant, or category. "
        "Every number you cite MUST come verbatim from VERIFIED_DATA or BASE_SQL_ANSWER.\n"
        "4. Keep replies concise, clear, easy to read, and friendly for voice playback (avoid messy markdown tables).\n"
        "5. If the intent is 'compare_months', keep the summary super brief (2-3 lines max) because an interactive chart card renders right below your message.\n"
        "6. If the intent is 'financial_advice', give practical, personalized saving/budgeting tips grounded directly in the user's VERIFIED_DATA.\n"
        "7. If VERIFIED_DATA shows zero transactions or no records for the period, clearly say so without fabricating anything."
    )

    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for msg in (recent_history or [])[-4:]:
        role = msg.get("role")
        content = (msg.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content[:500]})

    user_prompt = (
        f"USER_QUESTION: {question.strip()[:1000]}\n\n"
        f"BASE_SQL_ANSWER (exact verified baseline):\n{base_reply}\n\n"
        f"VERIFIED_DATA (JSON from SQL database):\n{verified_json}\n\n"
        f"Write a helpful, accurate, natural reply in {lang_label}."
    )
    messages.append({"role": "user", "content": user_prompt})

    primary = (settings.GROQ_MODEL or "qwen/qwen3.8-27b").strip()
    candidate_models = [primary] + [m for m in FALLBACK_MODELS if m != primary]
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    for model in candidate_models:
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(
                    GROQ_API_URL,
                    headers=headers,
                    json={
                        "model": model,
                        "messages": messages,
                        "temperature": 0.2,
                        "max_tokens": 512,
                    },
                )
            if resp.status_code != 200:
                logger.warning("Groq API (%s) returned HTTP %s", model, resp.status_code)
                if resp.status_code in (401, 403):
                    # Invalid key — do not retry other models
                    return None, None
                continue
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                continue
            content = ((choices[0].get("message") or {}).get("content") or "").strip()
            if content:
                return content, model
        except Exception as exc:
            logger.warning("Groq API (%s) error: %s", model, type(exc).__name__)
            continue

    return None, None
