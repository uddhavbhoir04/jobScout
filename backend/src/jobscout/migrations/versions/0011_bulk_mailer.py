"""Bulk mailer (ported from job-mailer): recipients, suppressions, template, settings, campaigns, logs

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-01
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def _user(unique: bool = False, index: bool = True):
    return sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False,
                     unique=unique, index=index and not unique)


def _now(name: str):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def upgrade() -> None:
    op.create_table(
        "mailer_recipients",
        sa.Column("id", sa.Integer, primary_key=True),
        _user(),
        sa.Column("sno", sa.Text),
        sa.Column("name", sa.Text, nullable=False, server_default=""),
        sa.Column("email", sa.Text, nullable=False),
        sa.Column("title", sa.Text, nullable=False, server_default=""),
        sa.Column("company", sa.Text, nullable=False, server_default=""),
        sa.Column("dedupe_key", sa.String(64), nullable=False),
        sa.Column("is_valid_email", sa.Boolean, nullable=False, server_default=sa.text("true")),
        sa.Column("validation_error", sa.Text),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("last_error", sa.Text),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("message_id", sa.Text),
        sa.Column("dry_run_sent", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("source", sa.Text),
        sa.Column("contact_id", sa.Integer, sa.ForeignKey("contacts.id", ondelete="SET NULL")),
        _now("created_at"),
        _now("updated_at"),
        sa.UniqueConstraint("user_id", "dedupe_key", name="uq_mailer_recipients_user_dedupe"),
    )
    op.create_index("ix_mailer_recipients_user_status", "mailer_recipients", ["user_id", "status"])

    op.create_table(
        "mailer_suppressions",
        sa.Column("id", sa.Integer, primary_key=True),
        _user(),
        sa.Column("email", sa.Text, nullable=False),
        sa.Column("reason", sa.Text),
        _now("created_at"),
        sa.UniqueConstraint("user_id", "email", name="uq_mailer_suppressions_user_email"),
    )

    op.create_table(
        "mailer_templates",
        sa.Column("id", sa.Integer, primary_key=True),
        _user(unique=True),
        sa.Column("subject", sa.Text, nullable=False),
        sa.Column("body_html", sa.Text, nullable=False),
        sa.Column("body_text", sa.Text, nullable=False, server_default=""),
        _now("updated_at"),
    )

    op.create_table(
        "mailer_settings",
        sa.Column("id", sa.Integer, primary_key=True),
        _user(unique=True),
        sa.Column("sender_phone", sa.Text),
        sa.Column("delay_ms", sa.Integer, nullable=False, server_default=sa.text("30000")),
        sa.Column("batch_size", sa.Integer, nullable=False, server_default=sa.text("20")),
        sa.Column("batch_pause_ms", sa.Integer, nullable=False, server_default=sa.text("120000")),
        sa.Column("dry_run", sa.Boolean, nullable=False, server_default=sa.text("true")),
        sa.Column("pending_ocr_path", sa.Text),
        sa.Column("pending_ocr_name", sa.Text),
        sa.Column("duplicates_total", sa.Integer, nullable=False, server_default=sa.text("0")),
        _now("updated_at"),
    )

    op.create_table(
        "mailer_campaigns",
        sa.Column("id", sa.Integer, primary_key=True),
        _user(),
        sa.Column("status", sa.String(20), nullable=False, server_default="running"),
        sa.Column("total", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("sent", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("failed", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("skipped", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("dry_run", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("recipient_ids", postgresql.ARRAY(sa.Integer), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("job_id", sa.String(32)),
        sa.Column("note", sa.Text),
        _now("started_at"),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "mailer_logs",
        sa.Column("id", sa.Integer, primary_key=True),
        _user(index=False),
        sa.Column("recipient_id", sa.Integer, sa.ForeignKey("mailer_recipients.id", ondelete="SET NULL")),
        sa.Column("campaign_id", sa.Integer, sa.ForeignKey("mailer_campaigns.id", ondelete="SET NULL")),
        sa.Column("email", sa.Text, nullable=False),
        sa.Column("company", sa.Text),
        sa.Column("title", sa.Text),
        sa.Column("subject", sa.Text),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("error", sa.Text),
        sa.Column("message_id", sa.Text),
        sa.Column("dry_run", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("attempt", sa.Integer, nullable=False, server_default=sa.text("1")),
        _now("created_at"),
    )
    op.create_index("ix_mailer_logs_user_created", "mailer_logs", ["user_id", "created_at"])


def downgrade() -> None:
    for t in ("mailer_logs", "mailer_campaigns", "mailer_settings", "mailer_templates",
              "mailer_suppressions", "mailer_recipients"):
        op.drop_table(t)
