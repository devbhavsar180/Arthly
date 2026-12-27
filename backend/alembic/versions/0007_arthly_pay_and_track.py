"""Add Arthly Pay & Track isolated tables (additive only, zero existing schema changes).

Revision ID: 0007_arthly_pay_and_track
Revises: 0006_notifications_delivery_tts
Create Date: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0007_arthly_pay_and_track"
down_revision = "0006_notifications_delivery_tts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing = set(inspector.get_table_names())

    if "arthly_upi_transactions" not in existing:
        op.create_table(
            "arthly_upi_transactions",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("merchant_name", sa.String(160), nullable=True),
            sa.Column("merchant_upi_id", sa.String(160), nullable=True),
            sa.Column("merchant_code", sa.String(16), nullable=True),
            sa.Column("amount", sa.Numeric(14, 2), nullable=True),
            sa.Column("currency", sa.String(8), nullable=False, server_default="INR"),
            sa.Column("transaction_date", sa.Date(), nullable=False),
            sa.Column("transaction_reference", sa.String(128), nullable=True),
            sa.Column("upi_txn_id", sa.String(128), nullable=True),
            sa.Column("approval_ref_no", sa.String(64), nullable=True),
            sa.Column("response_code", sa.String(32), nullable=True),
            sa.Column("payment_method", sa.String(48), nullable=False, server_default="UPI"),
            sa.Column("payment_status", sa.String(24), nullable=False, server_default="INITIATED"),
            sa.Column("verification_status", sa.String(32), nullable=False, server_default="UNVERIFIED_CALLBACK"),
            sa.Column("detection_source", sa.String(32), nullable=False, server_default="UPI_INTENT"),
            sa.Column("category_id", sa.String(36), sa.ForeignKey("categories.id", ondelete="SET NULL"), nullable=True),
            sa.Column("confidence_score", sa.Numeric(5, 2), nullable=False, server_default="0.00"),
            sa.Column("existing_expense_id", sa.String(36), sa.ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True),
            sa.Column("idempotency_key", sa.String(64), nullable=False),
            sa.Column("raw_response_sanitized", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("idempotency_key", name="uq_upi_tx_idempotency"),
            sa.CheckConstraint(
                "payment_status IN ('INITIATED', 'SUCCESS', 'FAILED', 'CANCELLED', 'PENDING', 'UNKNOWN')",
                name="ck_upi_tx_payment_status",
            ),
            sa.CheckConstraint(
                "verification_status IN ('UNVERIFIED_CALLBACK', 'SCREENSHOT_REVIEWED', 'BANK_VERIFIED', 'NEEDS_REVIEW')",
                name="ck_upi_tx_verification_status",
            ),
        )
        op.create_index("ix_upi_tx_user_id", "arthly_upi_transactions", ["user_id"])
        op.create_index("ix_upi_tx_merchant_upi_id", "arthly_upi_transactions", ["merchant_upi_id"])
        op.create_index("ix_upi_tx_transaction_date", "arthly_upi_transactions", ["transaction_date"])
        op.create_index("ix_upi_tx_transaction_reference", "arthly_upi_transactions", ["transaction_reference"])
        op.create_index("ix_upi_tx_existing_expense_id", "arthly_upi_transactions", ["existing_expense_id"])
        op.create_index("ix_upi_tx_user_created", "arthly_upi_transactions", ["user_id", "created_at"])
        op.create_index("ix_upi_tx_user_status", "arthly_upi_transactions", ["user_id", "payment_status"])
        op.create_index("ix_upi_tx_user_verif", "arthly_upi_transactions", ["user_id", "verification_status"])
        op.create_index("ix_upi_tx_user_ref", "arthly_upi_transactions", ["user_id", "transaction_reference"])

    if "arthly_merchant_mapping" not in existing:
        op.create_table(
            "arthly_merchant_mapping",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("merchant_name", sa.String(160), nullable=True),
            sa.Column("merchant_upi_id", sa.String(160), nullable=True),
            sa.Column("category_id", sa.String(36), sa.ForeignKey("categories.id", ondelete="CASCADE"), nullable=False),
            sa.Column("usage_count", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("user_id", "merchant_upi_id", name="uq_merchant_map_user_upi"),
        )
        op.create_index("ix_merchant_map_user_id", "arthly_merchant_mapping", ["user_id"])
        op.create_index("ix_merchant_map_user_upi", "arthly_merchant_mapping", ["merchant_upi_id"])
        op.create_index("ix_merchant_map_user_name", "arthly_merchant_mapping", ["user_id", "merchant_name"])

    if "arthly_payment_events" not in existing:
        op.create_table(
            "arthly_payment_events",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column(
                "transaction_id",
                sa.String(36),
                sa.ForeignKey("arthly_upi_transactions.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("event_type", sa.String(48), nullable=False),
            sa.Column("payment_status", sa.String(24), nullable=True),
            sa.Column("verification_status", sa.String(32), nullable=False),
            sa.Column("note", sa.String(255), nullable=True),
            sa.Column("event_timestamp", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_payment_events_user_id", "arthly_payment_events", ["user_id"])
        op.create_index("ix_payment_events_transaction_id", "arthly_payment_events", ["transaction_id"])
        op.create_index("ix_payment_events_tx_time", "arthly_payment_events", ["transaction_id", "event_timestamp"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing = set(inspector.get_table_names())
    if "arthly_payment_events" in existing:
        op.drop_table("arthly_payment_events")
    if "arthly_merchant_mapping" in existing:
        op.drop_table("arthly_merchant_mapping")
    if "arthly_upi_transactions" in existing:
        op.drop_table("arthly_upi_transactions")
