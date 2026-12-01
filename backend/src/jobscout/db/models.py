import enum
from datetime import datetime

from sqlalchemy import (
    ARRAY,
    CheckConstraint,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Platform(str, enum.Enum):
    linkedin = "linkedin"
    indeed = "indeed"
    naukri = "naukri"
    foundit = "foundit"
    instahyre = "instahyre"
    cutshort = "cutshort"
    wellfound = "wellfound"
    telegram = "telegram"  # public channel web previews (t.me/s/<channel>); no account needed


class RunStatus(str, enum.Enum):
    running = "running"
    completed = "completed"
    failed = "failed"


class EmailStatus(str, enum.Enum):
    pending = "pending"      # contact has an email, no draft yet
    drafted = "drafted"      # subject/body ready, waiting to be sent
    sending = "sending"      # claimed by the send worker
    sent = "sent"
    failed = "failed"        # gave up after MAX_SEND_ATTEMPTS
    bounced = "bounced"
    replied = "replied"
    skipped = "skipped"      # no email address (phone/name only) or opted out


def _pg_enum(e: type[enum.Enum], name: str) -> SAEnum:
    return SAEnum(e, name=name, values_callable=lambda x: [m.value for m in x])


class Base(DeclarativeBase):
    pass


class User(Base):
    """A person using jobscout. Everything they scrape is stored under their id."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)  # stored lower-case
    name: Mapped[str | None] = mapped_column(Text)
    password_hash: Mapped[str] = mapped_column(Text)
    # Plan / role: paid users get the features that call paid APIs (AI email writing + sending).
    is_paid: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserSession(Base):
    """Login session; the browser holds the token in an httpOnly cookie, we store only its hash."""

    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class EmailSettings(Base):
    """Per-user outreach setup: the Gmail account emails are sent from, plus what the AI writes about them."""

    __tablename__ = "email_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    gmail_address: Mapped[str | None] = mapped_column(String(320))
    app_password_enc: Mapped[bytes | None] = mapped_column(LargeBinary)
    sender_name: Mapped[str | None] = mapped_column(Text)
    daily_cap: Mapped[int] = mapped_column(Integer, default=30, server_default=text("30"))
    profile_text: Mapped[str | None] = mapped_column(Text)
    resume_filename: Mapped[str | None] = mapped_column(Text)
    resume_path: Mapped[str | None] = mapped_column(Text)
    resume_text: Mapped[str | None] = mapped_column(Text)  # extracted on upload; fed to the AI
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


def _owner() -> Mapped[int | None]:
    return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)


class Account(Base):
    __tablename__ = "accounts"
    __table_args__ = (
        UniqueConstraint("user_id", "platform", "login_email", name="uq_accounts_user_platform_email"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    platform: Mapped[Platform] = mapped_column(_pg_enum(Platform, "platform"))
    login_email: Mapped[str] = mapped_column(String(320))
    password_enc: Mapped[bytes] = mapped_column(LargeBinary)
    is_active: Mapped[bool] = mapped_column(default=True, server_default=text("true"))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_status: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TelegramChannel(Base):
    """A public Telegram job channel a user searches. Quality numbers come from the last check."""
    __tablename__ = "telegram_channels"
    __table_args__ = (UniqueConstraint("user_id", "name", name="uq_telegram_channels_user_name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    name: Mapped[str] = mapped_column(Text)                      # lower-case username, e.g. "itreferral_jobs"
    title: Mapped[str | None] = mapped_column(Text)
    subscribers: Mapped[str | None] = mapped_column(Text)        # as Telegram shows it, e.g. "18.7K subscribers"
    posts_checked: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    contact_pct: Mapped[int | None] = mapped_column(Integer)     # % of recent posts with an email or phone
    posts_per_day: Mapped[str | None] = mapped_column(Text)
    last_post_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_active: Mapped[bool] = mapped_column(default=True, server_default=text("true"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ScrapeRun(Base):
    __tablename__ = "scrape_runs"
    __table_args__ = (
        CheckConstraint("requested_limit BETWEEN 1 AND 100", name="ck_scrape_runs_limit"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    kind: Mapped[str] = mapped_column(Text, default="scrape", server_default="scrape")  # "scrape" | "apply"
    platform: Mapped[Platform] = mapped_column(_pg_enum(Platform, "platform"))
    account_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), server_default=text("'{}'"))
    hashtags: Mapped[list[str]] = mapped_column(ARRAY(Text))
    date_filter: Mapped[str] = mapped_column(Text)
    requested_limit: Mapped[int] = mapped_column(Integer)
    posts_scanned: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    posts_saved: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    status: Mapped[RunStatus] = mapped_column(
        _pg_enum(RunStatus, "run_status"), default=RunStatus.running, server_default="running"
    )
    error: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Post(Base):
    __tablename__ = "posts"
    __table_args__ = (
        UniqueConstraint("user_id", "platform", "external_id", name="uq_posts_user_platform_external_id"),
        Index("ix_posts_posted_at", "posted_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    platform: Mapped[Platform] = mapped_column(_pg_enum(Platform, "platform"))
    external_id: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)
    author_name: Mapped[str | None] = mapped_column(Text)
    author_profile_url: Mapped[str | None] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    hiring_for: Mapped[str | None] = mapped_column(Text)
    contact_name: Mapped[str | None] = mapped_column(Text)
    emails: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default=text("'{}'"))
    phones: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default=text("'{}'"))
    matched_hashtags: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default=text("'{}'"))
    # Structured fields from job boards (Naukri, Indeed). Empty for LinkedIn / Telegram posts.
    job_title: Mapped[str | None] = mapped_column(Text)
    company: Mapped[str | None] = mapped_column(Text)
    job_location: Mapped[str | None] = mapped_column(Text)
    experience: Mapped[str | None] = mapped_column(Text)
    salary: Mapped[str | None] = mapped_column(Text)
    work_mode: Mapped[str | None] = mapped_column(Text)
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    run_id: Mapped[int | None] = mapped_column(ForeignKey("scrape_runs.id", ondelete="SET NULL"))
    scraped_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Contact(Base):
    """One row per HR / recruiter. Per user, email and phone are each unique when present."""

    __tablename__ = "contacts"
    __table_args__ = (
        Index("uq_contacts_user_email", "user_id", "email", unique=True, postgresql_where=text("email IS NOT NULL")),
        Index("uq_contacts_user_phone", "user_id", "phone", unique=True, postgresql_where=text("phone IS NOT NULL")),
        CheckConstraint("email = lower(email)", name="ck_contacts_email_lower"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    name: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)  # E.164, e.g. +919876543210
    first_seen_post_id: Mapped[int | None] = mapped_column(ForeignKey("posts.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    outreach: Mapped["EmailOutreach | None"] = relationship(back_populates="contact", uselist=False)


class ContactPost(Base):
    __tablename__ = "contact_posts"

    contact_id: Mapped[int] = mapped_column(ForeignKey("contacts.id", ondelete="CASCADE"), primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)


class EmailOutreach(Base):
    __tablename__ = "email_outreach"
    __table_args__ = (Index("ix_email_outreach_status_scheduled", "status", "scheduled_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    contact_id: Mapped[int] = mapped_column(
        ForeignKey("contacts.id", ondelete="CASCADE"), unique=True
    )
    post_id: Mapped[int | None] = mapped_column(ForeignKey("posts.id", ondelete="SET NULL"))
    subject: Mapped[str | None] = mapped_column(Text)
    body: Mapped[str | None] = mapped_column(Text)
    status: Mapped[EmailStatus] = mapped_column(
        _pg_enum(EmailStatus, "email_status"), default=EmailStatus.pending, server_default="pending"
    )
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    last_error: Mapped[str | None] = mapped_column(Text)
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    smtp_message_id: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    contact: Mapped[Contact] = relationship(back_populates="outreach")
    post: Mapped[Post | None] = relationship()


# ---------------------------------------------------------------- auto apply
class ApplySettings(Base):
    """Per-user answers to application screening questions, and the per-site daily apply cap."""

    __tablename__ = "apply_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    answers: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))
    learned: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))  # question -> answer
    daily_cap: Mapped[int] = mapped_column(Integer, default=25, server_default=text("25"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class ApplyStatus(str, enum.Enum):
    applied = "applied"
    dry_run = "dry_run"        # form filled, final submit not clicked
    needs_you = "needs_you"    # a question we couldn't answer: apply by hand
    skipped = "skipped"        # e.g. already applied on the site, not Easy Apply after all
    failed = "failed"


class Application(Base):
    """One job we tried to apply to. Unique per user + site + job, so nothing is applied to twice."""

    __tablename__ = "applications"
    __table_args__ = (
        UniqueConstraint("user_id", "platform", "external_id", name="uq_applications_user_platform_external_id"),
        Index("ix_applications_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    platform: Mapped[Platform] = mapped_column(_pg_enum(Platform, "platform"))
    external_id: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)
    title: Mapped[str | None] = mapped_column(Text)
    company: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(Text)
    status: Mapped[ApplyStatus] = mapped_column(_pg_enum(ApplyStatus, "apply_status"))
    reason: Mapped[str | None] = mapped_column(Text)
    questions: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))
    run_id: Mapped[int | None] = mapped_column(ForeignKey("scrape_runs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


# ---------------------------------------------------------------- job links
class JobLink(Base):
    """A job found by a "Job links" search, with where to apply. Unique per user + site + job.

    `job_url` is the job's page on the site; `apply_url` is the company / ATS page when the job is
    applied to off-site (None for Easy Apply jobs, or when it couldn't be found)."""

    __tablename__ = "job_links"
    __table_args__ = (
        UniqueConstraint("user_id", "platform", "external_id", name="uq_job_links_user_platform_external_id"),
        Index("ix_job_links_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = _owner()
    platform: Mapped[Platform] = mapped_column(_pg_enum(Platform, "platform"))
    external_id: Mapped[str] = mapped_column(Text)
    job_url: Mapped[str | None] = mapped_column(Text)
    apply_url: Mapped[str | None] = mapped_column(Text)
    apply_type: Mapped[str] = mapped_column(Text, default="unknown", server_default="unknown")  # easy_apply | external | unknown
    title: Mapped[str | None] = mapped_column(Text)
    company: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(Text)
    experience: Mapped[str | None] = mapped_column(Text)
    salary: Mapped[str | None] = mapped_column(Text)
    work_mode: Mapped[str | None] = mapped_column(Text)
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    keyword: Mapped[str | None] = mapped_column(Text)
    run_id: Mapped[int | None] = mapped_column(ForeignKey("scrape_runs.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# ---------------------------------------------------------------- bulk mailer
# Ported from the standalone job-mailer tool: upload a recruiter list (PDF/Excel/CSV/paste or scraped
# contacts), fill one HTML template with {{placeholders}} and send it from the user's Gmail as a paced
# campaign. Everything is per user; the Gmail login, resume and daily cap come from EmailSettings.
class MailerRecipient(Base):
    """One application email to send. Unique per user + (email, company, title) via dedupe_key."""

    __tablename__ = "mailer_recipients"
    __table_args__ = (
        UniqueConstraint("user_id", "dedupe_key", name="uq_mailer_recipients_user_dedupe"),
        Index("ix_mailer_recipients_user_status", "user_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    sno: Mapped[str | None] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text, default="", server_default="")
    email: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text, default="", server_default="")
    company: Mapped[str] = mapped_column(Text, default="", server_default="")
    dedupe_key: Mapped[str] = mapped_column(String(64))
    is_valid_email: Mapped[bool] = mapped_column(default=True, server_default=text("true"))
    validation_error: Mapped[str | None] = mapped_column(Text)
    # pending | queued | sending | sent | failed | unsubscribed
    status: Mapped[str] = mapped_column(String(20), default="pending", server_default="pending")
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    last_error: Mapped[str | None] = mapped_column(Text)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    message_id: Mapped[str | None] = mapped_column(Text)
    dry_run_sent: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    source: Mapped[str | None] = mapped_column(Text)  # "upload:<file>" | "manual" | "scraped" | "job-mailer"
    contact_id: Mapped[int | None] = mapped_column(ForeignKey("contacts.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class MailerSuppression(Base):
    """Do-not-contact list (unsubscribes)."""

    __tablename__ = "mailer_suppressions"
    __table_args__ = (UniqueConstraint("user_id", "email", name="uq_mailer_suppressions_user_email"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class MailerTemplate(Base):
    __tablename__ = "mailer_templates"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    subject: Mapped[str] = mapped_column(Text)
    body_html: Mapped[str] = mapped_column(Text)
    body_text: Mapped[str] = mapped_column(Text, default="", server_default="")  # empty = generated from HTML
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class MailerSettings(Base):
    """Pacing for bulk campaigns. Gmail login, sender name and daily cap live in EmailSettings."""

    __tablename__ = "mailer_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    sender_phone: Mapped[str | None] = mapped_column(Text)
    delay_ms: Mapped[int] = mapped_column(Integer, default=30000, server_default=text("30000"))
    batch_size: Mapped[int] = mapped_column(Integer, default=20, server_default=text("20"))
    batch_pause_ms: Mapped[int] = mapped_column(Integer, default=120000, server_default=text("120000"))
    dry_run: Mapped[bool] = mapped_column(default=True, server_default=text("true"))
    pending_ocr_path: Mapped[str | None] = mapped_column(Text)
    pending_ocr_name: Mapped[str | None] = mapped_column(Text)
    duplicates_total: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class MailerCampaign(Base):
    __tablename__ = "mailer_campaigns"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="running", server_default="running")  # running|paused|stopped|completed
    total: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    sent: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    failed: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    skipped: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    dry_run: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    recipient_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), server_default=text("'{}'"))
    job_id: Mapped[str | None] = mapped_column(String(32))
    note: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MailerLog(Base):
    """One row per send attempt (sent / failed / skipped / retry / deferred)."""

    __tablename__ = "mailer_logs"
    __table_args__ = (Index("ix_mailer_logs_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    recipient_id: Mapped[int | None] = mapped_column(ForeignKey("mailer_recipients.id", ondelete="SET NULL"))
    campaign_id: Mapped[int | None] = mapped_column(ForeignKey("mailer_campaigns.id", ondelete="SET NULL"))
    email: Mapped[str] = mapped_column(Text)
    company: Mapped[str | None] = mapped_column(Text)
    title: Mapped[str | None] = mapped_column(Text)
    subject: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20))
    error: Mapped[str | None] = mapped_column(Text)
    message_id: Mapped[str | None] = mapped_column(Text)
    dry_run: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    attempt: Mapped[int] = mapped_column(Integer, default=1, server_default=text("1"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
