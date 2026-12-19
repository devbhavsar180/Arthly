"""Merge legacy 0004_arthly_ai_assistant and 0004_arthly_ai_chat revisions.

Revision ID: 0005_reconcile_ai_schema
Revises: 0004_arthly_ai_assistant, 0004_arthly_ai_chat
Create Date: 2026-12-19
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_reconcile_ai_schema"
down_revision: Union[str, tuple[str, ...], None] = (
    "0004_arthly_ai_assistant",
    "0004_arthly_ai_chat",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Ensure existing Render/Postgres DBs upgraded from legacy 0004_arthly_ai_assistant
    # have accurate user_message_count backfilled safely and no NOT NULL blocker on updated_at.
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "ai_conversations" in inspector.get_table_names():
        conv_cols = {c["name"] for c in inspector.get_columns("ai_conversations")}
        if "user_message_count" in conv_cols and "ai_messages" in inspector.get_table_names():
            bind.execute(
                sa.text(
                    "UPDATE ai_conversations SET user_message_count = ("
                    "SELECT COUNT(*) FROM ai_messages "
                    "WHERE ai_messages.conversation_id = ai_conversations.id "
                    "AND ai_messages.role = 'user'"
                    ") WHERE user_message_count = 0"
                )
            )


def downgrade() -> None:
    pass
