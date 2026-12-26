from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.ai_chat import AIConversation, AIMessage
from app.models.user import User
from app.schemas.ai_chat import (
    AIConversationCreate,
    AIConversationDetailOut,
    AIConversationOut,
    AIMessageCreate,
    AIMessageOut,
    AIMessageSendResponse,
)
from app.services.arthly_ai import (
    LIMIT_REACHED_MESSAGE,
    MAX_CONVERSATIONS_PER_USER,
    MAX_USER_MESSAGES_PER_CONVERSATION,
    ArthlyAIService,
)
from app.services.groq_ai import enhance_reply_with_groq

router = APIRouter(prefix="/ai", tags=["Arthly AI Assistant"])


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _trim_title(text: str) -> str:
    clean = " ".join(text.strip().split())
    if not clean:
        return "New Chat"
    return clean[:57] + "..." if len(clean) > 60 else clean


def _to_conv_out(conv: AIConversation, preview: str | None = None) -> AIConversationOut:
    count = int(conv.user_message_count or 0)
    remaining = max(0, MAX_USER_MESSAGES_PER_CONVERSATION - count)
    return AIConversationOut(
        id=conv.id,
        title=conv.title,
        language=conv.language or "en",
        user_message_count=count,
        max_user_messages=MAX_USER_MESSAGES_PER_CONVERSATION,
        remaining_questions=remaining,
        limit_reached=count >= MAX_USER_MESSAGES_PER_CONVERSATION,
        last_message_preview=preview,
        created_at=conv.created_at,
        last_activity_at=conv.last_activity_at,
    )


def _enforce_conversation_limit(db: Session, user_id: str, protect_id: str | None = None) -> None:
    """Keep strictly the latest 10 conversations ordered by last_activity_at DESC."""
    convs = (
        db.query(AIConversation.id)
        .filter(AIConversation.user_id == user_id)
        .order_by(AIConversation.last_activity_at.desc(), AIConversation.created_at.desc())
        .all()
    )
    if len(convs) <= MAX_CONVERSATIONS_PER_USER:
        return

    ids = [row.id for row in convs]
    # Keep the latest MAX_CONVERSATIONS_PER_USER; never accidentally drop protect_id
    keep_ids = set(ids[:MAX_CONVERSATIONS_PER_USER])
    if protect_id and protect_id not in keep_ids:
        # Remove the oldest non-protected ID instead
        for cid in reversed(ids[:MAX_CONVERSATIONS_PER_USER]):
            if cid != protect_id:
                keep_ids.remove(cid)
                keep_ids.add(protect_id)
                break

    to_delete = [cid for cid in ids if cid not in keep_ids]
    if to_delete:
        db.query(AIMessage).filter(AIMessage.conversation_id.in_(to_delete)).delete(synchronize_session=False)
        db.query(AIConversation).filter(AIConversation.id.in_(to_delete)).delete(synchronize_session=False)
        db.flush()


@router.get("/conversations", response_model=list[AIConversationOut])
def list_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return the latest 10 conversations ordered descending by last activity."""
    convs = (
        db.query(AIConversation)
        .filter(AIConversation.user_id == current_user.id)
        .order_by(AIConversation.last_activity_at.desc(), AIConversation.created_at.desc())
        .limit(MAX_CONVERSATIONS_PER_USER)
        .all()
    )
    if not convs:
        return []

    conv_ids = [c.id for c in convs]
    # Batch fetch latest message preview per conversation in a single query
    msgs = (
        db.query(AIMessage.conversation_id, AIMessage.content, AIMessage.created_at)
        .filter(AIMessage.conversation_id.in_(conv_ids))
        .order_by(AIMessage.created_at.desc())
        .all()
    )
    previews: dict[str, str] = {}
    for cid, content, _created in msgs:
        if cid not in previews and content:
            flat = " ".join(content.split())
            previews[cid] = flat[:90] + "..." if len(flat) > 90 else flat

    return [_to_conv_out(c, previews.get(c.id)) for c in convs]


@router.post("/conversations", response_model=AIConversationOut, status_code=status.HTTP_201_CREATED)
def create_conversation(
    payload: AIConversationCreate | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a fresh conversation defaulting to English and keep only the latest 10."""
    now = _utcnow()
    lang = "en"
    if payload and payload.language in ("en", "gu", "hi"):
        lang = payload.language
    title = payload.title.strip() if (payload and payload.title and payload.title.strip()) else "New Chat"

    conv = AIConversation(
        user_id=current_user.id,
        title=title[:160],
        language=lang,
        user_message_count=0,
        created_at=now,
        last_activity_at=now,
    )
    db.add(conv)
    db.flush()

    _enforce_conversation_limit(db, current_user.id, protect_id=conv.id)
    db.commit()
    db.refresh(conv)
    return _to_conv_out(conv)


