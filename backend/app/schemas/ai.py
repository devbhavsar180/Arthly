from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class AiSummaryCard(BaseModel):
    label: str
    value: str
    subtext: str | None = None
    tone: Literal["neutral", "positive", "negative", "warning", "brand"] = "neutral"


class AiChartDatum(BaseModel):
    label: str
    value: float
    secondary_value: float | None = None
    color: str | None = None


class AiChartPayload(BaseModel):
    chart_type: Literal["pie", "bar", "line", "comparison"]
    title: str
    subtitle: str | None = None
    primary_label: str = "Amount"
    secondary_label: str | None = None
    data: list[AiChartDatum] = Field(default_factory=list)


class AiTablePayload(BaseModel):
    title: str
    headers: list[str]
    rows: list[list[str]]


class AiTransactionDraftOut(BaseModel):
    draft_id: str
    idempotency_key: str
    status: Literal["PENDING", "CONFIRMED", "CANCELLED"] = "PENDING"
    action_kind: Literal["CREATE_TRANSACTION", "DELETE_TRANSACTION"] = "CREATE_TRANSACTION"
    target_transaction_id: str | None = None
    transaction_type: Literal["INCOME", "EXPENSE"]
    title: str
    amount: float
    category_name: str
    category_id: str | None = None
    payment_mode: str = "UPI"
    transaction_date: date
    notes: str | None = None
    confidence: float = 0.85
    predicted_category: str | None = None
    ambiguities: list[str] = Field(default_factory=list)


class AiClientAction(BaseModel):
    action_type: Literal["NAVIGATE", "DOWNLOAD_REPORT"]
    label: str
    mobile_route: str | None = None
    web_route: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)
    report_format: Literal["pdf", "excel", "csv"] | None = None
    report_kind: Literal["summary", "expense", "income"] | None = None
    download_endpoint: str | None = None
    filename: str | None = None


class AiChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=1200)
    conversation_id: str | None = None
    language: Literal["auto", "en", "gu", "hi"] = "auto"
    source: Literal["text", "voice"] = "text"
    auto_execute: bool = False


class AiChatResponse(BaseModel):
    conversation_id: str
    message_id: str
    reply: str
    spoken_reply: str
    language: str = "en"
    intent: str
    cards: list[AiSummaryCard] = Field(default_factory=list)
    charts: list[AiChartPayload] = Field(default_factory=list)
    table: AiTablePayload | None = None
    action_draft: AiTransactionDraftOut | None = None
    client_action: AiClientAction | None = None
    suggestions: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    created_at: datetime


class AiExpenseParseRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)
    language: Literal["auto", "en", "gu", "hi"] = "auto"
    conversation_id: str | None = None
    idempotency_key: str | None = Field(default=None, max_length=120)


class AiExpenseConfirmRequest(BaseModel):
    draft_id: str | None = None
    idempotency_key: str | None = Field(default=None, max_length=120)
    transaction_type: Literal["INCOME", "EXPENSE"]
    title: str = Field(..., min_length=1, max_length=160)
    amount: float = Field(..., gt=0, le=999999999)
    category_id: str | None = None
    category_name: str | None = Field(default=None, max_length=80)
    payment_mode: str | None = Field(default="UPI", max_length=32)
    transaction_date: date
    notes: str | None = Field(default=None, max_length=500)
    source: str = Field(default="AI_ASSISTANT", max_length=24)
    original_text: str | None = Field(default=None, max_length=300)


class AiExpenseConfirmResponse(BaseModel):
    status: str
    already_confirmed: bool = False
    transaction_id: str
    transaction_type: str
    title: str
    amount: float
    category_name: str
    transaction_date: date
    message: str


class AiHistoryMessageOut(BaseModel):
    id: str
    conversation_id: str
    role: Literal["user", "assistant"]
    content: str
    language: str
    intent: str | None = None
    structured_payload: dict[str, Any] | None = None
    feedback: str | None = None
    created_at: datetime


class AiHistoryResponse(BaseModel):
    conversation_id: str | None = None
    conversations: list[dict[str, Any]] = Field(default_factory=list)
    messages: list[AiHistoryMessageOut] = Field(default_factory=list)
    total_messages: int = 0


class AiMemoryOut(BaseModel):
    id: str
    memory_key: str
    memory_value: str
    category: str
    source: str
    confidence: float
    updated_at: datetime


class AiMemoryUpsertRequest(BaseModel):
    memory_key: str = Field(..., min_length=1, max_length=80)
    memory_value: str = Field(..., min_length=1, max_length=500)
    category: Literal["PREFERENCE", "CATEGORY_RULE", "GOAL", "PATTERN"] = "PREFERENCE"


class AiMemoryEditRequest(BaseModel):
    memory_value: str = Field(..., min_length=1, max_length=500)
    category: Literal["PREFERENCE", "CATEGORY_RULE", "GOAL", "PATTERN"] | None = None


class AiInsightItem(BaseModel):
    id: str
    title: str
    description: str
    category: Literal["FORECAST", "SAVINGS", "ANOMALY", "RECURRING", "BUDGET", "GOAL"]
    severity: Literal["info", "warning", "positive"] = "info"
    metric: str | None = None
    is_estimate: bool = False


class AiInsightsResponse(BaseModel):
    generated_at: datetime
    predicted_month_spend: float | None = None
    current_month_spend: float
    current_month_income: float
    current_month_savings: float
    insights: list[AiInsightItem] = Field(default_factory=list)
    recurring_patterns: list[dict[str, Any]] = Field(default_factory=list)
    learned_categories_count: int = 0


class AiFeedbackRequest(BaseModel):
    message_id: str
    feedback: Literal["UP", "DOWN"]


class AiExpenseParseResponse(BaseModel):
    language: str
    drafts: list[AiTransactionDraftOut]
    warnings: list[str] = Field(default_factory=list)
    confirmation_prompt: str


class AiVoiceParseRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1200)
    language: Literal["auto", "en", "gu", "hi"] = "auto"
    conversation_id: str | None = Field(default=None, max_length=64)


class AiMemoryEditRequest(BaseModel):
    memory_value: str = Field(..., min_length=1, max_length=500)
    category: Literal["PREFERENCE", "CATEGORY_RULE", "GOAL", "PATTERN"] | None = None
