"""Core orchestration service for Arthly Pay & Track (idempotent, user-isolated, safe logging)."""
from __future__ import annotations

import logging
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.models.category import Category
from app.models.transaction import Transaction
from app.models.user import User
from app.payment_intelligence.category_engine import (
    detect_expense_category,
    learn_merchant_mapping,
)
from app.payment_intelligence.models import ArthlyPaymentEvent, ArthlyUpiTransaction
from app.payment_intelligence.qr_parser import (
    build_upi_intent_uri,
    build_upi_no_amount_uri,
    is_likely_personal_vpa,
    normalize_payment_status,
    parse_upi_callback_string,
    parse_upi_qr,
)
from app.payment_intelligence.verification_provider import get_verification_provider
from app.services.notification_service import (
    check_unusual_spending,
    evaluate_budgets_for_user,
    notify_transaction_added,
)
from app.services.screenshot_ocr import analyze_screenshot_and_check_duplicates

logger = logging.getLogger(__name__)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _record_event(
    db: Session,
    *,
    user_id: str,
    tx_id: str,
    event_type: str,
    payment_status: str | None,
    verification_status: str,
    note: str | None = None,
) -> None:
    db.add(
        ArthlyPaymentEvent(
            user_id=user_id,
            transaction_id=tx_id,
            event_type=event_type[:48],
            payment_status=payment_status,
            verification_status=verification_status,
            note=(note[:250] if note else None),
            event_timestamp=_utcnow(),
        )
    )


def _sanitize_callback_response(raw: str | None) -> str | None:
    """Keep only non-sensitive NPCI response fields (never store PINs or credentials)."""
    if not raw:
        return None
    parsed = parse_upi_callback_string(raw)
    if not parsed:
        return raw[:300]
    safe_keys = ("status", "responsecode", "txnref", "txnid", "approvalrefno")
    kept = [f"{k}={parsed[k]}" for k in safe_keys if k in parsed]
    return "&".join(kept)[:500] if kept else None


def serialize_upi_tx(rec: ArthlyUpiTransaction) -> dict[str, Any]:
    return {
        "id": rec.id,
        "merchant_name": rec.merchant_name,
        "merchant_upi_id": rec.merchant_upi_id,
        "merchant_code": rec.merchant_code,
        "amount": round(float(rec.amount), 2) if rec.amount is not None else None,
        "currency": rec.currency or "INR",
        "transaction_date": rec.transaction_date,
        "transaction_reference": rec.transaction_reference,
        "upi_txn_id": rec.upi_txn_id,
        "approval_ref_no": rec.approval_ref_no,
        "response_code": rec.response_code,
        "payment_method": rec.payment_method,
        "payment_status": rec.payment_status,
        "verification_status": rec.verification_status,
        "detection_source": rec.detection_source,
        "category_id": rec.category_id,
        "category_name": rec.category.name if rec.category else None,
        "confidence_score": float(rec.confidence_score or 0.0),
        "existing_expense_id": rec.existing_expense_id,
        "created_at": rec.created_at,
        "updated_at": rec.updated_at,
    }


def parse_qr_with_category(db: Session, user_id: str, raw_qr: str) -> dict[str, Any]:
    parsed = parse_upi_qr(raw_qr)
    if not parsed["is_valid_upi"]:
        return {
            **parsed,
            "suggested_category_id": None,
            "suggested_category_name": None,
            "category_confidence": 0.0,
            "category_reason": None,
        }

    cat = detect_expense_category(
        db,
        user_id,
        merchant_name=parsed.get("merchant_name"),
        merchant_upi_id=parsed.get("merchant_upi_id"),
        merchant_code=parsed.get("merchant_code"),
        note=parsed.get("transaction_note"),
    )
    return {
        **parsed,
        "suggested_category_id": cat["category_id"],
        "suggested_category_name": cat["category_name"],
        "category_confidence": cat["confidence_score"],
        "category_reason": cat["reason"],
    }


