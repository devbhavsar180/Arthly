from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

PaymentStatus = Literal["INITIATED", "SUCCESS", "FAILED", "CANCELLED", "PENDING", "UNKNOWN"]
VerificationStatus = Literal[
    "UNVERIFIED_CALLBACK", "SCREENSHOT_REVIEWED", "BANK_VERIFIED", "NEEDS_REVIEW"
]
DetectionSource = Literal["UPI_INTENT", "SCREENSHOT_IMPORT", "MANUAL_ENTRY"]


class ParseQrRequest(BaseModel):
    qr_data: str = Field(..., min_length=4, max_length=2048)


class ParsedQrResponse(BaseModel):
    is_valid_upi: bool
    qr_type: Literal["STATIC", "DYNAMIC", "INVALID"]
    merchant_name: str | None = None
    merchant_upi_id: str | None = None
    merchant_code: str | None = None
    amount: float | None = None
    currency: str = "INR"
    transaction_note: str | None = None
    reference_id: str | None = None
    is_likely_personal_vpa: bool = False
    warning: str | None = None
    suggested_category_id: str | None = None
    suggested_category_name: str | None = None
    category_confidence: float = 0.0
    category_reason: str | None = None


class PrepareIntentRequest(BaseModel):
    merchant_name: str | None = Field(default=None, max_length=160)
    merchant_upi_id: str = Field(..., min_length=3, max_length=160)
    merchant_code: str | None = Field(default=None, max_length=16)
    amount: Decimal = Field(..., gt=Decimal("0"), le=Decimal("10000000"), decimal_places=2)
    currency: str = Field(default="INR", max_length=8)
    transaction_note: str | None = Field(default=None, max_length=120)
    payment_method: str = Field(default="Google Pay", max_length=48)
    idempotency_key: str | None = Field(default=None, max_length=64)
    raw_qr: str | None = Field(default=None, max_length=2048)


class PrepareIntentResponse(BaseModel):
    upi_transaction_id: str
    upi_uri: str
    upi_uri_no_amount: str | None = None
    transaction_reference: str
    idempotency_key: str
    payment_status: PaymentStatus
    verification_status: VerificationStatus
    is_likely_personal_vpa: bool = False
    warning: str | None = None
    suggested_category_id: str | None = None
    suggested_category_name: str | None = None
    category_confidence: float = 0.0


class UpiCallbackRequest(BaseModel):
    upi_transaction_id: str = Field(..., min_length=1, max_length=36)
    raw_response: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, max_length=32)
    txn_id: str | None = Field(default=None, max_length=128)
    txn_ref: str | None = Field(default=None, max_length=128)
    approval_ref_no: str | None = Field(default=None, max_length=64)
    response_code: str | None = Field(default=None, max_length=32)
    payment_method: str | None = Field(default=None, max_length=48)


class DetectCategoryRequest(BaseModel):
    merchant_name: str | None = Field(default=None, max_length=160)
    merchant_upi_id: str | None = Field(default=None, max_length=160)
    merchant_code: str | None = Field(default=None, max_length=16)
    note: str | None = Field(default=None, max_length=300)


class DetectCategoryResponse(BaseModel):
    category_id: str | None = None
    category_name: str
    confidence_score: float
    reason: str
    needs_confirmation: bool


class ConfirmExpenseRequest(BaseModel):
    upi_transaction_id: str = Field(..., min_length=1, max_length=36)
    merchant_name: str = Field(..., min_length=1, max_length=160)
    amount: Decimal = Field(..., gt=Decimal("0"), le=Decimal("10000000"), decimal_places=2)
    category_id: str = Field(..., min_length=1, max_length=36)
    transaction_date: date | None = None
    payment_method: str = Field(default="UPI", max_length=48)
    transaction_reference: str | None = Field(default=None, max_length=128)
    notes: str | None = Field(default=None, max_length=500)
    learn_mapping: bool = True
    acknowledge_unverified: bool = True


class VerifyTransactionRequest(BaseModel):
    upi_transaction_id: str = Field(..., min_length=1, max_length=36)


class UpiTransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    merchant_name: str | None = None
    merchant_upi_id: str | None = None
    merchant_code: str | None = None
    amount: float | None = None
    currency: str = "INR"
    transaction_date: date
    transaction_reference: str | None = None
    upi_txn_id: str | None = None
    approval_ref_no: str | None = None
    response_code: str | None = None
    payment_method: str
    payment_status: PaymentStatus
    verification_status: VerificationStatus
    detection_source: DetectionSource
    category_id: str | None = None
    category_name: str | None = None
    confidence_score: float = 0.0
    existing_expense_id: str | None = None
    created_at: datetime
    updated_at: datetime


class PayTrackSummaryResponse(BaseModel):
    total_upi_expenses: float
    auto_categorized_count: int
    pending_verification_count: int
    failed_count: int
    recent_transactions: list[UpiTransactionOut]


class ConfirmExpenseResponse(BaseModel):
    upi_transaction: UpiTransactionOut
    expense_id: str
    expense_title: str
    category_name: str
    amount: float
    already_saved: bool = False
    mapping_learned: bool = False


class VerifyTransactionResponse(BaseModel):
    upi_transaction_id: str
    verification_status: VerificationStatus
    is_independently_verified: bool
    provider: str
    message: str
    next_steps: list[str]
