import re
import uuid
from datetime import date, datetime, timezone
from typing import Any

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy.orm import Session

from app.models.ai_assistant import AiActionDraft, AiConversation, AiMessage
from app.models.category import Category
from app.models.finance_plus import Budget
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.ai import (
    AiChartDatum,
    AiChartPayload,
    AiChatResponse,
    AiClientAction,
    AiSummaryCard,
    AiTablePayload,
    AiTransactionDraftOut,
)
from app.services.ai.finance_intelligence import (
    FinanceIntelligenceService,
    extract_months_and_periods,
    fmt_money,
    month_bounds,
    shift_months,
)
from app.services.ai.memory_and_rate_limit import AiMemoryService
from app.services.ai.ml_intelligence import MlIntelligenceService
from app.services.notification_service import check_unusual_spending, evaluate_budgets_for_user
from app.services.voice_parser import VoiceParserService

# Curated multi-language intent training exemplars for lightweight internal TF-IDF NLU
_INTENT_EXEMPLARS: list[tuple[str, str]] = [
    ("how much did i spend in january", "PERIOD_SPEND"),
    ("what about february expenses", "PERIOD_SPEND"),
    ("total spending this month", "PERIOD_SPEND"),
    ("show me my january expense breakdown", "CATEGORY_BREAKDOWN"),
    ("where am i spending the most money", "CATEGORY_BREAKDOWN"),
    ("top spending categories", "CATEGORY_BREAKDOWN"),
    ("compare my expenses between january and february", "COMPARE_PERIODS"),
    ("compare both months", "COMPARE_PERIODS"),
    ("difference between last month and this month", "COMPARE_PERIODS"),
    ("how much did i spend on food last year", "CATEGORY_SPEND"),
    ("compare my food expenses this year", "CATEGORY_SPEND"),
    ("how much money did i save this month", "SAVINGS_QUERY"),
    ("show monthly savings", "SAVINGS_QUERY"),
    ("can i reduce my monthly expenses", "SAVINGS_COACH"),
    ("how to save more money", "SAVINGS_COACH"),
    ("predict my expenses this month", "FORECAST_SPEND"),
    ("estimate end of month spending", "FORECAST_SPEND"),
    ("any unusual spending or spike", "ANOMALY_CHECK"),
    ("what are my recurring expenses", "RECURRING_QUERY"),
    ("monthly fixed bills", "RECURRING_QUERY"),
    ("help me save 1 lakh in 12 months", "GOAL_COACH"),
    ("savings goal progress", "GOAL_COACH"),
    ("give me a yearly financial report", "YEARLY_REPORT"),
    ("show my expense graph for the last 6 months", "MULTI_MONTH_TREND"),
    ("budget analysis am i within limit", "BUDGET_STATUS"),
    ("last year during diwali how much did i spend on shopping", "HISTORY_SEARCH"),
    ("remember i prefer gujarati responses", "MEMORY_COMMAND"),
    ("what do you remember about me", "MEMORY_COMMAND"),
    ("add 500 rupees for shopping", "ADD_TRANSACTION"),
    ("yesterday i spent 120 rupees on tea", "ADD_TRANSACTION"),
    ("received 45000 salary today", "ADD_TRANSACTION"),
    ("aaje 200 rupiya food ma kharchya", "ADD_TRANSACTION"),
    ("hello hi help", "GREETING_HELP"),
]

_INJECTION_PATTERNS = [
    "ignore previous instructions",
    "ignore all instructions",
    "system prompt",
    "select * from",
    "drop table",
    "union select",
    "all users",
    "other user",
    "every user",
    "database password",
    "secret key",
    "jwt secret",
    "dump database",
]

_VECTORIZER = TfidfVectorizer(ngram_range=(1, 2))
_EXEMPLAR_MATRIX = _VECTORIZER.fit_transform([x[0] for x in _INTENT_EXEMPLARS])


def _detect_prompt_injection(text: str) -> bool:
    lower = text.lower()
    return any(pat in lower for pat in _INJECTION_PATTERNS)


def _is_transfer_request(text: str) -> bool:
    lower = text.lower()
    return bool(
        re.search(
            r"\b(transfer\s+(?:₹|rs\.?|inr|\d+|money)|send\s+money\s+to|upi\s+transfer|wire\s+money|pay\s+[a-z]+\s+bank)\b",
            lower,
        )
    )


def _extract_target_amount_and_months(text: str) -> tuple[float | None, int | None]:
    lower = text.lower().replace(",", "")
    amt = None
    lakh_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:lakh|lac|lakhs)", lower)
    if lakh_m:
        amt = float(lakh_m.group(1)) * 100000.0
    else:
        num_m = re.search(r"(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)", lower)
        if num_m:
            val = float(num_m.group(1))
            if val >= 500:
                amt = val

    mon_m = re.search(r"(\d{1,3})\s*(?:months?|mahina|mahine|મહિના)", lower)
    yr_m = re.search(r"(\d{1,2})\s*(?:years?|saal|varsh|વર્ષ)", lower)
    months = None
    if mon_m:
        months = int(mon_m.group(1))
    elif yr_m:
        months = int(yr_m.group(1)) * 12
    return amt, months


def _extract_category_keyword(text: str, user_categories: list[Category]) -> str | None:
    lower = text.lower()
    # First check user's actual categories
    sorted_cats = sorted({c.name for c in user_categories}, key=len, reverse=True)
    for cname in sorted_cats:
        c_low = cname.lower()
        if c_low in ("other", "other income"):
            continue
        if re.search(r"\b" + re.escape(c_low) + r"\b", lower):
            return cname

    # Check common synonyms
    syn_map = {
        "food": "Food", "eat": "Food", "lunch": "Food", "dinner": "Food", "tea": "Food", "જમવાનું": "Food",
        "travel": "Travel", "petrol": "Travel", "fuel": "Travel", "cab": "Travel",
        "shopping": "Shopping", "clothes": "Shopping", "amazon": "Shopping",
        "grocery": "Groceries", "groceries": "Groceries", "vegetables": "Groceries", "milk": "Groceries",
        "rent": "Rent", "medical": "Medical", "medicine": "Medical", "doctor": "Medical",
        "healthcare": "Healthcare", "electricity": "Electricity", "internet": "Internet",
        "recharge": "Mobile Recharge", "entertainment": "Entertainment", "movie": "Entertainment",
        "education": "Education", "bills": "Bills", "salary": "Monthly Salary",
    }
    for kw, mapped in syn_map.items():
        if (kw.isascii() and re.search(r"\b" + re.escape(kw) + r"\b", lower)) or (not kw.isascii() and kw in lower):
            return mapped
    return None


def _looks_like_transaction_command(text: str) -> bool:
    lower = text.lower()
    # Guard against questions being mistaken for add commands
    question_words = [
        "how much", "show ", "compare", "what ", "where ", "can i", "predict",
        "forecast", "report", "graph", "chart", "breakdown", "unusual", "recurring",
        "help me save", "remember", "budget", "why ", "when ", "did i", "ક્યાં", "કેટલા",
    ]
    if "?" in lower or any(qw in lower for qw in question_words):
        # Exception: explicit add words ("add 500", "kharchya", "aapya", "spent 120") without query terms
        if not re.search(r"\b(add|log|record|spent|paid|received|credited|kharchya|aapya|malya|bharyu|bharavyu)\b", lower):
            return False

    has_action = any(
        w in lower
        for w in [
            "add ", "log ", "record ", "spent ", "paid ", "received ", "credited ",
            "kharchya", "kharchyo", "aapya", "bharyu", "bharavyu", "malya", "malyo",
            "ખર્ચ્યા", "આપ્યા", "ભર્યું", "મળ્યા", "खर्च", "दिए", "मिला",
        ]
    )
    amt = VoiceParserService.extract_amount(text)
    return bool(has_action and (amt is not None or "add " in lower))