def prepare_upi_intent(
    db: Session,
    user_id: str,
    *,
    merchant_name: str | None,
    merchant_upi_id: str,
    merchant_code: str | None,
    amount: Decimal,
    currency: str,
    transaction_note: str | None,
    payment_method: str,
    idempotency_key: str | None,
    raw_qr: str | None = None,
) -> dict[str, Any]:
    key = (idempotency_key or uuid.uuid4().hex).strip()[:64]
    existing = (
        db.query(ArthlyUpiTransaction)
        .filter(
            ArthlyUpiTransaction.user_id == user_id,
            ArthlyUpiTransaction.idempotency_key == key,
        )
        .first()
    )
    vpa_clean = merchant_upi_id.strip().lower()
    display_name = (merchant_name or vpa_clean.split("@", 1)[0]).strip()[:160]
    cat = detect_expense_category(
        db,
        user_id,
        merchant_name=display_name,
        merchant_upi_id=vpa_clean,
        merchant_code=merchant_code,
        note=transaction_note,
    )
    personal_flag = is_likely_personal_vpa(vpa_clean, merchant_code)
    warning = (
        "Personal UPI ID detected: Google Pay may restrict pre-filled intents or omit callbacks. "
        "You can import the payment screenshot afterward if no callback returns."
        if personal_flag
        else None
    )

    if existing:
        tx_ref = existing.transaction_reference or f"ART{existing.id.replace('-', '')[:16].upper()}"
        upi_uri = build_upi_intent_uri(
            merchant_upi_id=vpa_clean,
            merchant_name=display_name,
            amount=amount,
            transaction_reference=tx_ref,
            currency=currency,
            merchant_code=merchant_code,
            transaction_note=transaction_note,
            raw_qr=raw_qr,
        )
        upi_uri_no_amount = build_upi_no_amount_uri(
            merchant_upi_id=vpa_clean,
            merchant_name=display_name,
            currency=currency,
        )
        return {
            "upi_transaction_id": existing.id,
            "upi_uri": upi_uri,
            "upi_uri_no_amount": upi_uri_no_amount,
            "transaction_reference": tx_ref,
            "idempotency_key": key,
            "payment_status": existing.payment_status,
            "verification_status": existing.verification_status,
            "is_likely_personal_vpa": personal_flag,
            "warning": warning,
            "suggested_category_id": cat["category_id"],
            "suggested_category_name": cat["category_name"],
            "category_confidence": cat["confidence_score"],
        }

    tx_ref = f"ART{uuid.uuid4().hex[:16].upper()}"
    rec = ArthlyUpiTransaction(
        user_id=user_id,
        merchant_name=display_name,
        merchant_upi_id=vpa_clean,
        merchant_code=merchant_code.strip()[:16] if merchant_code else None,
        amount=amount.quantize(Decimal("0.01")),
        currency=(currency or "INR").upper()[:8],
        transaction_date=date.today(),
        transaction_reference=tx_ref,
        payment_method=(payment_method or "Google Pay").strip()[:48],
        payment_status="INITIATED",
        verification_status="UNVERIFIED_CALLBACK",
        detection_source="UPI_INTENT",
        category_id=cat["category_id"],
        confidence_score=Decimal(str(round(cat["confidence_score"], 2))),
        idempotency_key=key,
    )
    db.add(rec)
    db.flush()
    _record_event(
        db,
        user_id=user_id,
        tx_id=rec.id,
        event_type="INTENT_PREPARED",
        payment_status="INITIATED",
        verification_status="UNVERIFIED_CALLBACK",
        note=f"Prepared intent via {rec.payment_method}",
    )
    db.commit()
    db.refresh(rec)

    upi_uri = build_upi_intent_uri(
        merchant_upi_id=vpa_clean,
        merchant_name=display_name,
        amount=amount,
        transaction_reference=tx_ref,
        currency=currency,
        merchant_code=merchant_code,
        transaction_note=transaction_note,
        raw_qr=raw_qr,
    )
    upi_uri_no_amount = build_upi_no_amount_uri(
        merchant_upi_id=vpa_clean,
        merchant_name=display_name,
        currency=currency,
    )
    logger.info("UPI intent prepared id=%s status=INITIATED", rec.id)
    return {
        "upi_transaction_id": rec.id,
        "upi_uri": upi_uri,
        "upi_uri_no_amount": upi_uri_no_amount,
        "transaction_reference": tx_ref,
        "idempotency_key": key,
        "payment_status": rec.payment_status,
        "verification_status": rec.verification_status,
        "is_likely_personal_vpa": personal_flag,
        "warning": warning,
        "suggested_category_id": cat["category_id"],
        "suggested_category_name": cat["category_name"],
        "category_confidence": cat["confidence_score"],
    }


