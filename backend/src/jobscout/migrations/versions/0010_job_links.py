"""Job links: jobs found by a "Job links" search with their job page and apply URLs

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-30
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "job_links",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), index=True),
        sa.Column("platform", postgresql.ENUM(name="platform", create_type=False), nullable=False),
        sa.Column("external_id", sa.Text, nullable=False),
        sa.Column("job_url", sa.Text),
        sa.Column("apply_url", sa.Text),
        sa.Column("apply_type", sa.Text, nullable=False, server_default="unknown"),
        sa.Column("title", sa.Text),
        sa.Column("company", sa.Text),
        sa.Column("location", sa.Text),
        sa.Column("experience", sa.Text),
        sa.Column("salary", sa.Text),
        sa.Column("work_mode", sa.Text),
        sa.Column("posted_at", sa.DateTime(timezone=True)),
        sa.Column("keyword", sa.Text),
        sa.Column("run_id", sa.Integer, sa.ForeignKey("scrape_runs.id", ondelete="SET NULL")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "platform", "external_id", name="uq_job_links_user_platform_external_id"),
    )
    op.create_index("ix_job_links_user_created", "job_links", ["user_id", "created_at"])


def downgrade() -> None:
    op.drop_table("job_links")
