import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from threading import Lock
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.ai_assistant import AiLearningFeedback, AiUserMemory

_RATE_LOCK = Lock()
_USER_REQUEST_WINDOWS: dict[str, deque[float]] = defaultdict(deque)


def check_ai_rate_limit(user_id: str) -> None:
    """Enforce per-user sliding-window rate limit for AI endpoints."""
    limit = max(5, get_settings().AI_RATE_LIMIT_PER_MINUTE)
    now = time.monotonic()
    with _RATE_LOCK:
        dq = _USER_REQUEST_WINDOWS[user_id]
        while dq and (now - dq[0]) > 60.0:
            dq.popleft()
        if len(dq) >= limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"AI rate limit reached ({limit} requests/min). Please wait a moment and try again.",
            )
        dq.append(now)


class AiMemoryService:
    """Per-user controllable AI memory and feedback learning storage."""

    @staticmethod
    def list_memories(db: Session, user_id: str) -> list[AiUserMemory]:
        return (
            db.query(AiUserMemory)
            .filter(AiUserMemory.user_id == user_id)
            .order_by(AiUserMemory.updated_at.desc())
            .all()
        )

    @staticmethod
    def upsert_memory(
        db: Session,
        user_id: str,
        memory_key: str,
        memory_value: str,
        category: Literal["PREFERENCE", "CATEGORY_RULE", "GOAL", "PATTERN"] = "PREFERENCE",
        source: Literal["AUTO", "USER_EDIT"] = "USER_EDIT",
        confidence: float = 1.0,
    ) -> AiUserMemory:
        clean_key = memory_key.strip().lower().replace(" ", "_")[:100]
        existing = (
            db.query(AiUserMemory)
            .filter(AiUserMemory.user_id == user_id, AiUserMemory.memory_key == clean_key)
            .first()
        )
        now = datetime.now(timezone.utc)
        if existing:
            existing.memory_value = memory_value.strip()[:500]
            existing.category = category
            existing.source = source
            existing.confidence = float(confidence)
            existing.updated_at = now
            db.flush()
            return existing

        mem = AiUserMemory(
            user_id=user_id,
            memory_key=clean_key,
            memory_value=memory_value.strip()[:500],
            category=category,
            source=source,
            confidence=float(confidence),
            updated_at=now,
        )
        db.add(mem)
        db.flush()
        return mem

    @staticmethod
    def get_memory_map(db: Session, user_id: str) -> dict[str, str]:
        rows = AiMemoryService.list_memories(db, user_id)
        return {r.memory_key: r.memory_value for r in rows}

    @staticmethod
    def record_category_feedback(
        db: Session,
        user_id: str,
        input_text: str,
        predicted_category: str,
        corrected_category: str,
        transaction_type: str = "EXPENSE",
    ) -> bool:
        """Persist user-specific category feedback and create a personal category rule."""
        clean_input = (input_text or "").strip()[:300]
        if not clean_input:
            return False

        fb = AiLearningFeedback(
            user_id=user_id,
            input_text=clean_input,
            predicted_category=predicted_category[:80],
            corrected_category=corrected_category[:80],
            transaction_type=transaction_type,
            confirmed=True,
        )
        db.add(fb)

        learned_rule = False
        if predicted_category.strip().lower() != corrected_category.strip().lower():
            # Create/update a concise per-user keyword memory rule from correction
            token_key = "_".join(clean_input.lower().split()[:4])[:60]
            if token_key:
                AiMemoryService.upsert_memory(
                    db=db,
                    user_id=user_id,
                    memory_key=f"category_rule:{token_key}",
                    memory_value=f"{clean_input[:80]} => {corrected_category}",
                    category="CATEGORY_RULE",
                    source="AUTO",
                    confidence=0.95,
                )
                learned_rule = True

        db.flush()
        return learned_rule