def record_upi_callback(
    db: Session,
    user_id: str,
    *,
    upi_transaction_id: str,
    raw_response: str | None,
    status: str | None,
    txn_id: str | None,
    txn_ref: str | None,
    approval_ref_no: str | None,
    response_code: str | None,
    payment_method: str | None,
) -> ArthlyUpiTransaction:
    rec = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(
            ArthlyUpiTransaction.id == upi_transaction_id,
            ArthlyUpiTransaction.user_id == user_id,
        )
        .first()
    )
    if not rec:
        raise LookupError("UPI transaction record not found.")

    parsed = parse_upi_callback_string(raw_response)
    eff_rc = (response_code or parsed.get("responsecode") or "").strip()[:32] or None
    eff_status_raw = status or parsed.get("status")
    norm_status = normalize_payment_status(eff_status_raw, eff_rc)

    eff_txn_id = (txn_id or parsed.get("txnid") or "").strip()[:128] or rec.upi_txn_id
    eff_txn_ref = (txn_ref or parsed.get("txnref") or "").strip()[:128] or rec.transaction_reference
    eff_approval = (approval_ref_no or parsed.get("approvalrefno") or "").strip()[:64] or rec.approval_ref_no

    rec.payment_status = norm_status
    rec.response_code = eff_rc
    rec.upi_txn_id = eff_txn_id
    rec.transaction_reference = eff_txn_ref
    rec.approval_ref_no = eff_approval
    if payment_method:
        rec.payment_method = payment_method.strip()[:48]
    # Callback responses from Android are NEVER treated as independently bank-verified
    if rec.verification_status != "BANK_VERIFIED":
        rec.verification_status = (
            "NEEDS_REVIEW" if norm_status in ("UNKNOWN", "PENDING") else "UNVERIFIED_CALLBACK"
        )
    rec.raw_response_sanitized = _sanitize_callback_response(raw_response)

    _record_event(
        db,
        user_id=user_id,
        tx_id=rec.id,
        event_type="UPI_CALLBACK_RECEIVED",
        payment_status=norm_status,
        verification_status=rec.verification_status,
        note=f"Callback status={norm_status}, code={eff_rc or 'n/a'}",
    )
    db.commit()
    db.refresh(rec)
    return rec


def import_screenshot_as_upi_tx(
    db: Session,
    user_id: str,
    *,
    filename: str,
    mime_type: str,
    image_bytes: bytes,
    ocr_text: str | None = None,
) -> dict[str, Any]:
    """Reuse existing local OCR pipeline to import Google Pay / PhonePe screenshots into Pay & Track."""
    analysis = analyze_screenshot_and_check_duplicates(
        db, user_id, filename, mime_type, image_bytes, client_ocr_text=ocr_text
    )
    shot = analysis["screenshot"]
    merchant = shot.merchant_name or "UPI Payment"
    cat = detect_expense_category(
        db,
        user_id,
        merchant_name=merchant,
        note=shot.payment_description or "",
    )
    p_status_map = {
        "SUCCESS": "SUCCESS",
        "FAILED": "FAILED",
        "PENDING": "PENDING",
    }
    p_status = p_status_map.get(analysis.get("payment_status") or "UNKNOWN", "UNKNOWN")
    key = f"shot_{shot.id}"[:64]

    existing = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(ArthlyUpiTransaction.user_id == user_id, ArthlyUpiTransaction.idempotency_key == key)
        .first()
    )
    if existing:
        return {
            "upi_transaction": serialize_upi_tx(existing),
            "requires_attention": analysis["requires_attention"],
            "confirmation_message": analysis.get("confirmation_message"),
            "is_duplicate": shot.is_duplicate,
            "duplicate_reason": shot.duplicate_reason,
        }

    rec = ArthlyUpiTransaction(
        user_id=user_id,
        merchant_name=merchant[:160],
        merchant_upi_id=None,
        amount=shot.extracted_amount,
        currency="INR",
        transaction_date=shot.extracted_date or date.today(),
        transaction_reference=shot.upi_transaction_id,
        payment_method=(shot.payment_app or "UPI")[:48],
        payment_status=p_status,
        verification_status="NEEDS_REVIEW" if analysis["requires_attention"] else "SCREENSHOT_REVIEWED",
        detection_source="SCREENSHOT_IMPORT",
        category_id=cat["category_id"],
        confidence_score=Decimal(str(round(float(shot.confidence_score or 0.0), 2))),
        idempotency_key=key,
    )
    db.add(rec)
    db.flush()
    _record_event(
        db,
        user_id=user_id,
        tx_id=rec.id,
        event_type="SCREENSHOT_IMPORTED",
        payment_status=p_status,
        verification_status=rec.verification_status,
        note=f"Imported from {shot.payment_app or 'UPI'} screenshot",
    )
    db.commit()
    db.refresh(rec)
    rec = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(ArthlyUpiTransaction.id == rec.id)
        .first()
    )
    return {
        "upi_transaction": serialize_upi_tx(rec),
        "requires_attention": analysis["requires_attention"],
        "confirmation_message": analysis.get("confirmation_message"),
        "is_duplicate": shot.is_duplicate,
        "duplicate_reason": shot.duplicate_reason,
    }


