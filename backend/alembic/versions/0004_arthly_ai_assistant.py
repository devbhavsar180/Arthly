"""Arthly internal AI assistant tables (conversations, messages, memory, feedback, action drafts).

Revision ID: 0004_arthly_ai_assistant
Revises: 0003_arthly_platform_upgrade
Create Date: 2026-12-06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_arthly_ai_assistant"
down_revision: Union[str, None] = "0003_arthly_platform_upgrade"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "ai_conversations",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False, server_default="Arthly AI Chat"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_conversations_user_id", "ai_conversations", ["user_id"])
    op.create_index("ix_ai_conversations_user_updated", "ai_conversations", ["user_id", "updated_at"])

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
        sa.Column("language", sa.String(length=16), nullable=False, server_default="en"),
        sa.Column("intent", sa.String(length=64), nullable=True),
        sa.Column("structured_payload", sa.JSON(), nullable=True),
        sa.Column("tool_calls_meta", sa.JSON(), nullable=True),
        sa.Column("feedback", sa.String(length=16), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_messages_conversation_id", "ai_messages", ["conversation_id"])
    op.create_index("ix_ai_messages_user_id", "ai_messages", ["user_id"])
    op.create_index("ix_ai_messages_user_conv_created", "ai_messages", ["user_id", "conversation_id", "created_at"])

    op.create_table(
        "ai_user_memories",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("memory_key", sa.String(length=100), nullable=False),
        sa.Column("memory_value", sa.Text(), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False, server_default="PREFERENCE"),
        sa.Column("source", sa.String(length=24), nullable=False, server_default="AUTO"),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="1.0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "memory_key", name="uq_ai_memory_user_key"),
    )
    op.create_index("ix_ai_user_memories_user_id", "ai_user_memories", ["user_id"])
    op.create_index("ix_ai_memories_user_cat", "ai_user_memories", ["user_id", "category"])

    op.create_table(
        "ai_learning_feedback",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("input_text", sa.String(length=300), nullable=False),
        sa.Column("predicted_category", sa.String(length=80), nullable=False),
        sa.Column("corrected_category", sa.String(length=80), nullable=False),
        sa.Column("transaction_type", sa.String(length=16), nullable=False, server_default="EXPENSE"),
        sa.Column("confirmed", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_learning_feedback_user_id", "ai_learning_feedback", ["user_id"])
    op.create_index("ix_ai_learning_user_created", "ai_learning_feedback", ["user_id", "created_at"])

    op.create_table(
        "ai_action_drafts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "message_id",
            sa.String(length=36),
            sa.ForeignKey("ai_messages.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("draft_payload", sa.JSON(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=96), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="PENDING"),
        sa.Column("created_transaction_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_ai_draft_user_idem"),
    )
    op.create_index("ix_ai_action_drafts_user_id", "ai_action_drafts", ["user_id"])
    op.create_index("ix_ai_drafts_user_status", "ai_action_drafts", ["user_id", "status"])


def downgrade() -> None:
    op.drop_table("ai_action_drafts")
    op.drop_table("ai_learning_feedback")
    op.drop_table("ai_user_memories")
    op.drop_table("ai_messages")
    op.drop_table("ai_conversations")
