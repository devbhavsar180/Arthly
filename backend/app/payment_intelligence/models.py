import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_uuid() -> str:
    return str(uuid.uuid4())


class ArthlyUpiTransaction(Base):
    """Tracks UPI QR Pay & Track attempts, callbacks, imports, and expense links.

    Independent of existing `transactions` table; verified/confirmed expenses are
    written atomically to `transactions` (source='UPI_PAY_TRACK') and linked via
    `existing_expense_id`.
    """

    __tablename__ = "arthly_upi_transactions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    merchant_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    merchant_upi_id: Mapped[str | None] = mapped_column(String(160), nullable=True, index=True)
    merchant_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="INR")
    transaction_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    transaction_reference: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    upi_txn_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    approval_ref_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    response_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    payment_method: Mapped[str] = mapped_column(String(48), nullable=False, default="UPI")
    payment_status: Mapped[str] = mapped_column(
        String(24), nullable=False, default="INITIATED"
    )  # INITIATED | SUCCESS | FAILED | CANCELLED | PENDING | UNKNOWN
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="UNVERIFIED_CALLBACK"
    )  # UNVERIFIED_CALLBACK | SCREENSHOT_REVIEWED | BANK_VERIFIED | NEEDS_REVIEW
    detection_source: Mapped[str] = mapped_column(
        String(32), nullable=False, default="UPI_INTENT"
    )  # UPI_INTENT | SCREENSHOT_IMPORT | MANUAL_ENTRY
    category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    confidence_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.00"))
    existing_expense_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    idempotency_key: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    raw_response_sanitized: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    category = relationship("Category")
    events: Mapped[list["ArthlyPaymentEvent"]] = relationship(
        "ArthlyPaymentEvent", back_populates="transaction", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint(
            "payment_status IN ('INITIATED', 'SUCCESS', 'FAILED', 'CANCELLED', 'PENDING', 'UNKNOWN')",
            name="ck_upi_tx_payment_status",
        ),
        CheckConstraint(
            "verification_status IN ('UNVERIFIED_CALLBACK', 'SCREENSHOT_REVIEWED', 'BANK_VERIFIED', 'NEEDS_REVIEW')",
            name="ck_upi_tx_verification_status",
        ),
        Index("ix_upi_tx_user_created", "user_id", "created_at"),
        Index("ix_upi_tx_user_status", "user_id", "payment_status"),
        Index("ix_upi_tx_user_verif", "user_id", "verification_status"),
        Index("ix_upi_tx_user_ref", "user_id", "transaction_reference"),
    )


class ArthlyMerchantMapping(Base):
    """Per-user learned merchant/UPI ID -> category mapping (local, private)."""

    __tablename__ = "arthly_merchant_mapping"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    merchant_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    merchant_upi_id: Mapped[str | None] = mapped_column(String(160), nullable=True, index=True)
    category_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="CASCADE"), nullable=False
    )
    usage_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    category = relationship("Category")

    __table_args__ = (
        UniqueConstraint("user_id", "merchant_upi_id", name="uq_merchant_map_user_upi"),
        Index("ix_merchant_map_user_name", "user_id", "merchant_name"),
    )


class ArthlyPaymentEvent(Base):
    """Audit trail of Pay & Track state transitions (no PINs, passwords, or raw secrets)."""

    __tablename__ = "arthly_payment_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    transaction_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("arthly_upi_transactions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    event_type: Mapped[str] = mapped_column(String(48), nullable=False)
    payment_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    verification_status: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    event_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    transaction: Mapped["ArthlyUpiTransaction"] = relationship(
        "ArthlyUpiTransaction", back_populates="events"
    )

    __table_args__ = (
        Index("ix_payment_events_tx_time", "transaction_id", "event_timestamp"),
    )