@router.get("/conversations/{conversation_id}", response_model=AIConversationDetailOut)
def get_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Fetch a single conversation and all its messages."""
    conv = (
        db.query(AIConversation)
        .filter(AIConversation.id == conversation_id, AIConversation.user_id == current_user.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    messages = (
        db.query(AIMessage)
        .filter(AIMessage.conversation_id == conv.id, AIMessage.user_id == current_user.id)
        .order_by(AIMessage.created_at.asc())
        .all()
    )
    preview = None
    if messages:
        flat = " ".join(messages[-1].content.split())
        preview = flat[:90] + "..." if len(flat) > 90 else flat

    base = _to_conv_out(conv, preview)
    return AIConversationDetailOut(
        **base.model_dump(),
        messages=[AIMessageOut.model_validate(m) for m in messages],
    )


@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete an individual conversation and its messages."""
    conv = (
        db.query(AIConversation)
        .filter(AIConversation.id == conversation_id, AIConversation.user_id == current_user.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    db.delete(conv)
    db.commit()
    return {"message": "Conversation deleted.", "deleted_id": conversation_id}


@router.post("/conversations/{conversation_id}/messages", response_model=AIMessageSendResponse)
def send_message(
    conversation_id: str,
    payload: AIMessageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Send a user message (max 15 user questions per conversation) and receive SQL-backed AI reply."""
    conv = (
        db.query(AIConversation)
        .filter(AIConversation.id == conversation_id, AIConversation.user_id == current_user.id)
        .first()
    )
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")

    # Enforce backend 15 user-question limit strictly
    if int(conv.user_message_count or 0) >= MAX_USER_MESSAGES_PER_CONVERSATION:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=LIMIT_REACHED_MESSAGE,
        )

    text = payload.content.strip()
    if not text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Message cannot be empty.")

    currency_symbol = (
        current_user.settings.currency_symbol
        if current_user.settings and current_user.settings.currency_symbol
        else "₹"
    )
    explicit_lang = payload.language if payload.language in ("en", "gu", "hi") else None

    ai_result = ArthlyAIService.answer_question(
        db=db,
        user_id=current_user.id,
        question=text,
        conversation_lang=conv.language or "en",
        explicit_lang=explicit_lang,
        currency_symbol=currency_symbol,
    )
    resolved_lang = ai_result["language"]
    ai_meta = dict(ai_result.get("metadata") or {})
    final_content = ai_result["content"]

    # Optional Groq natural-language enhancement grounded strictly in SQL-verified figures
    if ai_result["intent"] not in ("add_transaction", "unsupported"):
        recent_rows = (
            db.query(AIMessage.role, AIMessage.content)
            .filter(AIMessage.conversation_id == conv.id, AIMessage.user_id == current_user.id)
            .order_by(AIMessage.created_at.desc())
            .limit(4)
            .all()
        )
        recent_history = [{"role": r, "content": c} for r, c in reversed(recent_rows)]
        groq_text, groq_model = enhance_reply_with_groq(
            question=text,
            base_reply=final_content,
            intent=ai_result["intent"],
            language=resolved_lang,
            metadata=ai_meta,
            currency_symbol=currency_symbol,
            recent_history=recent_history,
        )
        if groq_text:
            final_content = groq_text
            ai_meta["ai_engine"] = "groq"
            ai_meta["ai_model"] = groq_model
        else:
            ai_meta["ai_engine"] = "sql-local"
    else:
        ai_meta["ai_engine"] = "sql-local"

    now = _utcnow()
    # Store user message
    user_msg = AIMessage(
        conversation_id=conv.id,
        user_id=current_user.id,
        role="user",
        content=text,
        language=resolved_lang,
        intent=ai_result["intent"],
        created_at=now,
    )
    db.add(user_msg)
    db.flush()

    # Store assistant message slightly after for deterministic ordering
    assistant_time = max(_utcnow(), now + timedelta(milliseconds=1))
    assistant_msg = AIMessage(
        conversation_id=conv.id,
        user_id=current_user.id,
        role="assistant",
        content=final_content,
        language=resolved_lang,
        intent=ai_result["intent"],
        metadata_json=ai_meta,
        created_at=assistant_time,
    )
    db.add(assistant_msg)

    # Update conversation counters, title (on first user message), language, and activity timestamp
    if conv.user_message_count == 0 or conv.title == "New Chat":
        conv.title = _trim_title(text)
    conv.user_message_count = int(conv.user_message_count or 0) + 1
    conv.language = resolved_lang
    conv.last_activity_at = assistant_msg.created_at

    _enforce_conversation_limit(db, current_user.id, protect_id=conv.id)
    db.commit()
    db.refresh(conv)
    db.refresh(user_msg)
    db.refresh(assistant_msg)

    limit_reached = conv.user_message_count >= MAX_USER_MESSAGES_PER_CONVERSATION
    remaining = max(0, MAX_USER_MESSAGES_PER_CONVERSATION - conv.user_message_count)

    return AIMessageSendResponse(
        conversation=_to_conv_out(conv, " ".join(assistant_msg.content.split())[:90]),
        user_message=AIMessageOut.model_validate(user_msg),
        assistant_message=AIMessageOut.model_validate(assistant_msg),
        limit_reached=limit_reached,
        remaining_questions=remaining,
        limit_message=LIMIT_REACHED_MESSAGE if limit_reached else None,
    )
