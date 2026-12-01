"""Recipients, suppressions, template and settings for the bulk mailer (all per user)."""
from sqlalchemy import case, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from jobscout.db.models import (
    Contact,
    MailerLog,
    MailerRecipient,
    MailerSettings,
    MailerSuppression,
    MailerTemplate,
    Post,
)
from jobscout.extract.dates import now
from jobscout.mailer.bulk.template import DEFAULT_BODY_HTML, DEFAULT_SUBJECT
from jobscout.mailer.bulk.validate import dedupe_key, normalize_email, validate_email

MAX_MANUAL = 1000
SENDABLE = ("pending", "failed", "queued")
LOCKED = ("sending", "queued")


def get_settings_row(s: Session, user_id: int) -> MailerSettings:
    row = s.scalar(select(MailerSettings).where(MailerSettings.user_id == user_id))
    if row is None:
        s.execute(pg_insert(MailerSettings).values(user_id=user_id).on_conflict_do_nothing(index_elements=["user_id"]))
        row = s.scalar(select(MailerSettings).where(MailerSettings.user_id == user_id))
    return row


def get_template(s: Session, user_id: int) -> MailerTemplate:
    row = s.scalar(select(MailerTemplate).where(MailerTemplate.user_id == user_id))
    if row is None:
        s.execute(pg_insert(MailerTemplate)
                  .values(user_id=user_id, subject=DEFAULT_SUBJECT, body_html=DEFAULT_BODY_HTML, body_text="")
                  .on_conflict_do_nothing(index_elements=["user_id"]))
        row = s.scalar(select(MailerTemplate).where(MailerTemplate.user_id == user_id))
    return row


# ------------------------------------------------------------------ suppressions
def is_suppressed(s: Session, user_id: int, email: str) -> bool:
    return s.scalar(select(func.count()).select_from(MailerSuppression).where(
        MailerSuppression.user_id == user_id, MailerSuppression.email == normalize_email(email))) > 0


def suppressed_set(s: Session, user_id: int) -> set[str]:
    return set(s.scalars(select(MailerSuppression.email).where(MailerSuppression.user_id == user_id)))


def add_suppression(s: Session, user_id: int, email: str, reason: str = "unsubscribe") -> None:
    e = normalize_email(email)
    if not e:
        return
    s.execute(pg_insert(MailerSuppression).values(user_id=user_id, email=e, reason=reason)
              .on_conflict_do_nothing(constraint="uq_mailer_suppressions_user_email"))
    s.execute(update(MailerRecipient)
              .where(MailerRecipient.user_id == user_id, MailerRecipient.email == e,
                     MailerRecipient.status.not_in(("sent", "sending")))
              .values(status="unsubscribed"))


def remove_suppression(s: Session, user_id: int, email: str) -> None:
    e = normalize_email(email)
    s.execute(delete(MailerSuppression).where(MailerSuppression.user_id == user_id, MailerSuppression.email == e))
    s.execute(update(MailerRecipient)
              .where(MailerRecipient.user_id == user_id, MailerRecipient.email == e,
                     MailerRecipient.status == "unsubscribed")
              .values(status="pending"))


# ------------------------------------------------------------------ import
def store_records(s: Session, user_id: int, records: list[dict], source: str, check_mx: bool = False) -> dict:
    """Validate, dedupe (within the batch and against the DB) and insert. Commits nothing."""
    suppressed = suppressed_set(s, user_id)
    seen: set[str] = set()
    rows: list[dict] = []
    skipped: list[dict] = []
    dup_in_batch = invalid = 0
    for rec in records:
        email, valid, error = validate_email(rec.get("email"), check_mx=check_mx)
        if not email:
            skipped.append({**{k: rec.get(k, "") for k in ("sno", "name", "title", "company")}, "reason": "Missing email"})
            continue
        row = {
            "user_id": user_id,
            "sno": (str(rec.get("sno") or "").strip() or None),
            "name": str(rec.get("name") or "").strip()[:300],
            "email": email[:320],
            "title": str(rec.get("title") or "").strip()[:300],
            "company": str(rec.get("company") or "").strip()[:300],
            "is_valid_email": valid,
            "validation_error": error,
            "status": "unsubscribed" if email in suppressed else "pending",
            "source": source[:200],
            "contact_id": rec.get("contact_id"),
        }
        row["dedupe_key"] = dedupe_key(row["email"], row["company"], row["title"])
        if row["dedupe_key"] in seen:
            dup_in_batch += 1
            continue
        seen.add(row["dedupe_key"])
        if not valid:
            invalid += 1
        rows.append(row)
    inserted = 0
    if rows:
        res = s.execute(pg_insert(MailerRecipient).values(rows)
                        .on_conflict_do_nothing(constraint="uq_mailer_recipients_user_dedupe")
                        .returning(MailerRecipient.id))
        inserted = len(res.all())
    duplicates = dup_in_batch + (len(rows) - inserted)
    if duplicates:
        st = get_settings_row(s, user_id)
        st.duplicates_total = (st.duplicates_total or 0) + duplicates
    return {"extracted": len(records), "inserted": inserted, "duplicates": duplicates, "invalid": invalid,
            "skipped": skipped}


def scraped_contact_records(s: Session, user_id: int) -> list[dict]:
    """The user's scraped contacts that have an email, with company/title from the post they came from."""
    rows = s.execute(
        select(Contact.id, Contact.name, Contact.email, Post.company, Post.job_title, Post.hiring_for)
        .outerjoin(Post, Post.id == Contact.first_seen_post_id)
        .where(Contact.user_id == user_id, Contact.email.is_not(None))
        .order_by(Contact.id)
    ).all()
    return [{"sno": "", "name": name or "", "email": email, "company": company or "",
             "title": job_title or hiring_for or "", "contact_id": cid}
            for cid, name, email, company, job_title, hiring_for in rows]


# ------------------------------------------------------------------ stats
def sent_today(s: Session, user_id: int) -> int:
    """Real (not dry-run) bulk emails sent since midnight. Counted into the shared Gmail daily cap."""
    midnight = now().replace(hour=0, minute=0, second=0, microsecond=0)
    return s.scalar(select(func.count()).select_from(MailerLog).where(
        MailerLog.user_id == user_id, MailerLog.status == "sent", MailerLog.dry_run.is_(False),
        MailerLog.created_at >= midnight)) or 0


def stats(s: Session, user_id: int) -> dict:
    R = MailerRecipient
    n = lambda cond: func.coalesce(func.sum(case((cond, 1), else_=0)), 0)  # noqa: E731
    row = s.execute(select(
        func.count(),
        n(R.is_valid_email.is_(True)),
        n(R.is_valid_email.is_(False)),
        n(R.status == "sent"),
        n(R.status.in_(("pending", "queued", "sending")) & R.is_valid_email.is_(True)),
        n(R.status == "failed"),
        n(R.status == "unsubscribed"),
        n(R.dry_run_sent.is_(True) & (R.status != "sent")),
    ).where(R.user_id == user_id)).one()
    keys = ("total", "valid_emails", "invalid_emails", "sent", "pending", "failed", "unsubscribed", "dry_run_tested")
    out = {k: int(v or 0) for k, v in zip(keys, row)}
    out["duplicates"] = get_settings_row(s, user_id).duplicates_total or 0
    return out
