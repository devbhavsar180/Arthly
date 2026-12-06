from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.ai_assistant import AiActionDraft, AiConversation, AiMessage, AiUserMemory
from app.models.category import Category
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.ai import (
    AiChatRequest,
    AiChatResponse,
    AiExpenseConfirmRequest,
    AiExpenseConfirmResponse,
    AiExpenseParseRequest,
    AiFeedbackRequest,
    AiHistoryMessageOut,
    AiHistoryResponse,
    AiInsightsResponse,
    AiMemoryEditRequest,
    AiMemoryOut,
    AiMemoryUpsertRequest,
    AiTransactionDraftOut,
)
from app.services.ai import (
    AiMemoryService,
    ArthlyAiEngine,
    MlIntelligenceService,
    check_ai_rate_limit,
)
from app.services.notification_service import check_unusual_spending, evaluate_budgets_for_user

router = APIRouter(prefix="/ai", tags=["Arthly AI Assistant"])


class AiCategorizeRequest(BaseModel):
    description: str
    transaction_type: str = "EXPENSE"


@router.post("/chat", response_model=AiChatResponse)
def ai_chat(
    payload: AiChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Internal Arthly AI conversational endpoint scoped strictly to the authenticated user."""
    check_ai_rate_limit(current_user.id)
    return ArthlyAiEngine.process_chat(
        db=db,
        user=current_user,
        message_text=payload.message,
        conversation_id=payload.conversation_id,
        language=payload.language,
        source=payload.source,
        auto_execute=payload.auto_execute,
    )


@router.post("/voice/parse", response_model=AiChatResponse)
def ai_voice_parse(
    payload: AiChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Process transcribed speech (Gujarati, Hindi, English) through internal Arthly AI."""
    check_ai_rate_limit(current_user.id)
    return ArthlyAiEngine.process_chat(
        db=db,
        user=current_user,
        message_text=payload.message,
        conversation_id=payload.conversation_id,
        language=payload.language,
        source="voice",
        auto_execute=payload.auto_execute,
    )


@router.post("/expense/parse", response_model=AiTransactionDraftOut)
def ai_parse_expense(
    payload: AiExpenseParseRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Extract structured expense/income details into an editable draft with idempotency key."""
    check_ai_rate_limit(current_user.id)
    draft, _warnings = ArthlyAiEngine.parse_expense_or_income(
        db=db,
        user=current_user,
        raw_text=payload.text,
        language=payload.language,
        idempotency_key=payload.idempotency_key,
    )
    db.commit()
    return draft


@router.post("/expense/confirm", response_model=AiExpenseConfirmResponse, status_code=status.HTTP_201_CREATED)
def ai_confirm_expense(
    payload: AiExpenseConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Confirm and save an AI-extracted transaction via existing validation & budget alerts."""
    idem = payload.idempotency_key or payload.draft_id or str(uuid.uuid4())
    existing_draft = None
    if payload.draft_id:
        existing_draft = (
            db.query(AiActionDraft)
            .filter(AiActionDraft.id == payload.draft_id, AiActionDraft.user_id == current_user.id)
            .first()
        )
    if not existing_draft and payload.idempotency_key:
        existing_draft = (
            db.query(AiActionDraft)
            .filter(AiActionDraft.user_id == current_user.id, AiActionDraft.idempotency_key == payload.idempotency_key)
            .first()
        )

    # Idempotency guard against retries / double taps
    if existing_draft and existing_draft.status == "CONFIRMED" and existing_draft.created_transaction_id:
        existing_tx = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(Transaction.id == existing_draft.created_transaction_id, Transaction.user_id == current_user.id)
            .first()
        )
        if existing_tx:
            return AiExpenseConfirmResponse(
                status="CONFIRMED",
                already_confirmed=True,
                transaction_id=existing_tx.id,
                transaction_type=existing_tx.transaction_type,
                title=existing_tx.title,
                amount=float(existing_tx.amount),
                category_name=existing_tx.category.name if existing_tx.category else (payload.category_name or "Other"),
                transaction_date=existing_tx.transaction_date,
                message="Transaction was already saved earlier.",
            )

    # Resolve category strictly belonging to current_user
    category = None
    if payload.category_id:
        category = (
            db.query(Category)
            .filter(Category.id == payload.category_id, Category.user_id == current_user.id)
            .first()
        )
    if not category and payload.category_name:
        category = (
            db.query(Category)
            .filter(
                Category.user_id == current_user.id,
                Category.type == payload.transaction_type,
                Category.name.ilike(payload.category_name.strip()),
            )
            .first()
        )
    if not category:
        fallback_name = "Other Income" if payload.transaction_type == "INCOME" else "Other"
        category = (
            db.query(Category)
            .filter(
                Category.user_id == current_user.id,
                Category.type == payload.transaction_type,
                Category.name == fallback_name,
            )
            .first()
        )
    if not category:
        category = (
            db.query(Category)
            .filter(Category.user_id == current_user.id, Category.type == payload.transaction_type)
            .first()
        )
    if not category:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No matching category found for your account.",
        )

    tx = Transaction(
        user_id=current_user.id,
        transaction_type=payload.transaction_type,
        title=payload.title.strip(),
        amount=Decimal(str(round(payload.amount, 2))),
        category_id=category.id,
        payment_mode=payload.payment_mode or "Cash",
        transaction_date=payload.transaction_date,
        notes=payload.notes,
        source=payload.source or "AI_ASSISTANT",
    )
    db.add(tx)
    db.flush()

    if existing_draft:
        existing_draft.status = "CONFIRMED"
        existing_draft.created_transaction_id = tx.id
        # Update embedded draft payload in chat history message if attached
        if existing_draft.message_id:
            msg_row = (
                db.query(AiMessage)
                .filter(
                    AiMessage.conversation_id.isnot(None),
                    AiMessage.user_id == current_user.id,
                )
                .order_by(AiMessage.created_at.desc())
                .limit(20)
                .all()
            )
            for m in msg_row:
                sp = m.structured_payload or {}
                ad = sp.get("action_draft")
                if ad and ad.get("draft_id") == existing_draft.id:
                    ad["status"] = "CONFIRMED"
                    ad["created_transaction_id"] = tx.id
                    m.structured_payload = {**sp, "action_draft": ad}
                    break
    else:
        db.add(
            AiActionDraft(
                user_id=current_user.id,
                draft_payload=payload.model_dump(mode="json"),
                idempotency_key=idem,
                status="CONFIRMED",
                created_transaction_id=tx.id,
            )
        )

    # Record per-user learning feedback if original_text or predicted category exists
    orig_text = payload.original_text or (
        existing_draft.draft_payload.get("original_text") if existing_draft else None
    ) or payload.title
    pred_cat = (
        existing_draft.draft_payload.get("predicted_category") if existing_draft else category.name
    ) or category.name
    AiMemoryService.record_category_feedback(
        db=db,
        user_id=current_user.id,
        input_text=orig_text,
        predicted_category=pred_cat,
        corrected_category=category.name,
        transaction_type=payload.transaction_type,
    )

    if tx.transaction_type == "EXPENSE":
        evaluate_budgets_for_user(db, current_user.id, tx.transaction_date.month, tx.transaction_date.year)
        check_unusual_spending(db, tx)

    db.commit()
    MlIntelligenceService.invalidate_cache(current_user.id)

    sym = current_user.settings.currency_symbol if current_user.settings else "₹"
    amt_val = float(tx.amount)
    amt_str = f"{sym}{int(amt_val):,}" if amt_val.is_integer() else f"{sym}{amt_val:,.2f}"
    kind_label = "Income" if tx.transaction_type == "INCOME" else "Expense"
    return AiExpenseConfirmResponse(
        status="CONFIRMED",
        already_confirmed=False,
        transaction_id=tx.id,
        transaction_type=tx.transaction_type,
        title=tx.title,
        amount=amt_val,
        category_name=category.name,
        transaction_date=tx.transaction_date,
        message=f"Done! {amt_str} {category.name} {kind_label} successfully added.",
    )


