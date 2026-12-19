"""Add notification delivery tracking, transaction/bill alert toggles, and TTS preferences.

Revision ID: 0006_notifications_delivery_tts
Revises: 0005_reconcile_ai_schema
Create Date: 2026-12-19
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_notifications_delivery_tts"
down_revision: Union[str, None] = "0005_reconcile_ai_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _cols(inspector: sa.Inspector, table: str) -> set[str]:
    return {c["name"] for c in inspector.get_columns(table)}


def _indexes(inspector: sa.Inspector, table: str) -> set[str]:
    return {idx["name"] for idx in inspector.get_indexes(table)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    notif_cols = _cols(inspector, "notifications")
    with op.batch_alter_table("notifications") as batch_op:
        if "delivery_status" not in notif_cols:
            batch_op.add_column(
                sa.Column("delivery_status", sa.String(length=24), nullable=False, server_default="PENDING")
            )
        if "delivery_attempts" not in notif_cols:
            batch_op.add_column(
                sa.Column("delivery_attempts", sa.Integer(), nullable=False, server_default="0")
            )
        if "delivery_error" not in notif_cols:
            batch_op.add_column(sa.Column("delivery_error", sa.Text(), nullable=True))
        if "expo_ticket_id" not in notif_cols:
            batch_op.add_column(sa.Column("expo_ticket_id", sa.String(length=128), nullable=True))
        if "delivered_at" not in notif_cols:
            batch_op.add_column(sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True))

    notif_idx = _indexes(sa.inspect(bind), "notifications")
    if "ix_notifications_expo_ticket_id" not in notif_idx:
        op.create_index("ix_notifications_expo_ticket_id", "notifications", ["expo_ticket_id"])
    if "ix_notifications_user_created" not in notif_idx:
        op.create_index("ix_notifications_user_created", "notifications", ["user_id", "created_at"])

    pref_cols = _cols(sa.inspect(bind), "notification_preferences")
    with op.batch_alter_table("notification_preferences") as batch_op:
        if "transaction_alerts_enabled" not in pref_cols:
            batch_op.add_column(
                sa.Column("transaction_alerts_enabled", sa.Boolean(), nullable=False, server_default=sa.true())
            )
        if "bill_reminders_enabled" not in pref_cols:
            batch_op.add_column(
                sa.Column("bill_reminders_enabled", sa.Boolean(), nullable=False, server_default=sa.true())
            )
        if "tts_auto_speak" not in pref_cols:
            batch_op.add_column(
                sa.Column("tts_auto_speak", sa.Boolean(), nullable=False, server_default=sa.false())
            )
        if "tts_language" not in pref_cols:
            batch_op.add_column(
                sa.Column("tts_language", sa.String(length=10), nullable=False, server_default="en")
            )


def downgrade() -> None:
    with op.batch_alter_table("notification_preferences") as batch_op:
        batch_op.drop_column("tts_language")
        batch_op.drop_column("tts_auto_speak")
        batch_op.drop_column("bill_reminders_enabled")
        batch_op.drop_column("transaction_alerts_enabled")
    op.drop_index("ix_notifications_user_created", table_name="notifications")
    op.drop_index("ix_notifications_expo_ticket_id", table_name="notifications")
    with op.batch_alter_table("notifications") as batch_op:
        batch_op.drop_column("delivered_at")
        batch_op.drop_column("expo_ticket_id")
        batch_op.drop_column("delivery_error")
        batch_op.drop_column("delivery_attempts")
        batch_op.drop_column("delivery_status")