def confirm_and_save_expense(
    db: Session,
    current_user: User,
    *,
    upi_transaction_id: str,
    merchant_name: str,
    amount: Decimal,
    category_id: str,
    transaction_date: date | None,
    payment_method: str,
    transaction_reference: str | None,
    notes: str | None,
    learn_mapping: bool,
) -> tuple[dict[str, Any], list[str]]:
    """Atomically save a confirmed Pay & Track expense into existing `transactions` table."""
    rec = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(
            ArthlyUpiTransaction.id == upi_transaction_id,
            ArthlyUpiTransaction.user_id == current_user.id,
        )
        .first()
    )
    if not rec:
        raise LookupError("UPI transaction record not found.")

    if rec.existing_expense_id:
        existing_tx = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(Transaction.id == rec.existing_expense_id, Transaction.user_id == current_user.id)
            .first()
        )
        if existing_tx:
            return (
                {
                    "upi_transaction": serialize_upi_tx(rec),
                    "expense_id": existing_tx.id,
                    "expense_title": existing_tx.title,
                    "category_name": existing_tx.category.name if existing_tx.category else "Other",
                    "amount": round(float(existing_tx.amount), 2),
                    "already_saved": True,
                    "mapping_learned": False,
                },
                [],
            )

    if rec.payment_status in ("FAILED", "CANCELLED"):
        raise ValueError("Cannot save a FAILED or CANCELLED payment as an expense.")

    category = (
        db.query(Category)
        .filter(Category.id == category_id, Category.user_id == current_user.id, Category.type == "EXPENSE")
        .first()
    )
    if not category:
        raise ValueError("Selected expense category not found.")

    eff_ref = (transaction_reference or rec.transaction_reference or rec.upi_txn_id or "").strip()[:128] or None
    eff_date = transaction_date or rec.transaction_date or date.today()
    eff_title = merchant_name.strip()[:160]

    # Duplicate guard against existing transactions with same external_ref_id
    if eff_ref:
        dup_existing = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(
                Transaction.user_id == current_user.id,
                Transaction.external_ref_id == eff_ref,
            )
            .first()
        )
        if dup_existing:
            rec.existing_expense_id = dup_existing.id
            rec.category_id = dup_existing.category_id
            db.commit()
            db.refresh(rec)
            return (
                {
                    "upi_transaction": serialize_upi_tx(rec),
                    "expense_id": dup_existing.id,
                    "expense_title": dup_existing.title,
                    "category_name": dup_existing.category.name if dup_existing.category else category.name,
                    "amount": round(float(dup_existing.amount), 2),
                    "already_saved": True,
                    "mapping_learned": False,
                },
                [],
            )

    verif_tag = f"[{rec.verification_status}]"
    full_notes = (notes.strip() if notes else f"Paid via {payment_method} (Pay & Track)") + f" {verif_tag}"

    tx = Transaction(
        user_id=current_user.id,
        transaction_type="EXPENSE",
        title=eff_title,
        amount=amount.quantize(Decimal("0.01")),
        category_id=category.id,
        payment_mode="UPI",
        transaction_date=eff_date,
        notes=full_notes[:1000],
        external_ref_id=eff_ref,
        source="UPI_PAY_TRACK",
    )
    db.add(tx)
    db.flush()

    rec.merchant_name = eff_title
    rec.amount = amount.quantize(Decimal("0.01"))
    rec.category_id = category.id
    rec.transaction_date = eff_date
    rec.transaction_reference = eff_ref
    rec.existing_expense_id = tx.id
    if rec.payment_status == "INITIATED":
        rec.payment_status = "SUCCESS"

    learned = False
    if learn_mapping:
        learned = learn_merchant_mapping(
            db,
            current_user.id,
            merchant_name=eff_title,
            merchant_upi_id=rec.merchant_upi_id,
            category_id=category.id,
        )

    _record_event(
        db,
        user_id=current_user.id,
        tx_id=rec.id,
        event_type="EXPENSE_CONFIRMED",
        payment_status=rec.payment_status,
        verification_status=rec.verification_status,
        note=f"Saved to existing transactions (category={category.name})",
    )

    tx_loaded = (
        db.query(Transaction)
        .options(joinedload(Transaction.category))
        .filter(Transaction.id == tx.id)
        .first()
    )
    notif_ids: list[str] = []
    currency_sym = (
        current_user.settings.currency_symbol
        if current_user.settings and current_user.settings.currency_symbol
        else "₹"
    )
    added_n = notify_transaction_added(db, tx_loaded, currency_symbol=currency_sym)
    if added_n:
        notif_ids.append(added_n.id)
    budget_notifs = evaluate_budgets_for_user(db, current_user.id, eff_date.month, eff_date.year)
    notif_ids.extend(n.id for n in budget_notifs)
    unusual = check_unusual_spending(db, tx_loaded)
    if unusual:
        notif_ids.append(unusual.id)

    db.commit()
    db.refresh(rec)
    rec = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(ArthlyUpiTransaction.id == rec.id)
        .first()
    )
    return (
        {
            "upi_transaction": serialize_upi_tx(rec),
            "expense_id": tx.id,
            "expense_title": tx.title,
            "category_name": category.name,
            "amount": round(float(tx.amount), 2),
            "already_saved": False,
            "mapping_learned": learned,
        },
        notif_ids,
    )


