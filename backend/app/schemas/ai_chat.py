from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class AIConversationCreate(BaseModel):
    title: str | None = Field(default=None, max_length=160)
    language: Literal["en", "gu", "hi", "auto"] = "en"


class AIMessageCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)
    language: Literal["en", "gu", "hi", "auto"] | None = None


class AIMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str
    role: Literal["user", "assistant"]
    content: str
    language: str
    intent: str | None = None
    metadata_json: dict[str, Any] | None = None
    created_at: datetime


class AIConversationOut(BaseModel):
    id: str
    title: str
    language: str
    user_message_count: int
    max_user_messages: int = 15
    remaining_questions: int
    limit_reached: bool
    last_message_preview: str | None = None
    created_at: datetime
    last_activity_at: datetime


class AIConversationDetailOut(AIConversationOut):
    messages: list[AIMessageOut] = []


class AIMessageSendResponse(BaseModel):
    conversation: AIConversationOut
    user_message: AIMessageOut
    assistant_message: AIMessageOut
    limit_reached: bool
    remaining_questions: int
    limit_message: str | None = None
