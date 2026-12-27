"""FastAPI router for Arthly Pay & Track (mounted at /api/v1/payments)."""
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session, joinedload
from starlette.concurrency import run_in_threadpool

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.payment_intelligence.category_engine import detect_expense_category
from app.payment_intelligence.models import ArthlyUpiTransaction
from app.payment_intelligence.schemas import (
    ConfirmExpenseRequest,
    ConfirmExpenseResponse,
    DetectCategoryRequest,
    DetectCategoryResponse,
    ParsedQrResponse,
    ParseQrRequest,
    PayTrackSummaryResponse,
    PrepareIntentRequest,
    PrepareIntentResponse,
    UpiCallbackRequest,
    UpiTransactionOut,
    VerifyTransactionRequest,
    VerifyTransactionResponse,
)
from app.payment_intelligence.service import (
    confirm_and_save_expense,
    get_pay_track_summary,
    import_screenshot_as_upi_tx,
    parse_qr_with_category,
    prepare_upi_intent,
    record_upi_callback,
    serialize_upi_tx,
    verify_upi_transaction,
)
from app.services.notification_service import deliver_push_for_notification_ids

router = APIRouter(prefix="/payments", tags=["Arthly Pay & Track"])


@router.post("/parse-qr", response_model=ParsedQrResponse)
def parse_qr(
    payload: ParseQrRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ParsedQrResponse(**parse_qr_with_category(db, current_user.id, payload.qr_data))


@router.post("/prepare-intent", response_model=PrepareIntentResponse, status_code=status.HTTP_201_CREATED)
def prepare_intent(
    payload: PrepareIntentRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        res = prepare_upi_intent(
            db,
            current_user.id,
            merchant_name=payload.merchant_name,
            merchant_upi_id=payload.merchant_upi_id,
            merchant_code=payload.merchant_code,
            amount=payload.amount,
            currency=payload.currency,
            transaction_note=payload.transaction_note,
            payment_method=payload.payment_method,
            idempotency_key=payload.idempotency_key,
            raw_qr=payload.raw_qr,
        )
        return PrepareIntentResponse(**res)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post("/upi-callback", response_model=UpiTransactionOut)
def upi_callback(
    payload: UpiCallbackRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        rec = record_upi_callback(
            db,
            current_user.id,
            upi_transaction_id=payload.upi_transaction_id,
            raw_response=payload.raw_response,
            status=payload.status,
            txn_id=payload.txn_id,
            txn_ref=payload.txn_ref,
            approval_ref_no=payload.approval_ref_no,
            response_code=payload.response_code,
            payment_method=payload.payment_method,
        )
        return UpiTransactionOut(**serialize_upi_tx(rec))
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.post("/import-transaction", status_code=status.HTTP_201_CREATED)
async def import_transaction_screenshot(
    file: UploadFile = File(...),
    ocr_text: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content = await file.read()
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Screenshot file is empty.")
    if len(content) > 12 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Screenshot exceeds 12 MB limit.")

    try:
        res = await run_in_threadpool(
            import_screenshot_as_upi_tx,
            db,
            current_user.id,
            filename=file.filename or "upi_receipt.png",
            mime_type=file.content_type or "image/png",
            image_bytes=content,
            ocr_text=ocr_text,
        )
        return res
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post("/detect-category", response_model=DetectCategoryResponse)
def detect_category(
    payload: DetectCategoryRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return DetectCategoryResponse(
        **detect_expense_category(
            db,
            current_user.id,
            merchant_name=payload.merchant_name,
            merchant_upi_id=payload.merchant_upi_id,
            merchant_code=payload.merchant_code,
            note=payload.note,
        )
    )


@router.post("/confirm-expense", response_model=ConfirmExpenseResponse, status_code=status.HTTP_201_CREATED)
def confirm_expense(
    payload: ConfirmExpenseRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        result, notif_ids = confirm_and_save_expense(
            db,
            current_user,
            upi_transaction_id=payload.upi_transaction_id,
            merchant_name=payload.merchant_name,
            amount=payload.amount,
            category_id=payload.category_id,
            transaction_date=payload.transaction_date,
            payment_method=payload.payment_method,
            transaction_reference=payload.transaction_reference,
            notes=payload.notes,
            learn_mapping=payload.learn_mapping,
        )
        if notif_ids:
            background_tasks.add_task(deliver_push_for_notification_ids, notif_ids)
        return ConfirmExpenseResponse(**result)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.get("/summary", response_model=PayTrackSummaryResponse)
def summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return PayTrackSummaryResponse(**get_pay_track_summary(db, current_user.id))


@router.get("/history", response_model=list[UpiTransactionOut])
def history(
    payment_status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(ArthlyUpiTransaction.user_id == current_user.id)
    )
    if payment_status:
        q = q.filter(ArthlyUpiTransaction.payment_status == payment_status.upper())
    rows = q.order_by(ArthlyUpiTransaction.created_at.desc()).limit(limit).all()
    return [UpiTransactionOut(**serialize_upi_tx(r)) for r in rows]


@router.get("/pending-verification", response_model=list[UpiTransactionOut])
def pending_verification(
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(ArthlyUpiTransaction)
        .options(joinedload(ArthlyUpiTransaction.category))
        .filter(
            ArthlyUpiTransaction.user_id == current_user.id,
            ArthlyUpiTransaction.verification_status.in_(
                ("UNVERIFIED_CALLBACK", "NEEDS_REVIEW", "SCREENSHOT_REVIEWED")
            ),
            ArthlyUpiTransaction.payment_status.notin_(("FAILED", "CANCELLED")),
        )
        .order_by(ArthlyUpiTransaction.created_at.desc())
        .limit(limit)
        .all()
    )
    return [UpiTransactionOut(**serialize_upi_tx(r)) for r in rows]


@router.post("/verify-transaction", response_model=VerifyTransactionResponse)
def verify_transaction(
    payload: VerifyTransactionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return VerifyTransactionResponse(**verify_upi_transaction(db, current_user.id, payload.upi_transaction_id))
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
