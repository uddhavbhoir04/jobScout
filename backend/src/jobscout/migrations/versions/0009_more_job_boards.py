"""More job boards: foundit, instahyre, cutshort platform values ('wellfound' already exists)

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-26
"""
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None

NEW = ("foundit", "instahyre", "cutshort")


def upgrade() -> None:
    # A new enum value can't be used in the transaction that adds it, so add each on its own.
    with op.get_context().autocommit_block():
        for value in NEW:
            op.execute(f"ALTER TYPE platform ADD VALUE IF NOT EXISTS '{value}'")


def downgrade() -> None:
    pass  # PostgreSQL can't drop enum values; unused values are harmless
