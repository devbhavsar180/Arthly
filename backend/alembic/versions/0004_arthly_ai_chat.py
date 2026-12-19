"""Arthly AI chat history, message limits, screenshot metadata, and query indexes.

Revision ID: 0004_arthly_ai_chat
Revises: 0003_arthly_platform_upgrade
Create Date: 2026-12-19
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_arthly_ai_chat"
down_revision: Union[str, None] = "0003_arthly_platform_upgrade"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. AI Conversations table (latest 10 kept per user, max 15 user messages each)
    op.create_table(
        "ai_conversations",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False, server_default="New Chat"),
        sa.Column("language", sa.String(length=8), nullable=False, server_default="en"),
        sa.Column("user_message_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_conversations_user_id", "ai_conversations", ["user_id"])
    op.create_index("ix_ai_conversations_last_activity_at", "ai_conversations", ["last_activity_at"])
    op.create_index("ix_ai_conv_user_activity", "ai_conversations", ["user_id", "last_activity_at"])

    # 2. AI Messages table
    op.create_table(
        "ai_messages",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "conversation_id",
            sa.String(length=36),
            sa.ForeignKey("ai_conversations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("language", sa.String(length=8), nullable=False, server_default="en"),
        sa.Column("intent", sa.String(length=64), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_messages_conversation_id", "ai_messages", ["conversation_id"])
    op.create_index("ix_ai_messages_user_id", "ai_messages", ["user_id"])
    op.create_index("ix_ai_messages_created_at", "ai_messages", ["created_at"])
    op.create_index("ix_ai_msg_conv_created", "ai_messages", ["conversation_id", "created_at"])

    # 3. Extend payment_screenshots safely with time, type, and payment_mode
    with op.batch_alter_table("payment_screenshots") as batch_op:
        batch_op.add_column(sa.Column("extracted_time", sa.String(length=32), nullable=True))
        batch_op.add_column(
            sa.Column("transaction_type", sa.String(length=16), nullable=False, server_default="EXPENSE")
        )
        batch_op.add_column(sa.Column("payment_mode", sa.String(length=32), nullable=True))
    op.create_index("ix_payment_screenshots_user_created", "payment_screenshots", ["user_id", "created_at"])

    # 4. Performance index for monthly category-wise AI SQL aggregations
    op.create_index(
        "ix_transactions_user_type_cat_date",
        "transactions",
        ["user_id", "transaction_type", "category_id", "transaction_date"],
    )


def downgrade() -> None:
    op.drop_index("ix_transactions_user_type_cat_date", table_name="transactions")
    op.drop_index("ix_payment_screenshots_user_created", table_name="payment_screenshots")
    with op.batch_alter_table("payment_screenshots") as batch_op:
        batch_op.drop_column("payment_mode")
        batch_op.drop_column("transaction_type")
        batch_op.drop_column("extracted_time")
    op.drop_table("ai_messages")
    op.drop_table("ai_conversations")
