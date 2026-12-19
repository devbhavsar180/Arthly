"""Arthly internal AI assistant tables (compatibility revision for deployed DBs).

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
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "ai_conversations" not in tables:
        op.create_table(
            "ai_conversations",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(length=160), nullable=False, server_default="Arthly AI Chat"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_ai_conversations_user_id", "ai_conversations", ["user_id"])
        op.create_index("ix_ai_conversations_user_updated", "ai_conversations", ["user_id", "updated_at"])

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


def downgrade() -> None:
    pass