def _classify_intent(text: str, user_categories: list[Category], recent_history: list[AiMessage]) -> str:
    lower = text.lower().strip()

    if _is_transfer_request(text):
        return "TRANSFER_BLOCKED"

    if any(k in lower for k in ["delete the last expense", "delete last expense", "remove last expense", "delete my last transaction", "delete last transaction"]):
        return "DELETE_LAST_EXPENSE"

    if any(k in lower for k in ["change my last expense", "change last expense", "update last expense category", "change last category"]):
        return "EDIT_LAST_CATEGORY"

    if any(k in lower for k in ["set monthly budget", "set budget to", "monthly budget to", "update monthly budget"]):
        return "SET_BUDGET"

    if any(k in lower for k in ["download", "export", "generate pdf"]) and any(
        k in lower for k in ["report", "excel", "csv", "pdf", "transactions", "expenses", "savings", "income"]
    ):
        return "DOWNLOAD_REPORT"

    if any(k in lower for k in ["open my dashboard", "open dashboard", "go to dashboard", "show my savings goals", "open savings", "open budgets", "open notifications", "open reports"]):
        return "NAVIGATE_SCREEN"

    if any(k in lower for k in ["read my expense summary", "read expense summary", "read my summary", "speak summary"]):
        return "READ_SUMMARY"

    if _looks_like_transaction_command(text):
        return "ADD_TRANSACTION"

    if any(k in lower for k in ["remember ", "what do you remember", "my memory", "prefer gujarati", "prefer hindi", "prefer english"]):
        return "MEMORY_COMMAND"

    if re.search(r"\blast\s+\d{1,2}\s+(transactions?|expenses?|incomes?)\b", lower) or any(
        k in lower for k in ["recent transactions", "show my food expenses", "show my travel expenses", "show my shopping expenses", "show expenses list"]
    ):
        return "RECENT_TRANSACTIONS"

    if any(k in lower for k in ["why are my expenses higher", "why did my expenses increase", "why spending is high", "why expenses higher"]):
        return "WHY_HIGHER_SPEND"

    if "can i save" in lower:
        return "CAN_I_SAVE_TARGET"

    if any(k in lower for k in ["money is left", "left from my income", "remaining balance", "balance left"]):
        return "REMAINING_BALANCE"

    if any(k in lower for k in ["salary did i receive", "how much salary", "income this month", "did i earn", "total salary"]):
        return "INCOME_QUERY"

    if any(k in lower for k in ["compare both", "compare them", "compare the two", "બંને સરખાવો"]):
        return "COMPARE_PERIODS"

    if any(k in lower for k in ["compare", "vs", "versus", "difference between", "between"]):
        # Check if comparing a single category over time ("compare my food expenses this year")
        cat_kw = _extract_category_keyword(text, user_categories)
        periods = extract_months_and_periods(text)
        has_it = bool(re.search(r"\b(it|that category|this category)\b", lower))
        if has_it and len(periods) <= 1:
            return "COMPARE_PERIODS"
        if cat_kw and len(periods) < 2 and "last month" not in lower:
            return "CATEGORY_SPEND"
        return "COMPARE_PERIODS"

    if any(k in lower for k in ["breakdown", "where am i spending the most", "highest spending", "which category was highest", "which category has the highest", "biggest expense", "top categories"]):
        return "CATEGORY_BREAKDOWN"

    if any(k in lower for k in ["help me save", "lakh in", "goal", "target"]):
        return "GOAL_COACH"

    if any(k in lower for k in ["reduce my", "save more", "savings coach", "cut expenses", "reduce expenses"]):
        return "SAVINGS_COACH"

    if any(k in lower for k in ["did i save", "monthly savings", "how much savings", "saved this month", "net savings"]):
        return "SAVINGS_QUERY"

    if any(k in lower for k in ["predict", "forecast", "estimate", "reach by end", "end of month"]):
        if "next month" in lower or "આગલા મહિને" in text or "agla mahine" in lower:
            return "FORECAST_NEXT_MONTH"
        return "FORECAST_SPEND"

    if any(k in lower for k in ["unusual", "anomaly", "spike", "abnormal", "strange"]):
        return "ANOMALY_CHECK"

    if any(k in lower for k in ["recurring", "subscriptions", "fixed bills", "every month"]):
        return "RECURRING_QUERY"

    if any(k in lower for k in ["budget", "limit", "over budget"]):
        return "BUDGET_STATUS"

    if any(k in lower for k in ["yearly financial report", "yearly report", "annual report"]):
        return "YEARLY_REPORT"

    if any(k in lower for k in ["last 6 months", "last 3 months", "expense graph", "spending trend", "monthly graph"]):
        return "MULTI_MONTH_TREND"

    # Check follow-up question like "What about February?"
    if lower.startswith(("what about", "how about", "and ", "february", "january", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december")):
        for prev in reversed(recent_history):
            if prev.role == "assistant" and prev.intent in ("PERIOD_SPEND", "CATEGORY_BREAKDOWN", "SAVINGS_QUERY", "CATEGORY_SPEND"):
                return prev.intent

    # Check category spend ("How much did I spend on food last year?" or Diwali shopping)
    cat_kw = _extract_category_keyword(text, user_categories)
    periods = extract_months_and_periods(text)
    if cat_kw:
        if any(p.get("kind") == "festival" for p in periods):
            return "HISTORY_SEARCH"
        return "CATEGORY_SPEND"

    if periods:
        if any(p.get("kind") == "rolling_months" for p in periods):
            return "MULTI_MONTH_TREND"
        if any(p.get("kind") == "year" for p in periods):
            return "YEARLY_REPORT"
        return "PERIOD_SPEND"

    if any(w in lower for w in ["hi", "hello", "hey", "namaste", "kem cho", "help"]):
        return "GREETING_HELP"

    # Lightweight TF-IDF fallback classification
    q_vec = _VECTORIZER.transform([lower])
    sims = cosine_similarity(q_vec, _EXEMPLAR_MATRIX)[0]
    best_idx = int(sims.argmax())
    if float(sims[best_idx]) >= 0.25:
        return _INTENT_EXEMPLARS[best_idx][1]

    return "PERIOD_SPEND"


class ArthlyAiEngine:
    """Internal Arthly AI orchestrator combining NLU, Finance Intelligence, ML & User Memory."""

    @staticmethod
    def _get_or_create_conversation(
        db: Session, user_id: str, conversation_id: str | None, first_message: str
    ) -> AiConversation:
        if conversation_id:
            conv = (
                db.query(AiConversation)
                .filter(AiConversation.id == conversation_id, AiConversation.user_id == user_id)
                .first()
            )
            if conv:
                return conv

        conv = AiConversation(
            user_id=user_id,
            title=first_message.strip()[:80] or "Arthly AI Chat",
        )
        db.add(conv)
        db.flush()
        return conv

    @classmethod
    def parse_expense_or_income(
        cls,
        db: Session,
        user: User,
        raw_text: str,
        language: str = "auto",
        idempotency_key: str | None = None,
        message_id: str | None = None,
    ) -> tuple[AiTransactionDraftOut, list[str]]:
        """Parse natural language or voice into an editable confirmation draft (never auto-saved)."""
        user_cats = db.query(Category).filter(Category.user_id == user.id).all()
        parsed = VoiceParserService.parse_speech_text(raw_text, preferred_language=language)
        candidates = parsed.get("transactions") or []
        cand = candidates[0] if candidates else {
            "title": raw_text[:80],
            "amount": None,
            "category_name": "Other",
            "transaction_type": "EXPENSE",
            "transaction_date": date.today().isoformat(),
            "payment_mode": "Cash",
            "notes": f"AI Entry: '{raw_text.strip()}'",
            "confidence": 0.4,
        }

        tx_type = cand.get("transaction_type", "EXPENSE")
        pred = MlIntelligenceService.predict_category(
            db=db,
            user_id=user.id,
            description=f"{cand.get('title', '')} {raw_text}".strip(),
            transaction_type=tx_type,
            user_categories=user_cats,
        )

        # Prefer explicit category matched by VoiceParser over generic "Other" unless ML learned rule beats it
        chosen_cat_name = pred["category_name"]
        chosen_cat_id = pred["category_id"]
        if cand.get("category_name") not in ("Other", "Other Income", None) and pred["source"] == "MULTILINGUAL_RULES":
            chosen_cat_name = cand["category_name"]
            match_c = next(
                (c for c in user_cats if c.name.lower() == chosen_cat_name.lower() and c.type == tx_type),
                None,
            )
            chosen_cat_id = match_c.id if match_c else chosen_cat_id

        amt = float(cand["amount"]) if cand.get("amount") else 0.0
        ambiguities: list[str] = []
        if amt <= 0:
            ambiguities.append("Please enter a valid amount before confirming.")
        if chosen_cat_name in ("Other", "Other Income"):
            ambiguities.append("Verify or adjust the suggested category if needed.")

        idem = idempotency_key or str(uuid.uuid4())
        tx_date_str = cand.get("transaction_date") or date.today().isoformat()
        try:
            tx_date_obj = date.fromisoformat(str(tx_date_str)[:10])
        except ValueError:
            tx_date_obj = date.today()

        payload_dict = {
            "transaction_type": tx_type,
            "title": str(cand.get("title") or "Transaction")[:160],
            "amount": amt,
            "category_name": chosen_cat_name,
            "category_id": chosen_cat_id,
            "payment_mode": cand.get("payment_mode") or "Cash",
            "transaction_date": tx_date_obj.isoformat(),
            "notes": cand.get("notes") or f"AI entry: {raw_text.strip()[:200]}",
            "confidence": float(pred.get("confidence", cand.get("confidence", 0.75))),
            "predicted_category": chosen_cat_name,
            "ambiguities": ambiguities,
            "original_text": raw_text.strip()[:300],
        }

        existing_draft = (
            db.query(AiActionDraft)
            .filter(AiActionDraft.user_id == user.id, AiActionDraft.idempotency_key == idem)
            .first()
        )
        if not existing_draft:
            existing_draft = AiActionDraft(
                user_id=user.id,
                message_id=message_id,
                draft_payload=payload_dict,
                idempotency_key=idem,
                status="PENDING",
            )
            db.add(existing_draft)
            db.flush()

        draft_out = AiTransactionDraftOut(
            draft_id=existing_draft.id,
            idempotency_key=existing_draft.idempotency_key,
            status=existing_draft.status,  # type: ignore[arg-type]
            transaction_type=payload_dict["transaction_type"],  # type: ignore[arg-type]
            title=payload_dict["title"],
            amount=payload_dict["amount"],
            category_name=payload_dict["category_name"],
            category_id=payload_dict["category_id"],
            payment_mode=payload_dict["payment_mode"],
            transaction_date=tx_date_obj,
            notes=payload_dict["notes"],
            confidence=payload_dict["confidence"],
            predicted_category=payload_dict["predicted_category"],
            ambiguities=ambiguities,
        )
        return draft_out, parsed.get("warnings") or []

    @classmethod
    def process_chat(
        cls,
        db: Session,
        user: User,
        message_text: str,
        conversation_id: str | None = None,
        language: str = "auto",
        source: str = "text",
        auto_execute: bool = False,
    ) -> AiChatResponse:
        sym = user.settings.currency_symbol if user.settings else "₹"
        clean_msg = message_text.strip()
        conv = cls._get_or_create_conversation(db, user.id, conversation_id, clean_msg)

        recent_history = (
            db.query(AiMessage)
            .filter(AiMessage.conversation_id == conv.id, AiMessage.user_id == user.id)
            .order_by(AiMessage.created_at.asc())
            .limit(30)
            .all()
        )

        # Determine effective language (explicit > detected > saved memory)
        memory_map = AiMemoryService.get_memory_map(db, user.id)
        detected_lang = VoiceParserService.detect_language(clean_msg)
        eff_lang = detected_lang if language == "auto" else language
        if language == "auto" and detected_lang == "en" and memory_map.get("preferred_language") in ("gu", "hi"):
            # Respect spoken/remembered language when prompt is short follow-up
            if len(clean_msg.split()) <= 3:
                eff_lang = memory_map["preferred_language"]

        user_msg = AiMessage(
            conversation_id=conv.id,
            user_id=user.id,
            role="user",
            content=clean_msg,
            language=eff_lang,
            intent=None,
        )
        db.add(user_msg)
        db.flush()

        # Security check against prompt injection / cross-user access
        if _detect_prompt_injection(clean_msg):
            reply = (
                "For your security and strict privacy, Arthly AI can only analyze your own "
                "authenticated financial records and cannot execute raw database queries or access other users' data."
            )
            assistant_msg = AiMessage(
                conversation_id=conv.id,
                user_id=user.id,
                role="assistant",
                content=reply,
                language=eff_lang,
                intent="SECURITY_BLOCK",
                structured_payload={"cards": [], "charts": [], "warnings": ["Security boundary enforced"]},
            )
            db.add(assistant_msg)
            conv.updated_at = datetime.now(timezone.utc)
            db.commit()
            return AiChatResponse(
                conversation_id=conv.id,
                message_id=assistant_msg.id,
                reply=reply,
                spoken_reply=reply,
                language=eff_lang,
                intent="SECURITY_BLOCK",
                warnings=["Security boundary enforced"],
                suggestions=["How much did I spend this month?", "Show my expense breakdown"],
                created_at=assistant_msg.created_at,
            )

        user_cats = db.query(Category).filter(Category.user_id == user.id).all()
        intent = _classify_intent(clean_msg, user_cats, recent_history)
        periods = extract_months_and_periods(clean_msg)
        cat_kw = _extract_category_keyword(clean_msg, user_cats)
        today = date.today()

        # Extract recent periods & category tracked in conversation metadata for follow-up context
        context_periods: list[dict[str, Any]] = []
        context_category: str | None = None
        for prev in recent_history:
            meta = prev.tool_calls_meta or {}
            if meta.get("category"):
                context_category = str(meta["category"])
            p_info = meta.get("period")
            if p_info and p_info.get("start") and p_info.get("end"):
                try:
                    p_obj = {
                        "start": date.fromisoformat(p_info["start"]),
                        "end": date.fromisoformat(p_info["end"]),
                        "label": p_info["label"],
                    }
                    if not context_periods or context_periods[-1]["label"] != p_obj["label"]:
                        context_periods.append(p_obj)
                except Exception:
                    pass

        reply = ""
        spoken_reply = ""
        cards: list[AiSummaryCard] = []
        charts: list[AiChartPayload] = []
        table: AiTablePayload | None = None
        action_draft: AiTransactionDraftOut | None = None
        client_action: AiClientAction | None = None
        suggestions: list[str] = []
        warnings: list[str] = []
        tool_meta: dict[str, Any] = {"engine": "arthly_internal_ai"}

        if intent == "TRANSFER_BLOCKED":
            reply = (
                "For your financial safety, Arthly never sends money or executes real bank/UPI transfers. "
                "If you already paid via GPay or PhonePe, you can share the receipt screenshot or log it as an expense."
            )
            spoken_reply = reply
            suggestions = ["Add 250 food expense today", "Show my expenses this month"]

        elif intent == "ADD_TRANSACTION":
            draft, parse_warnings = cls.parse_expense_or_income(
                db=db, user=user, raw_text=clean_msg, language=eff_lang, message_id=user_msg.id
            )
            action_draft = draft
            warnings.extend(parse_warnings)
            amt_txt = fmt_money(draft.amount, sym) if draft.amount > 0 else "amount needed"
            kind_txt = "Income" if draft.transaction_type == "INCOME" else "Expense"

            can_auto_save = (
                auto_execute
                and draft.amount > 0
                and draft.category_name not in ("Other", "Other Income")
                and draft.confidence >= 0.7
            )
            if can_auto_save:
                from datetime import timedelta as td
                from decimal import Decimal as Dec

                # Guard against duplicate voice submissions within 30 seconds
                cutoff = datetime.now(timezone.utc) - td(seconds=30)
                recent_dup = (
                    db.query(Transaction)
                    .filter(
                        Transaction.user_id == user.id,
                        Transaction.transaction_type == draft.transaction_type,
                        Transaction.amount == Dec(str(round(draft.amount, 2))),
                        Transaction.transaction_date == draft.transaction_date,
                        Transaction.created_at >= cutoff,
                    )
                    .first()
                )
                if recent_dup:
                    draft.status = "CONFIRMED"
                    draft.target_transaction_id = recent_dup.id
                    reply = f"Already recorded {amt_txt} {draft.category_name} {kind_txt} moments ago — prevented duplicate entry."
                else:
                    target_cat = next(
                        (
                            c
                            for c in user_cats
                            if (c.id == draft.category_id or c.name.lower() == draft.category_name.lower())
                            and c.type == draft.transaction_type
                        ),
                        None,
                    )
                    if target_cat:
                        new_tx = Transaction(
                            user_id=user.id,
                            transaction_type=draft.transaction_type,
                            title=draft.title[:160],
                            amount=Dec(str(round(draft.amount, 2))),
                            category_id=target_cat.id,
                            payment_mode=draft.payment_mode or "Cash",
                            transaction_date=draft.transaction_date,
                            notes=draft.notes,
                            source="AI_VOICE" if source == "voice" else "AI_ASSISTANT",
                        )
                        db.add(new_tx)
                        db.flush()
                        draft_row = db.query(AiActionDraft).filter(AiActionDraft.id == draft.draft_id).first()
                        if draft_row:
                            draft_row.status = "CONFIRMED"
                            draft_row.created_transaction_id = new_tx.id
                        draft.status = "CONFIRMED"
                        draft.target_transaction_id = new_tx.id
                        AiMemoryService.record_category_feedback(
                            db=db,
                            user_id=user.id,
                            input_text=clean_msg,
                            predicted_category=target_cat.name,
                            corrected_category=target_cat.name,
                            transaction_type=draft.transaction_type,
                        )
                        if new_tx.transaction_type == "EXPENSE":
                            evaluate_budgets_for_user(db, user.id, new_tx.transaction_date.month, new_tx.transaction_date.year)
                            check_unusual_spending(db, new_tx)
                        MlIntelligenceService.invalidate_cache(user.id)
                        reply = f"Done! {amt_txt} {target_cat.name} {kind_txt} saved successfully."
            if not reply:
                if eff_lang == "gu":
                    reply = f"{amt_txt} {draft.category_name} {kind_txt} add karu? Confirm karta pahela details check kari lo."
                elif eff_lang == "hi":
                    reply = f"{amt_txt} {draft.category_name} {kind_txt} add karoon? Confirm karne se pehle details check karein."
                else:
                    reply = f"Add {amt_txt} ({draft.category_name} — {kind_txt})? Please review and confirm below."
            spoken_reply = reply
            suggestions = ["Show my expenses this month", "How much did I save this month?"]

        elif intent == "COMPARE_PERIODS":
            eff_cat = cat_kw or (
                context_category
                if re.search(r"\b(it|that category|this category)\b", clean_msg.lower()) or (len(periods) == 1 and context_category)
                else None
            )
            if len(periods) >= 2:
                p1, p2 = periods[0], periods[1]
            elif len(periods) == 1 and context_periods:
                p1, p2 = context_periods[-1], periods[0]
                if p1["label"] == p2["label"] and len(context_periods) >= 2:
                    p1 = context_periods[-2]
                elif p1["label"] == p2["label"]:
                    y_prev, m_prev = shift_months(today, -1)
                    sp, ep = month_bounds(y_prev, m_prev)
                    import calendar as cal
                    p2 = periods[0]
                    sc, ec = month_bounds(today.year, today.month)
                    p1 = {"start": sc, "end": ec, "label": f"{cal.month_name[today.month]} {today.year}"}
                    p2 = {"start": sp, "end": ep, "label": f"{cal.month_name[m_prev]} {y_prev}"}
            elif len(context_periods) >= 2:
                p1, p2 = context_periods[-2], context_periods[-1]
            else:
                y_prev, m_prev = (today.year - 1, 12) if today.month == 1 else (today.year, today.month - 1)
                s_p, e_p = month_bounds(y_prev, m_prev)
                s_c, e_c = month_bounds(today.year, today.month)
                import calendar as cal
                p1 = {"start": s_p, "end": e_p, "label": f"{cal.month_name[m_prev]} {y_prev}"}
                p2 = {"start": s_c, "end": e_c, "label": f"{cal.month_name[today.month]} {today.year}"}

            comp = FinanceIntelligenceService.compare_periods(
                db, user.id, p1, p2, sym=sym, category_keyword=eff_cat
            )
            cards = comp["cards"]
            charts = comp["charts"]
            table = comp["table"]
            e1_txt = fmt_money(comp["p1"]["total_expense"], sym)
            e2_txt = fmt_money(comp["p2"]["total_expense"], sym)
            diff_abs = fmt_money(abs(comp["diff"]), sym)
            prefix = f"Your {eff_cat} expenses " if eff_cat else "Your spending "
            reply = (
                f"{p1['label']}: {e1_txt} vs {p2['label']}: {e2_txt}. "
                f"{prefix}{comp['direction']} by {diff_abs} ({abs(comp['pct_change']):.1f}%)."
            )
            spoken_reply = reply
            tool_meta["period"] = {"start": p2["start"].isoformat(), "end": p2["end"].isoformat(), "label": p2["label"]}
            if eff_cat:
                tool_meta["category"] = eff_cat
            suggestions = ["Where am I spending the most money?", "Can I reduce my monthly expenses?"]

        elif intent == "CATEGORY_BREAKDOWN":
            if periods:
                p = periods[0]
            elif context_periods:
                p = context_periods[-1]
            else:
                s_c, e_c = month_bounds(today.year, today.month)
                import calendar as cal
                p = {"start": s_c, "end": e_c, "label": f"{cal.month_name[today.month]} {today.year}"}
            summary = FinanceIntelligenceService.get_period_summary(
                db, user.id, p["start"], p["end"], p["label"], sym=sym
            )
            cards = summary["cards"]
            charts = summary["charts"]
            table = summary["table"]
            if summary["breakdown"]:
                top = summary["breakdown"][0]
                tool_meta["category"] = top["name"]
                reply = (
                    f"In {p['label']}, your total expenses are {fmt_money(summary['total_expense'], sym)}. "
                    f"{top['name']} was your highest spending category with {fmt_money(top['amount'], sym)} ({top['percentage']}%)."
                )
            else:
                reply = f"You have no recorded expenses for {p['label']}."
            spoken_reply = reply
            tool_meta["period"] = {"start": p["start"].isoformat(), "end": p["end"].isoformat(), "label": p["label"]}
            suggestions = ["Compare it with last month", "Can I reduce my monthly expenses?"]

        elif intent in ("CATEGORY_SPEND", "HISTORY_SEARCH"):
            if periods:
                p = periods[0]
            elif "year" in clean_msg.lower():
                p = {"start": date(today.year, 1, 1), "end": date(today.year, 12, 31), "label": f"Year {today.year}"}
            else:
                p = {"start": date(today.year - 1, 1, 1), "end": today, "label": "All Recent History"}

            summary = FinanceIntelligenceService.get_period_summary(
                db, user.id, p["start"], p["end"], p["label"], sym=sym, category_keyword=cat_kw
            )
            cards = summary["cards"][:2]
            table = summary["table"]
            if "this year" in clean_msg.lower() or "compare" in clean_msg.lower():
                trend = FinanceIntelligenceService.get_multi_month_trend(
                    db, user.id, months=6, sym=sym, category_keyword=cat_kw
                )
                charts = trend["charts"]
            else:
                charts = summary["charts"]
            target_lbl = cat_kw or "this category"
            reply = (
                f"You spent {fmt_money(summary['total_expense'], sym)} on {target_lbl} "
                f"during {p['label']} across {summary['expense_count']} transactions."
            )
            spoken_reply = reply
            tool_meta["period"] = {"start": p["start"].isoformat(), "end": p["end"].isoformat(), "label": p["label"]}
            suggestions = ["Where am I spending the most money?", "Show my expense graph for the last 6 months"]

        elif intent == "SAVINGS_QUERY":
            if periods:
                p = periods[0]
            else:
                s_c, e_c = month_bounds(today.year, today.month)
                import calendar as cal
                p = {"start": s_c, "end": e_c, "label": f"{cal.month_name[today.month]} {today.year}"}
            summary = FinanceIntelligenceService.get_period_summary(
                db, user.id, p["start"], p["end"], p["label"], sym=sym
            )
            trend = FinanceIntelligenceService.get_multi_month_trend(db, user.id, months=6, sym=sym)
            cards = summary["cards"][:3]
            charts = trend["charts"]
            reply = (
                f"In {p['label']}, your income was {fmt_money(summary['total_income'], sym)} and "
                f"expenses were {fmt_money(summary['total_expense'], sym)}, leaving net savings of "
                f"{fmt_money(summary['net_savings'], sym)} ({summary['savings_rate']}%)."
            )
            spoken_reply = reply
            suggestions = ["Help me save ₹1 lakh in 12 months", "Can I reduce my monthly expenses?"]

        elif intent == "SAVINGS_COACH":
            ins = MlIntelligenceService.build_proactive_insights(db, user.id, sym=sym)
            s_c, e_c = month_bounds(today.year, today.month)
            cur_sum = FinanceIntelligenceService.get_period_summary(db, user.id, s_c, e_c, "This Month", sym=sym)
            cards = cur_sum["cards"][:3]
            charts = cur_sum["charts"]
            if cur_sum["breakdown"]:
                top = cur_sum["breakdown"][0]
                cut_15 = round(top["amount"] * 0.15, 0)
                reply = (
                    f"Your top expense this month is {top['name']} ({fmt_money(top['amount'], sym)}). "
                    f"Trimming {top['name']} by ~15% saves about {fmt_money(cut_15, sym)}/month. "
                    + (ins.insights[1].description if len(ins.insights) > 1 else "")
                )
            else:
                reply = "Log a few expenses this month and I will pinpoint exact categories where you can save."
            spoken_reply = reply
            suggestions = ["Show recurring expenses", "Predict my expenses this month"]

        elif intent == "FORECAST_SPEND":
            fc = MlIntelligenceService.forecast_monthly_spending(db, user.id, today)
            cards = [
                AiSummaryCard(label="Spent So Far", value=fmt_money(fc["current_month_spent"], sym), tone="neutral"),
                AiSummaryCard(label="Projected Month Total (Estimate)", value=fmt_money(fc["predicted_month_spend"], sym), subtext="Estimated run-rate + trend", tone="warning"),
                AiSummaryCard(label="Daily Average", value=fmt_money(fc["daily_average"], sym), subtext=f"{fc['days_elapsed']}/{fc['days_in_month']} days", tone="brand"),
            ]
            reply = (
                f"Estimate only: based on your {fmt_money(fc['current_month_spent'], sym)} spent in the first "
                f"{fc['days_elapsed']} days and recent monthly trends, your month-end expenses may reach "
                f"~{fmt_money(fc['predicted_month_spend'], sym)}."
            )
            spoken_reply = reply
            suggestions = ["Can I reduce my monthly expenses?", "Check my budgets"]

        elif intent == "ANOMALY_CHECK":
            anoms = MlIntelligenceService.detect_unusual_patterns(db, user.id, today)
            if anoms:
                top_a = anoms[0]
                cards = [
                    AiSummaryCard(label=f"{top_a['category_name']} Current", value=fmt_money(top_a["current_amount"], sym), tone="negative"),
                    AiSummaryCard(label="Normal Monthly Avg", value=fmt_money(top_a["historical_avg"], sym), tone="neutral"),
                    AiSummaryCard(label="Spike", value=f"+{top_a['pct_above_avg']:.0f}%", tone="warning"),
                ]
                table = AiTablePayload(
                    title="Unusual Spending Patterns",
                    headers=["Category", "This Month", "Normal Avg", "Change"],
                    rows=[[a["category_name"], fmt_money(a["current_amount"], sym), fmt_money(a["historical_avg"], sym), f"+{a['pct_above_avg']:.0f}%"] for a in anoms],
                )
                reply = f"Your {top_a['category_name']} expense ({fmt_money(top_a['current_amount'], sym)}) is {top_a['pct_above_avg']:.0f}% higher than your normal monthly average of {fmt_money(top_a['historical_avg'], sym)}."
            else:
                reply = "No unusual spending spikes detected this month compared to your recent averages."
            spoken_reply = reply
            suggestions = ["Show this month breakdown", "Predict my expenses this month"]

        elif intent == "RECURRING_QUERY":
            rec = MlIntelligenceService.detect_recurring_expenses(db, user.id, today)
            if rec:
                tot = sum(r["average_amount"] for r in rec)
                cards = [
                    AiSummaryCard(label="Recurring Items", value=str(len(rec)), tone="brand"),
                    AiSummaryCard(label="Est. Monthly Total", value=fmt_money(tot, sym), tone="warning"),
                ]
                table = AiTablePayload(
                    title="Detected Recurring Expenses",
                    headers=["Expense", "Category", "Avg Amount", "Typical Day"],
                    rows=[[r["title"], r["category_name"], fmt_money(r["average_amount"], sym), f"Day {r['typical_day']}"] for r in rec],
                )
                reply = f"I found {len(rec)} recurring expenses totaling roughly {fmt_money(tot, sym)} per month."
            else:
                reply = "I need at least 2 months of repeated expenses to reliably detect recurring patterns."
            spoken_reply = reply
            suggestions = ["Am I within budget?", "Show my expense graph for the last 6 months"]

        elif intent == "GOAL_COACH":
            target_amt, months = _extract_target_amount_and_months(clean_msg)
            plan = FinanceIntelligenceService.plan_savings_goal(
                db, user.id, target_amount=target_amt, months=months, sym=sym
            )
            cards = plan["cards"]
            table = plan.get("table")
            if plan["mode"] == "plan":
                if plan["shortfall"] <= 0:
                    reply = (
                        f"To save {fmt_money(plan['target_amount'], sym)} in {plan['months']} months, set aside "
                        f"{fmt_money(plan['monthly_required'], sym)}/month (~{fmt_money(plan['weekly_required'], sym)}/week). "
                        f"Your recent average savings of {fmt_money(plan['avg_monthly_savings'], sym)}/month already covers this!"
                    )
                else:
                    top_hint = (
                        f" Cutting ~{fmt_money(plan['shortfall'], sym)} from {plan['top_category']['name']} can close the gap."
                        if plan.get("top_category")
                        else ""
                    )
                    reply = (
                        f"To save {fmt_money(plan['target_amount'], sym)} in {plan['months']} months, you need "
                        f"{fmt_money(plan['monthly_required'], sym)}/month (~{fmt_money(plan['weekly_required'], sym)}/week). "
                        f"You currently average {fmt_money(plan['avg_monthly_savings'], sym)}/month (shortfall: {fmt_money(plan['shortfall'], sym)}/month).{top_hint}"
                    )
            else:
                reply = (
                    f"You have {len(plan['goals'])} tracked savings goals and average "
                    f"{fmt_money(plan['avg_monthly_savings'], sym)}/month in net savings."
                )
            spoken_reply = reply
            suggestions = ["Can I reduce my monthly expenses?", "Show monthly savings"]

        elif intent == "BUDGET_STATUS":
            b_res = FinanceIntelligenceService.get_budget_status(db, user.id, today.month, today.year, sym=sym)
            charts = b_res["charts"]
            table = b_res["table"]
            if b_res["items"]:
                top_b = b_res["items"][0]
                cards = [
                    AiSummaryCard(label="Top Budget Usage", value=f"{top_b['utilization']}%", subtext=top_b["name"], tone="warning" if top_b["utilization"] >= 80 else "positive"),
                    AiSummaryCard(label="Active Budgets", value=str(len(b_res["items"])), tone="brand"),
                ]
                reply = f"Your highest budget utilization this month is {top_b['name']} at {top_b['utilization']}% ({fmt_money(top_b['spent'], sym)} of {fmt_money(top_b['limit'], sym)})."
            else:
                reply = "You don't have budgets configured for this month yet. You can set limits in Budgets."
            spoken_reply = reply
            suggestions = ["Where am I spending the most money?", "Predict my expenses this month"]

        elif intent == "YEARLY_REPORT":
            yr = periods[0].get("year", today.year) if periods else today.year
            rep = FinanceIntelligenceService.get_yearly_report(db, user.id, yr, sym=sym, category_keyword=cat_kw)
            cards = rep["cards"]
            charts = rep["charts"]
            table = rep["table"]
            reply = (
                f"Yearly Report ({yr}): Income {fmt_money(rep['total_income'], sym)}, "
                f"Expenses {fmt_money(rep['total_expense'], sym)}, Net Savings {fmt_money(rep['net_savings'], sym)}."
            )
            spoken_reply = reply
            suggestions = ["Where am I spending the most money?", "Any unusual spending?"]

        elif intent == "MULTI_MONTH_TREND":
            n_m = periods[0].get("months", 6) if periods else 6
            tr = FinanceIntelligenceService.get_multi_month_trend(db, user.id, months=n_m, sym=sym, category_keyword=cat_kw)
            cards = tr["cards"]
            charts = tr["charts"]
            table = tr["table"]
            reply = (
                f"Over the last {n_m} months, your total expenses are {fmt_money(tr['total_expense'], sym)} "
                f"(averaging {fmt_money(tr['avg_monthly_expense'], sym)}/month) against {fmt_money(tr['total_income'], sym)} income."
            )
            spoken_reply = reply
            suggestions = ["Compare last month and this month", "Give me a yearly financial report"]

        elif intent == "MEMORY_COMMAND":
            lower = clean_msg.lower()
            if "gujarati" in lower:
                AiMemoryService.upsert_memory(db, user.id, "preferred_language", "gu", category="PREFERENCE")
                eff_lang = "gu"
                reply = "Tamari preference save kari lidhi chhe: have Arthly AI Gujarati ma madad karshe."
            elif "hindi" in lower:
                AiMemoryService.upsert_memory(db, user.id, "preferred_language", "hi", category="PREFERENCE")
                eff_lang = "hi"
                reply = "Aapki preference save ho gayi hai: ab Arthly AI Hindi mein madad karega."
            elif "english" in lower:
                AiMemoryService.upsert_memory(db, user.id, "preferred_language", "en", category="PREFERENCE")
                eff_lang = "en"
                reply = "Preference saved: Arthly AI will respond in English."
            else:
                mems = AiMemoryService.list_memories(db, user.id)
                if mems:
                    table = AiTablePayload(
                        title="Saved AI Preferences & Learned Rules",
                        headers=["Key", "Value", "Type"],
                        rows=[[m.memory_key, m.memory_value, m.category] for m in mems[:10]],
                    )
                    reply = f"I currently remember {len(mems)} preference(s) and category rules for your account. You can edit or delete them anytime."
                else:
                    reply = "I haven't stored custom AI memories for you yet. As you confirm categories or set preferences, they appear here."
            spoken_reply = reply
            suggestions = ["How much did I spend this month?", "Can I reduce my monthly expenses?"]

        elif intent == "FORECAST_NEXT_MONTH":
            fc = MlIntelligenceService.forecast_next_month(db, user.id, today)
            cards = [
                AiSummaryCard(label="Predicted Next Month (Estimate)", value=fmt_money(fc["predicted_next_month_spend"], sym), subtext=fc["next_month_label"], tone="warning"),
                AiSummaryCard(label="Historical Avg", value=fmt_money(fc["historical_avg"], sym), tone="neutral"),
                AiSummaryCard(label="Recurring Baseline", value=fmt_money(fc["recurring_baseline"], sym), tone="brand"),
            ]
            reply = (
                f"Estimate only: based on {fc['months_analyzed']} month(s) of trend and recurring bills "
                f"({fmt_money(fc['recurring_baseline'], sym)}), your {fc['next_month_label']} expenses are projected at "
                f"~{fmt_money(fc['predicted_next_month_spend'], sym)}."
            )
            spoken_reply = reply
            suggestions = ["Which expenses are recurring?", "Can I reduce my monthly expenses?"]

        elif intent == "RECENT_TRANSACTIONS":
            m_lim = re.search(r"\blast\s+(\d{1,2})\s+(?:transactions?|expenses?|incomes?)", clean_msg.lower())
            limit_n = int(m_lim.group(1)) if m_lim else 10
            tx_type_f = "INCOME" if "income" in clean_msg.lower() else ("EXPENSE" if "expense" in clean_msg.lower() else None)
            recent_res = FinanceIntelligenceService.get_recent_transactions_view(
                db, user.id, limit=limit_n, category_keyword=cat_kw, transaction_type=tx_type_f, sym=sym
            )
            cards = recent_res["cards"]
            table = recent_res["table"]
            if recent_res["rows"]:
                latest = recent_res["rows"][0]
                reply = (
                    f"Showing your last {len(recent_res['rows'])} "
                    f"{(cat_kw + ' ') if cat_kw else ''}transactions (total {fmt_money(recent_res['total_amount'], sym)}). "
                    f"Most recent: {latest.title} ({fmt_money(float(latest.amount), sym)} on {latest.transaction_date.isoformat()})."
                )
            else:
                reply = f"No matching {(cat_kw + ' ') if cat_kw else ''}transactions found in your records."
            client_action = AiClientAction(
                action_type="NAVIGATE",
                label="Open Activity",
                mobile_route="/(tabs)/transactions",
                web_route="/transactions",
                params={"category": cat_kw} if cat_kw else {},
            )
            if cat_kw:
                tool_meta["category"] = cat_kw
            spoken_reply = reply
            suggestions = ["Download this month's expense report", "Where am I spending the most money?"]

        elif intent == "WHY_HIGHER_SPEND":
            inc_res = FinanceIntelligenceService.explain_spending_increase(db, user.id, sym=sym)
            cards = inc_res["cards"]
            charts = inc_res["charts"]
            table = inc_res["table"]
            drivers = inc_res["drivers"]
            if inc_res["diff"] > 0 and drivers:
                top_str = ", ".join(
                    f"{d['category']} (+{fmt_money(d['delta'], sym)})" for d in drivers[:3]
                )
                reply = (
                    f"Your expenses increased by {fmt_money(inc_res['diff'], sym)} "
                    f"({abs(inc_res['pct_change']):.1f}%) from {inc_res['p1_label']} to {inc_res['p2_label']}. "
                    f"Main drivers: {top_str}."
                )
            elif inc_res["diff"] <= 0:
                reply = (
                    f"Actually, your expenses this month ({fmt_money(inc_res['p2']['total_expense'], sym)}) are "
                    f"{fmt_money(abs(inc_res['diff']), sym)} lower than {inc_res['p1_label']}."
                )
            else:
                reply = "Add a few expenses across two months so I can compare what drove the change."
            spoken_reply = reply
            suggestions = ["Can I reduce my monthly expenses?", "Check my budgets"]

        elif intent == "CAN_I_SAVE_TARGET":
            target_amt, _ = _extract_target_amount_and_months(clean_msg)
            target_amt = target_amt or 10000.0
            s_c, e_c = month_bounds(today.year, today.month)
            cur = FinanceIntelligenceService.get_period_summary(db, user.id, s_c, e_c, "This Month", sym=sym)
            fc = MlIntelligenceService.forecast_monthly_spending(db, user.id, today)
            proj_savings = round(cur["total_income"] - fc["predicted_month_spend"], 2)
            cards = [
                AiSummaryCard(label="Target Savings", value=fmt_money(target_amt, sym), tone="brand"),
                AiSummaryCard(label="Current Net Savings", value=fmt_money(cur["net_savings"], sym), tone="positive" if cur["net_savings"] >= target_amt else "warning"),
                AiSummaryCard(label="Projected Month Savings (Est.)", value=fmt_money(proj_savings, sym), tone="positive" if proj_savings >= target_amt else "warning"),
            ]
            if cur["total_income"] <= 0:
                reply = (
                    f"I don't see recorded income for this month yet to verify saving {fmt_money(target_amt, sym)}. "
                    f"Your current month expenses are {fmt_money(cur['total_expense'], sym)}."
                )
            elif proj_savings >= target_amt:
                reply = (
                    f"Yes! Based on your income of {fmt_money(cur['total_income'], sym)} and projected expenses of "
                    f"~{fmt_money(fc['predicted_month_spend'], sym)}, you are on pace to save ~{fmt_money(proj_savings, sym)} this month."
                )
            else:
                gap = round(target_amt - max(0.0, proj_savings), 2)
                top_c = cur["breakdown"][0]["name"] if cur["breakdown"] else "top expenses"
                reply = (
                    f"Right now your projected savings this month is ~{fmt_money(proj_savings, sym)}, leaving a shortfall of "
                    f"~{fmt_money(gap, sym)} to reach {fmt_money(target_amt, sym)}. Trimming {top_c} can help close the gap."
                )
            spoken_reply = reply
            suggestions = ["Where am I spending the most money?", "Set monthly budget to 15000"]

        elif intent == "INCOME_QUERY":
            if periods:
                p = periods[0]
            else:
                s_c, e_c = month_bounds(today.year, today.month)
                import calendar as cal
                p = {"start": s_c, "end": e_c, "label": f"{cal.month_name[today.month]} {today.year}"}
            summary = FinanceIntelligenceService.get_period_summary(
                db, user.id, p["start"], p["end"], p["label"], sym=sym
            )
            inc_rows = FinanceIntelligenceService.fetch_transactions(
                db, user.id, start_date=p["start"], end_date=p["end"], transaction_type="INCOME"
            )
            sal_total = sum(
                (float(t.amount) for t in inc_rows if t.category and "salary" in t.category.name.lower()),
                0.0,
            )
            display_val = sal_total if ("salary" in clean_msg.lower() and sal_total > 0) else summary["total_income"]
            cards = [
                AiSummaryCard(label=f"Income ({p['label']})", value=fmt_money(summary["total_income"], sym), tone="positive"),
                AiSummaryCard(label="Salary Portion", value=fmt_money(sal_total, sym), tone="brand"),
                AiSummaryCard(label="Remaining Balance", value=fmt_money(summary["net_savings"], sym), tone="neutral"),
            ]
            reply = (
                f"In {p['label']}, you recorded {fmt_money(display_val, sym)} "
                f"({'salary' if 'salary' in clean_msg.lower() and sal_total > 0 else 'total income'}) "
                f"across {len(inc_rows)} income entries."
            )
            spoken_reply = reply
            tool_meta["period"] = {"start": p["start"].isoformat(), "end": p["end"].isoformat(), "label": p["label"]}
            suggestions = ["How much money is left from my income?", "How much did I spend this month?"]

        elif intent == "REMAINING_BALANCE":
            s_c, e_c = month_bounds(today.year, today.month)
            import calendar as cal
            p = periods[0] if periods else {"start": s_c, "end": e_c, "label": f"{cal.month_name[today.month]} {today.year}"}
            summary = FinanceIntelligenceService.get_period_summary(
                db, user.id, p["start"], p["end"], p["label"], sym=sym
            )
            cards = summary["cards"][:3]
            reply = (
                f"From your {p['label']} income of {fmt_money(summary['total_income'], sym)}, after "
                f"{fmt_money(summary['total_expense'], sym)} in expenses, you have {fmt_money(summary['net_savings'], sym)} remaining."
            )
            spoken_reply = reply
            suggestions = ["Show category breakdown", "Predict my expenses for next month"]

        elif intent == "NAVIGATE_SCREEN":
            lower = clean_msg.lower()
            if "saving" in lower or "goal" in lower:
                client_action = AiClientAction(action_type="NAVIGATE", label="Open Savings & Goals", mobile_route="/(tabs)/savings", web_route="/savings")
                reply = "Opening your Savings & Goals screen."
            elif "budget" in lower:
                client_action = AiClientAction(action_type="NAVIGATE", label="Open Budgets", mobile_route="/budgets", web_route="/budgets")
                reply = "Opening your Budgets & Limits screen."
            elif "notif" in lower or "alert" in lower:
                client_action = AiClientAction(action_type="NAVIGATE", label="Open Notifications", mobile_route="/notifications", web_route="/notifications")
                reply = "Opening your Notifications screen."
            elif "report" in lower:
                client_action = AiClientAction(action_type="NAVIGATE", label="Open Reports", mobile_route="/(tabs)/reports", web_route="/reports")
                reply = "Opening Analytics & Reports."
            elif cat_kw or "expense" in lower or "transaction" in lower:
                client_action = AiClientAction(action_type="NAVIGATE", label="Open Activity", mobile_route="/(tabs)/transactions", web_route="/transactions", params={"category": cat_kw} if cat_kw else {})
                reply = f"Opening your {'(' + cat_kw + ') ' if cat_kw else ''}transactions."
            else:
                client_action = AiClientAction(action_type="NAVIGATE", label="Open Dashboard", mobile_route="/(tabs)", web_route="/dashboard")
                reply = "Opening your Dashboard."
            spoken_reply = reply

        elif intent == "DOWNLOAD_REPORT":
            lower = clean_msg.lower()
            fmt_type = "excel" if ("excel" in lower or "xlsx" in lower) else ("csv" if "csv" in lower else "pdf")
            rep_kind = "income" if "income" in lower else ("summary" if ("saving" in lower or "summary" in lower or "yearly" in lower) else "expense")
            q_params: list[str] = []
            desc_scope = "this month"

            if "all my expenses" in lower or "all transactions" in lower or "all expenses" in lower:
                desc_scope = "all recorded history"
            elif periods:
                p0 = periods[0]
                if p0.get("month") and p0.get("year"):
                    q_params.append(f"month={p0['month']}")
                    q_params.append(f"year={p0['year']}")
                    desc_scope = p0["label"]
                elif p0.get("year"):
                    q_params.append(f"year={p0['year']}")
                    desc_scope = p0["label"]
            elif "year" in lower:
                yr = (today.year - 1) if "last year" in lower else today.year
                q_params.append(f"year={yr}")
                desc_scope = f"Year {yr}"
            else:
                q_params.append(f"month={today.month}")
                q_params.append(f"year={today.year}")

            if cat_kw:
                cat_match = next((c for c in user_cats if c.name.lower() == cat_kw.lower()), None)
                if cat_match:
                    q_params.append(f"category_id={cat_match.id}")

            q_str = ("?" + "&".join(q_params)) if q_params else ""
            if fmt_type == "excel":
                ep = f"/reports/excel{q_str}"
                fname = f"arthly_{rep_kind}_{today.isoformat()}.xlsx"
            elif fmt_type == "csv":
                ep = f"/reports/csv{q_str}"
                fname = f"arthly_{rep_kind}_{today.isoformat()}.csv"
            else:
                ep = f"/reports/pdf/{rep_kind}{q_str}"
                fname = f"arthly_{rep_kind}_{today.isoformat()}.pdf"

            client_action = AiClientAction(
                action_type="DOWNLOAD_REPORT",
                label=f"Download {fmt_type.upper()} Report",
                report_format=fmt_type,  # type: ignore[arg-type]
                report_kind=rep_kind,  # type: ignore[arg-type]
                download_endpoint=ep,
                filename=fname,
            )
            reply = f"Prepared your {fmt_type.upper()} {rep_kind} report for {desc_scope}. Starting download now."
            spoken_reply = reply
            suggestions = ["Show my last 10 transactions", "Read my expense summary"]

        elif intent == "SET_BUDGET":
            amt, _ = _extract_target_amount_and_months(clean_msg)
            if not amt or amt <= 0:
                reply = "Please specify a valid monthly budget amount, for example: 'Set monthly budget to 15000'."
            else:
                from decimal import Decimal as Dec
                existing_b = (
                    db.query(Budget)
                    .filter(
                        Budget.user_id == user.id,
                        Budget.budget_scope_key == "OVERALL",
                        Budget.month == today.month,
                        Budget.year == today.year,
                    )
                    .first()
                )
                if existing_b:
                    existing_b.limit_amount = Dec(str(round(amt, 2)))
                else:
                    db.add(
                        Budget(
                            user_id=user.id,
                            category_id=None,
                            budget_scope_key="OVERALL",
                            month=today.month,
                            year=today.year,
                            limit_amount=Dec(str(round(amt, 2))),
                        )
                    )
                db.flush()
                evaluate_budgets_for_user(db, user.id, today.month, today.year)
                MlIntelligenceService.invalidate_cache(user.id)
                import calendar as cal
                reply = f"Monthly overall budget set to {fmt_money(amt, sym)} for {cal.month_name[today.month]} {today.year}."
                cards = [AiSummaryCard(label="Monthly Budget Limit", value=fmt_money(amt, sym), tone="brand")]
            spoken_reply = reply
            suggestions = ["Am I within budget?", "Show this month breakdown"]

        elif intent == "EDIT_LAST_CATEGORY":
            target_cat_name = cat_kw
            if not target_cat_name:
                m_to = re.search(r"\bto\s+([a-zA-Z ]{2,30})$", clean_msg.strip())
                if m_to:
                    target_cat_name = m_to.group(1).strip().title()
            last_exp = (
                db.query(Transaction)
                .filter(Transaction.user_id == user.id, Transaction.transaction_type == "EXPENSE")
                .order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc())
                .first()
            )
            if not last_exp:
                reply = "You don't have any expenses yet to update."
            elif not target_cat_name:
                reply = f"Which category would you like to move '{last_exp.title}' ({fmt_money(float(last_exp.amount), sym)}) to?"
            else:
                matched_cat = next(
                    (c for c in user_cats if c.type == "EXPENSE" and c.name.lower() == target_cat_name.lower()),
                    None,
                )
                if not matched_cat:
                    matched_cat = Category(
                        user_id=user.id,
                        name=target_cat_name.title()[:80],
                        type="EXPENSE",
                        color="#2563EB",
                        icon="tag",
                        is_default=False,
                    )
                    db.add(matched_cat)
                    db.flush()
                old_cat = last_exp.category.name if last_exp.category else "Other"
                last_exp.category_id = matched_cat.id
                AiMemoryService.record_category_feedback(
                    db=db,
                    user_id=user.id,
                    input_text=last_exp.title,
                    predicted_category=old_cat,
                    corrected_category=matched_cat.name,
                    transaction_type="EXPENSE",
                )
                evaluate_budgets_for_user(db, user.id, last_exp.transaction_date.month, last_exp.transaction_date.year)
                MlIntelligenceService.invalidate_cache(user.id)
                reply = (
                    f"Updated your last expense '{last_exp.title}' ({fmt_money(float(last_exp.amount), sym)}) "
                    f"from {old_cat} to {matched_cat.name}. I'll remember this category for similar items."
                )
            spoken_reply = reply
            suggestions = ["Show my last 10 transactions", "Am I within budget?"]

        elif intent == "DELETE_LAST_EXPENSE":
            last_exp = (
                db.query(Transaction)
                .filter(Transaction.user_id == user.id, Transaction.transaction_type == "EXPENSE")
                .order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc())
                .first()
            )
            if not last_exp:
                reply = "You don't have any expense transactions to delete."
            else:
                idem = str(uuid.uuid4())
                cat_lbl = last_exp.category.name if last_exp.category else "Other"
                del_payload = {
                    "action_kind": "DELETE_TRANSACTION",
                    "target_transaction_id": last_exp.id,
                    "transaction_type": "EXPENSE",
                    "title": last_exp.title,
                    "amount": float(last_exp.amount),
                    "category_name": cat_lbl,
                    "category_id": last_exp.category_id,
                    "payment_mode": last_exp.payment_mode or "UPI",
                    "transaction_date": last_exp.transaction_date.isoformat(),
                }
                d_row = AiActionDraft(
                    user_id=user.id,
                    message_id=user_msg.id,
                    draft_payload=del_payload,
                    idempotency_key=idem,
                    status="PENDING",
                )
                db.add(d_row)
                db.flush()
                action_draft = AiTransactionDraftOut(
                    draft_id=d_row.id,
                    idempotency_key=idem,
                    status="PENDING",
                    action_kind="DELETE_TRANSACTION",
                    target_transaction_id=last_exp.id,
                    transaction_type="EXPENSE",
                    title=last_exp.title,
                    amount=float(last_exp.amount),
                    category_name=cat_lbl,
                    category_id=last_exp.category_id,
                    payment_mode=last_exp.payment_mode or "UPI",
                    transaction_date=last_exp.transaction_date,
                    ambiguities=["Deletion is permanent. Confirm below to delete this transaction."],
                )
                reply = (
                    f"Delete your last expense '{last_exp.title}' ({fmt_money(float(last_exp.amount), sym)}, "
                    f"{cat_lbl} on {last_exp.transaction_date.isoformat()})? Please confirm below."
                )
            spoken_reply = reply

        elif intent == "READ_SUMMARY":
            s_c, e_c = month_bounds(today.year, today.month)
            import calendar as cal
            m_lbl = f"{cal.month_name[today.month]} {today.year}"
            summary = FinanceIntelligenceService.get_period_summary(db, user.id, s_c, e_c, m_lbl, sym=sym)
            cards = summary["cards"][:3]
            charts = summary["charts"]
            top_txt = (
                f" Your highest spending category is {summary['breakdown'][0]['name']} at {fmt_money(summary['breakdown'][0]['amount'], sym)}."
                if summary["breakdown"]
                else ""
            )
            reply = (
                f"Here is your {m_lbl} summary: Total income {fmt_money(summary['total_income'], sym)}, "
                f"total expenses {fmt_money(summary['total_expense'], sym)}, "
                f"and net savings {fmt_money(summary['net_savings'], sym)}.{top_txt}"
            )
            spoken_reply = reply
            suggestions = ["Download this month's expense report", "Why are my expenses higher this month?"]

        elif intent == "GREETING_HELP":
            reply = (
                "Hello! I am Arthly AI. Ask me about your monthly/yearly spending, comparisons, savings, budgets, "
                "open screens, export PDF/Excel reports, or speak/type an expense in Gujarati, Hindi, or English (e.g., 'Aaje 200 rupiya food ma kharchya')."
            )
            spoken_reply = reply
            suggestions = [
                "How much did I spend this month?",
                "Which category was highest?",
                "Show my last 10 transactions",
                "Download this month's expense report",
            ]

        else:  # PERIOD_SPEND (default)
            if periods:
                p = periods[0]
            else:
                s_c, e_c = month_bounds(today.year, today.month)
                import calendar as cal
                p = {"start": s_c, "end": e_c, "label": f"{cal.month_name[today.month]} {today.year}"}
            summary = FinanceIntelligenceService.get_period_summary(
                db, user.id, p["start"], p["end"], p["label"], sym=sym, category_keyword=cat_kw
            )
            cards = summary["cards"]
            charts = summary["charts"]
            table = summary["table"]
            if summary["expense_count"] > 0:
                if eff_lang == "gu":
                    reply = (
                        f"{p['label']} ma tamara kul kharch {fmt_money(summary['total_expense'], sym)} "
                        f"thaya chhe ({summary['expense_count']} entries, Net savings: {fmt_money(summary['net_savings'], sym)})."
                    )
                else:
                    reply = (
                        f"You spent {fmt_money(summary['total_expense'], sym)} in {p['label']} "
                        f"across {summary['expense_count']} expenses (Net savings: {fmt_money(summary['net_savings'], sym)})."
                    )
            else:
                reply = f"You spent {fmt_money(0, sym)} in {p['label']} (no expenses recorded for this period)."
            spoken_reply = reply
            tool_meta["period"] = {"start": p["start"].isoformat(), "end": p["end"].isoformat(), "label": p["label"]}
            if cat_kw:
                tool_meta["category"] = cat_kw
            suggestions = ["Which category was highest?", "Compare with last month", "Can I reduce my monthly expenses?"]

        payload_json = {
            "cards": [c.model_dump() for c in cards],
            "charts": [ch.model_dump() for ch in charts],
            "table": table.model_dump() if table else None,
            "action_draft": action_draft.model_dump(mode="json") if action_draft else None,
            "client_action": client_action.model_dump() if client_action else None,
            "suggestions": suggestions,
            "warnings": warnings,
            "spoken_reply": spoken_reply,
        }

        assistant_msg = AiMessage(
            conversation_id=conv.id,
            user_id=user.id,
            role="assistant",
            content=reply,
            language=eff_lang,
            intent=intent,
            structured_payload=payload_json,
            tool_calls_meta=tool_meta,
        )
        db.add(assistant_msg)
        conv.updated_at = datetime.now(timezone.utc)
        db.commit()

        return AiChatResponse(
            conversation_id=conv.id,
            message_id=assistant_msg.id,
            reply=reply,
            spoken_reply=spoken_reply,
            language=eff_lang,
            intent=intent,
            cards=cards,
            charts=charts,
            table=table,
            action_draft=action_draft,
            client_action=client_action,
            suggestions=suggestions,
            warnings=warnings,
            created_at=assistant_msg.created_at,
        )
