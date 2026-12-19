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


def _cols(inspector: sa.Inspector, table: str) -> set[str]:
    return {c["name"] for c in inspector.get_columns(table)}


def _indexes(inspector: sa.Inspector, table: str) -> set[str]:
    return {idx["name"] for idx in inspector.get_indexes(table)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. AI Conversations table (idempotent: creates fresh OR upgrades legacy 0004_arthly_ai_assistant table)
    if "ai_conversations" not in tables:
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
    else:
        conv_cols = _cols(inspector, "ai_conversations")
        with op.batch_alter_table("ai_conversations") as batch_op:
            if "language" not in conv_cols:
                batch_op.add_column(sa.Column("language", sa.String(length=8), nullable=False, server_default="en"))
            if "user_message_count" not in conv_cols:
                batch_op.add_column(sa.Column("user_message_count", sa.Integer(), nullable=False, server_default="0"))
            if "last_activity_at" not in conv_cols:
                batch_op.add_column(sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=True))
            if "updated_at" in conv_cols:
                # Allow new model inserts that omit legacy updated_at column
                batch_op.alter_column("updated_at", existing_type=sa.DateTime(timezone=True), nullable=True)

        conv_cols_after = _cols(sa.inspect(bind), "ai_conversations")
        if "last_activity_at" in conv_cols_after:
            if "updated_at" in conv_cols_after:
                bind.execute(
                    sa.text(
                        "UPDATE ai_conversations SET last_activity_at = COALESCE(updated_at, created_at) "
                        "WHERE last_activity_at IS NULL"
                    )
                )
            else:
                bind.execute(
                    sa.text(
                        "UPDATE ai_conversations SET last_activity_at = created_at "
                        "WHERE last_activity_at IS NULL"
                    )
                )
            with op.batch_alter_table("ai_conversations") as batch_op:
                batch_op.alter_column(
                    "last_activity_at",
                    existing_type=sa.DateTime(timezone=True),
                    nullable=False,
                )

    conv_idx = _indexes(sa.inspect(bind), "ai_conversations")
    if "ix_ai_conversations_user_id" not in conv_idx:
        op.create_index("ix_ai_conversations_user_id", "ai_conversations", ["user_id"])
    if "ix_ai_conversations_last_activity_at" not in conv_idx:
        op.create_index("ix_ai_conversations_last_activity_at", "ai_conversations", ["last_activity_at"])
    if "ix_ai_conv_user_activity" not in conv_idx:
        op.create_index("ix_ai_conv_user_activity", "ai_conversations", ["user_id", "last_activity_at"])

    # 2. AI Messages table (idempotent: creates fresh OR upgrades legacy 0004_arthly_ai_assistant table)
    if "ai_messages" not in tables:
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
    else:
        msg_cols = _cols(inspector, "ai_messages")
        with op.batch_alter_table("ai_messages") as batch_op:
            if "metadata_json" not in msg_cols:
                batch_op.add_column(sa.Column("metadata_json", sa.JSON(), nullable=True))

    msg_idx = _indexes(sa.inspect(bind), "ai_messages")
    if "ix_ai_messages_conversation_id" not in msg_idx:
        op.create_index("ix_ai_messages_conversation_id", "ai_messages", ["conversation_id"])
    if "ix_ai_messages_user_id" not in msg_idx:
        op.create_index("ix_ai_messages_user_id", "ai_messages", ["user_id"])
    if "ix_ai_messages_created_at" not in msg_idx:
        op.create_index("ix_ai_messages_created_at", "ai_messages", ["created_at"])
    if "ix_ai_msg_conv_created" not in msg_idx:
        op.create_index("ix_ai_msg_conv_created", "ai_messages", ["conversation_id", "created_at"])

    # 3. Extend payment_screenshots safely with time, type, and payment_mode
    shot_cols = _cols(sa.inspect(bind), "payment_screenshots")
    with op.batch_alter_table("payment_screenshots") as batch_op:
        if "extracted_time" not in shot_cols:
            batch_op.add_column(sa.Column("extracted_time", sa.String(length=32), nullable=True))
        if "transaction_type" not in shot_cols:
            batch_op.add_column(
                sa.Column("transaction_type", sa.String(length=16), nullable=False, server_default="EXPENSE")
            )
        if "payment_mode" not in shot_cols:
            batch_op.add_column(sa.Column("payment_mode", sa.String(length=32), nullable=True))
    shot_idx = _indexes(sa.inspect(bind), "payment_screenshots")
    if "ix_payment_screenshots_user_created" not in shot_idx:
        op.create_index("ix_payment_screenshots_user_created", "payment_screenshots", ["user_id", "created_at"])

    # 4. Performance index for monthly category-wise AI SQL aggregations
    tx_idx = _indexes(sa.inspect(bind), "transactions")
    if "ix_transactions_user_type_cat_date" not in tx_idx:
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