@router.post("/expense/cancel/{draft_id}")
def ai_cancel_draft(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    draft = (
        db.query(AiActionDraft)
        .filter(AiActionDraft.id == draft_id, AiActionDraft.user_id == current_user.id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Draft not found.")
    if draft.status == "PENDING":
        draft.status = "CANCELLED"
        db.commit()
    return {"status": draft.status, "draft_id": draft.id}


@router.post("/action/confirm/{draft_id}")
def ai_confirm_action_draft(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Confirm non-create action drafts such as explicit transaction deletion."""
    draft = (
        db.query(AiActionDraft)
        .filter(AiActionDraft.id == draft_id, AiActionDraft.user_id == current_user.id)
        .first()
    )
    if not draft:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Action draft not found.")
    if draft.status == "CONFIRMED":
        return {"status": "CONFIRMED", "already_confirmed": True, "message": "Action was already completed."}
    if draft.status != "PENDING":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Action draft was cancelled.")

    payload = draft.draft_payload or {}
    if payload.get("action_kind") != "DELETE_TRANSACTION":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported action draft kind.")

    tx_id = payload.get("target_transaction_id")
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == tx_id, Transaction.user_id == current_user.id)
        .first()
    )
    if not tx:
        draft.status = "CANCELLED"
        db.commit()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target transaction no longer exists.")

    tx_title = tx.title
    tx_amt = float(tx.amount)
    db.delete(tx)
    draft.status = "CONFIRMED"
    db.commit()
    MlIntelligenceService.invalidate_cache(current_user.id)
    sym = current_user.settings.currency_symbol if current_user.settings else "₹"
    return {
        "status": "CONFIRMED",
        "already_confirmed": False,
        "message": f"Deleted transaction '{tx_title}' ({sym}{tx_amt:,.2f}).",
    }


@router.post("/action/undo/{draft_id}")
def ai_undo_confirmed_transaction(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Undo a recently auto-saved AI transaction belonging to current_user."""
    draft = (
        db.query(AiActionDraft)
        .filter(AiActionDraft.id == draft_id, AiActionDraft.user_id == current_user.id)
        .first()
    )
    if not draft or not draft.created_transaction_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved AI transaction not found.")
    tx = (
        db.query(Transaction)
        .filter(Transaction.id == draft.created_transaction_id, Transaction.user_id == current_user.id)
        .first()
    )
    if tx:
        db.delete(tx)
    draft.status = "CANCELLED"
    db.commit()
    MlIntelligenceService.invalidate_cache(current_user.id)
    return {"status": "CANCELLED", "message": "Transaction undone and removed."}


@router.get("/history", response_model=AiHistoryResponse)
def ai_history(
    conversation_id: str | None = Query(default=None),
    limit: int = Query(default=40, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    convs = (
        db.query(AiConversation)
        .filter(AiConversation.user_id == current_user.id)
        .order_by(AiConversation.updated_at.desc())
        .limit(20)
        .all()
    )
    conv_list = [
        {"id": c.id, "title": c.title, "updated_at": c.updated_at.isoformat()}
        for c in convs
    ]

    target_conv_id = conversation_id or (convs[0].id if convs else None)
    if not target_conv_id:
        return AiHistoryResponse(conversations=[], messages=[], total_messages=0)

    # Enforce ownership
    owned = next((c for c in convs if c.id == target_conv_id), None)
    if not owned:
        owned = (
            db.query(AiConversation)
            .filter(AiConversation.id == target_conv_id, AiConversation.user_id == current_user.id)
            .first()
        )
    if not owned:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    q = db.query(AiMessage).filter(
        AiMessage.conversation_id == owned.id,
        AiMessage.user_id == current_user.id,
    )
    total = q.count()
    msgs = q.order_by(AiMessage.created_at.asc()).offset(offset).limit(limit).all()

    return AiHistoryResponse(
        conversation_id=owned.id,
        conversations=conv_list,
        total_messages=total,
        messages=[
            AiHistoryMessageOut(
                id=m.id,
                conversation_id=m.conversation_id,
                role=m.role,  # type: ignore[arg-type]
                content=m.content,
                language=m.language,
                intent=m.intent,
                structured_payload=m.structured_payload,
                feedback=m.feedback,
                created_at=m.created_at,
            )
            for m in msgs
        ],
    )


@router.delete("/history")
def ai_clear_history(
    conversation_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if conversation_id:
        conv = (
            db.query(AiConversation)
            .filter(AiConversation.id == conversation_id, AiConversation.user_id == current_user.id)
            .first()
        )
        if not conv:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
        db.delete(conv)
        db.commit()
        return {"message": "Conversation deleted."}

    db.query(AiConversation).filter(AiConversation.user_id == current_user.id).delete()
    db.commit()
    return {"message": "All AI conversation history cleared."}


@router.get("/insights", response_model=AiInsightsResponse)
def ai_insights(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sym = current_user.settings.currency_symbol if current_user.settings else "₹"
    return MlIntelligenceService.build_proactive_insights(db, current_user.id, sym=sym)


@router.get("/memory", response_model=list[AiMemoryOut])
def ai_list_memory(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = AiMemoryService.list_memories(db, current_user.id)
    return [
        AiMemoryOut(
            id=r.id,
            memory_key=r.memory_key,
            memory_value=r.memory_value,
            category=r.category,
            source=r.source,
            confidence=float(r.confidence),
            updated_at=r.updated_at,
        )
        for r in rows
    ]


@router.put("/memory", response_model=AiMemoryOut)
def ai_upsert_memory(
    payload: AiMemoryUpsertRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mem = AiMemoryService.upsert_memory(
        db=db,
        user_id=current_user.id,
        memory_key=payload.memory_key,
        memory_value=payload.memory_value,
        category=payload.category,
        source="USER_EDIT",
    )
    db.commit()
    return AiMemoryOut(
        id=mem.id,
        memory_key=mem.memory_key,
        memory_value=mem.memory_value,
        category=mem.category,
        source=mem.source,
        confidence=float(mem.confidence),
        updated_at=mem.updated_at,
    )


@router.put("/memory/{memory_id}", response_model=AiMemoryOut)
def ai_edit_memory(
    memory_id: str,
    payload: AiMemoryEditRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mem = (
        db.query(AiUserMemory)
        .filter(AiUserMemory.id == memory_id, AiUserMemory.user_id == current_user.id)
        .first()
    )
    if not mem:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Memory item not found.")
    mem.memory_value = payload.memory_value.strip()
    if payload.category:
        mem.category = payload.category
    mem.source = "USER_EDIT"
    db.commit()
    db.refresh(mem)
    return AiMemoryOut(
        id=mem.id,
        memory_key=mem.memory_key,
        memory_value=mem.memory_value,
        category=mem.category,
        source=mem.source,
        confidence=float(mem.confidence),
        updated_at=mem.updated_at,
    )


@router.delete("/memory/{memory_id}")
def ai_delete_memory(
    memory_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mem = (
        db.query(AiUserMemory)
        .filter(AiUserMemory.id == memory_id, AiUserMemory.user_id == current_user.id)
        .first()
    )
    if not mem:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Memory item not found.")
    db.delete(mem)
    db.commit()
    return {"message": "AI memory deleted."}


@router.delete("/memory")
def ai_clear_all_memory(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(AiUserMemory).filter(AiUserMemory.user_id == current_user.id).delete()
    db.commit()
    return {"message": "All AI memories cleared."}


@router.post("/feedback")
def ai_message_feedback(
    payload: AiFeedbackRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = (
        db.query(AiMessage)
        .filter(AiMessage.id == payload.message_id, AiMessage.user_id == current_user.id)
        .first()
    )
    if not msg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    msg.feedback = payload.feedback
    db.commit()
    return {"status": "ok", "message_id": msg.id, "feedback": msg.feedback}


@router.post("/categorize")
def ai_suggest_category(
    payload: AiCategorizeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Smart expense categorization endpoint for interactive forms."""
    check_ai_rate_limit(current_user.id)
    tx_type = "INCOME" if str(payload.transaction_type).upper() == "INCOME" else "EXPENSE"
    return MlIntelligenceService.predict_category(
        db=db,
        user_id=current_user.id,
        description=payload.description,
        transaction_type=tx_type,
    )