def verify_upi_transaction(db: Session, user_id: str, upi_transaction_id: str) -> dict[str, Any]:
    rec = (
        db.query(ArthlyUpiTransaction)
        .filter(
            ArthlyUpiTransaction.id == upi_transaction_id,
            ArthlyUpiTransaction.user_id == user_id,
        )
        .first()
    )
    if not rec:
        raise LookupError("UPI transaction record not found.")

    provider = get_verification_provider()
    res = provider.verify_transaction(db, user_id, rec)
    if res.is_independently_verified and rec.verification_status != "BANK_VERIFIED":
        rec.verification_status = "BANK_VERIFIED"
        _record_event(
            db,
            user_id=user_id,
            tx_id=rec.id,
            event_type="BANK_VERIFIED",
            payment_status=rec.payment_status,
            verification_status="BANK_VERIFIED",
            note=f"Verified by {res.provider}",
        )
        db.commit()

    return {
        "upi_transaction_id": rec.id,
        "verification_status": res.verification_status,
        "is_independently_verified": res.is_independently_verified,
        "provider": res.provider,
        "message": res.message,
        "next_steps": res.next_steps,
    }


def get_pay_track_summary(db: Session, user_id: str, limit: int = 10) -> dict[str, Any]:
    base_q = db.query(ArthlyUpiTransaction).filter(ArthlyUpiTransaction.user_id == user_id)

    total_upi = (
        db.query(func.coalesce(func.sum(ArthlyUpiTransaction.amount), 0))
        .filter(
            ArthlyUpiTransaction.user_id == user_id,
            ArthlyUpiTransaction.existing_expense_id.isnot(None),
        )
        .scalar()
        or 0
    )
    auto_cat_count = (
        base_q.filter(
            ArthlyUpiTransaction.category_id.isnot(None),
            ArthlyUpiTransaction.confidence_score >= Decimal("0.70"),
        ).count()
    )
    pending_count = (
        base_q.filter(
            ArthlyUpiTransaction.payment_status.in_(("INITIATED", "PENDING", "UNKNOWN")),
        ).count()
    )
    failed_count = (
        base_q.filter(ArthlyUpiTransaction.payment_status.in_(("FAILED", "CANCELLED"))).count()
    )
    recent = (
        base_q.options(joinedload(ArthlyUpiTransaction.category))
        .order_by(ArthlyUpiTransaction.created_at.desc())
        .limit(limit)
        .all()
    )
    return {
        "total_upi_expenses": round(float(Decimal(str(total_upi))), 2),
        "auto_categorized_count": int(auto_cat_count),
        "pending_verification_count": int(pending_count),
        "failed_count": int(failed_count),
        "recent_transactions": [serialize_upi_tx(r) for r in recent],
    }
