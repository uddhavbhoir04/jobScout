"""Paced bulk campaigns: one email at a time from the user's Gmail, as a background job.

- delay (+/-20% jitter) between emails, a longer pause after each batch
- pause / resume / stop (pause and stop take effect at once, even mid-delay)
- temporary SMTP failures retried with backoff; Gmail quota pauses, auth problems stop
- shared daily cap with AI outreach (EmailSettings.daily_cap)
- survives restarts: a campaign whose job is gone is shown as paused and can be resumed
- never sends twice: a row is claimed atomically and 'sent' rows are only re-sent with force
"""
import logging
import random
import smtplib
import time
from dataclasses import dataclass

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from jobscout.config import get_settings
from jobscout.db.models import MailerCampaign, MailerLog, MailerRecipient
from jobscout.db.session import new_session
from jobscout.extract.dates import now
from jobscout.mailer.bulk import store
from jobscout.mailer.bulk.template import Sender, render
from jobscout.mailer.sender_config import SenderNotConfigured, get_or_create_settings, load_sender
from jobscout.mailer.smtp import AuthFailed, ConnectionBlocked, GmailSender, PermanentSendError

log = logging.getLogger(__name__)
JOB_KIND = "mailer"
RETRY_BASE_SECONDS = 5.0
RETRY_MAX_SECONDS = 60.0


class CampaignError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


# ------------------------------------------------------------------ helpers
def sleep(seconds: float, should_stop) -> None:
    end = time.monotonic() + max(0.0, seconds)
    while time.monotonic() < end:
        if should_stop and should_stop():
            return
        time.sleep(min(0.25, max(0.0, end - time.monotonic())))


def jitter(ms: int) -> float:
    return ms * (0.8 + random.random() * 0.4) / 1000


def classify(err: BaseException) -> tuple[str, str]:
    """('auth' | 'quota' | 'temporary' | 'permanent', message)."""
    msg = str(err)
    if isinstance(err, (AuthFailed, ConnectionBlocked, SenderNotConfigured)):
        return "auth", msg
    code = getattr(err, "smtp_code", None)
    if isinstance(err, smtplib.SMTPResponseException):
        text = err.smtp_error.decode(errors="replace") if isinstance(err.smtp_error, bytes) else str(err.smtp_error)
        msg = f"{code} {text}"
    low = msg.lower()
    if "5.4.5" in low or "daily user sending limit" in low or "sending limit exceeded" in low:
        return "quota", f"Gmail sending limit reached: {msg}"
    if code in (534, 535):
        return "auth", msg
    if isinstance(err, PermanentSendError):
        return "permanent", msg
    if isinstance(code, int) and 400 <= code < 500:
        return "temporary", msg
    if isinstance(err, (smtplib.SMTPServerDisconnected, OSError)):
        return "temporary", f"{type(err).__name__}: {msg}"
    if isinstance(code, int) and code >= 500:
        return "permanent", msg
    return "temporary", f"{type(err).__name__}: {msg}"


def sent_today_total(s: Session, user_id: int) -> int:
    """Everything this Gmail account sent today: AI outreach + bulk mailer."""
    from jobscout.mailer import worker

    return worker.sent_today(s, user_id)


def _log(s: Session, user_id: int, r: MailerRecipient, campaign_id: int | None, status: str, *, subject=None,
         error=None, message_id=None, dry_run=False, attempt=1) -> None:
    s.add(MailerLog(user_id=user_id, recipient_id=r.id, campaign_id=campaign_id, email=r.email, company=r.company,
                    title=r.title, subject=subject, status=status, error=(str(error)[:1000] if error else None),
                    message_id=message_id, dry_run=dry_run, attempt=attempt))


def _release(s: Session, user_id: int, ids, error: str | None = None) -> None:
    values = {"status": "pending"}
    if error:
        values["last_error"] = error[:1000]
    s.execute(update(MailerRecipient).where(MailerRecipient.user_id == user_id, MailerRecipient.id.in_(list(ids)),
                                            MailerRecipient.status.in_(store.LOCKED)).values(**values))


class _Gmail:
    """Opens the SMTP connection on first real send; reconnects after a temporary failure."""

    def __init__(self, cfg):
        self.cfg = cfg
        self.sender: GmailSender | None = None

    def send(self, to, subject, text, html):
        if self.sender is None:
            self.sender = GmailSender(self.cfg).__enter__()
        headers = {"List-Unsubscribe": f"<mailto:{self.cfg.gmail}?subject=unsubscribe>"}
        return self.sender.send(to, subject, text, html=html, headers=headers)

    def reset(self):
        if self.sender is not None:
            self.sender.__exit__(None, None, None)
            self.sender = None

    close = reset


@dataclass
class Context:
    user_id: int
    dry_run: bool
    gmail: _Gmail | None
    sender: Sender
    has_resume: bool


def make_context(s: Session, user_id: int, dry_run: bool) -> Context:
    es = get_or_create_settings(s, user_id)
    ms = store.get_settings_row(s, user_id)
    gmail = None
    if not dry_run:
        try:
            cfg = load_sender(s, user_id)
        except SenderNotConfigured as e:
            raise CampaignError(409, str(e))
        if not cfg.resume_path:
            raise CampaignError(409, "Add your resume first (Settings → Resume); it is attached to every email.")
        gmail = _Gmail(cfg)
    sender = Sender(name=es.sender_name or "", phone=ms.sender_phone or "", email=es.gmail_address or "")
    return Context(user_id, dry_run, gmail, sender, bool(es.resume_path))


# ------------------------------------------------------------------ one recipient
def send_to(s: Session, ctx: Context, recipient_id: int, campaign_id: int | None = None, force: bool = False,
            should_stop=None) -> dict:
    """Send the template to one recipient, with retries. Returns {"status": sent|failed|skipped|quota|auth|aborted}."""
    uid = ctx.user_id
    r = s.get(MailerRecipient, recipient_id)
    if r is None or r.user_id != uid:
        return {"status": "skipped", "error": "Record not found"}

    def skip(reason: str) -> dict:
        _log(s, uid, r, campaign_id, "skipped", error=reason, dry_run=ctx.dry_run)
        s.commit()
        return {"status": "skipped", "error": reason}

    if store.is_suppressed(s, uid, r.email):
        store.add_suppression(s, uid, r.email)
        return skip("Recipient unsubscribed")
    states = (*store.SENDABLE, "sent") if force else store.SENDABLE
    claimed = s.execute(update(MailerRecipient)
                        .where(MailerRecipient.id == r.id, MailerRecipient.user_id == uid,
                               MailerRecipient.is_valid_email.is_(True), MailerRecipient.status.in_(states))
                        .values(status="sending", attempts=MailerRecipient.attempts + 1)
                        .returning(MailerRecipient.id)).first()
    s.commit()
    s.refresh(r)
    if not claimed:
        if r.status == "sent":
            return skip("Already sent - not resending")
        if not r.is_valid_email:
            return skip(f"Invalid email: {r.validation_error or r.email}")
        return skip(f"Not sendable (status: {r.status})")

    tpl = store.get_template(s, uid)
    email = render(tpl.subject, tpl.body_html, tpl.body_text,
                   {"name": r.name, "title": r.title, "company": r.company, "sno": r.sno, "email": r.email},
                   ctx.sender)
    if ctx.dry_run:
        r.status, r.dry_run_sent, r.last_error = "pending", True, None
        _log(s, uid, r, campaign_id, "sent", subject=email.subject, dry_run=True)
        s.commit()
        return {"status": "sent", "dry_run": True, "subject": email.subject}

    max_attempts = max(1, get_settings().max_send_attempts)
    for attempt in range(1, max_attempts + 1):
        try:
            message_id = ctx.gmail.send(r.email, email.subject, email.text, email.html)
            r.status, r.sent_at, r.message_id, r.last_error = "sent", now(), message_id, None
            _log(s, uid, r, campaign_id, "sent", subject=email.subject, message_id=message_id, attempt=attempt)
            s.commit()
            return {"status": "sent", "subject": email.subject}
        except Exception as e:  # classified below
            kind, msg = classify(e)
            log.warning("Send to %s failed (attempt %s/%s, %s): %s", r.email, attempt, max_attempts, kind, msg)
            if kind in ("quota", "auth"):  # not the recipient's fault: keep it pending
                r.status, r.last_error = "pending", msg[:1000]
                _log(s, uid, r, campaign_id, "deferred", subject=email.subject, error=msg, attempt=attempt)
                s.commit()
                ctx.gmail.reset()
                return {"status": kind, "error": msg}
            if kind == "temporary" and attempt < max_attempts:
                _log(s, uid, r, campaign_id, "retry", subject=email.subject, error=msg, attempt=attempt)
                s.commit()
                ctx.gmail.reset()
                sleep(min(RETRY_BASE_SECONDS * 2 ** (attempt - 1), RETRY_MAX_SECONDS), should_stop)
                if should_stop and should_stop():
                    r.status, r.last_error = "pending", "Stopped during retry"
                    s.commit()
                    return {"status": "aborted"}
                continue
            r.status, r.last_error = "failed", msg[:1000]
            _log(s, uid, r, campaign_id, "failed", subject=email.subject, error=msg, attempt=attempt)
            s.commit()
            if kind == "temporary":
                ctx.gmail.reset()
            return {"status": "failed", "error": msg}
    return {"status": "failed", "error": "Unexpected"}


# ------------------------------------------------------------------ campaigns
def campaign_dict(c: MailerCampaign | None, job=None) -> dict | None:
    if c is None:
        return None
    return {"id": c.id, "status": c.status, "total": c.total, "sent": c.sent, "failed": c.failed,
            "skipped": c.skipped, "processed": c.sent + c.failed + c.skipped, "dry_run": c.dry_run,
            "note": c.note, "job_id": c.job_id, "job_running": bool(job and job.status == "running"),
            "started_at": c.started_at.isoformat() if c.started_at else None,
            "finished_at": c.finished_at.isoformat() if c.finished_at else None}


def latest(s: Session, user_id: int) -> MailerCampaign | None:
    return s.scalars(select(MailerCampaign).where(MailerCampaign.user_id == user_id)
                     .order_by(MailerCampaign.id.desc()).limit(1)).first()


def recover(s: Session, user_id: int, manager) -> None:
    """A 'running' campaign whose job is gone (server restart / crash) becomes 'paused' so it can be resumed."""
    for c in s.scalars(select(MailerCampaign).where(MailerCampaign.user_id == user_id,
                                                    MailerCampaign.status == "running")):
        job = manager.get(c.job_id) if c.job_id else None
        if job is None or job.status != "running":
            c.status, c.note = "paused", c.note or "Interrupted (server restarted). Resume to continue."
            s.execute(update(MailerRecipient).where(MailerRecipient.user_id == user_id,
                                                    MailerRecipient.id.in_(c.recipient_ids),
                                                    MailerRecipient.status == "sending").values(status="queued"))
    s.commit()


def remaining_ids(s: Session, c: MailerCampaign) -> list[int]:
    done = set(s.scalars(select(MailerLog.recipient_id).where(
        MailerLog.campaign_id == c.id, MailerLog.status.in_(("sent", "failed", "skipped")))))
    return [i for i in c.recipient_ids if i not in done]


def run(job, user_id: int, campaign_id: int, ids: list[int]) -> None:
    """Job body. Stops early when job.stop_requested is set (pause or stop: the campaign row says which)."""
    should_stop = lambda: job.stop_requested  # noqa: E731
    with new_session() as s:
        c = s.get(MailerCampaign, campaign_id)
        try:
            ctx = make_context(s, user_id, c.dry_run)
        except CampaignError as e:
            c.status, c.note = "paused", str(e)
            s.commit()
            job.emit({"type": "error", "message": str(e)})
            return
        job.emit({"type": "log", "level": "info",
                  "message": f"{'Dry run: ' if c.dry_run else ''}{len(ids)} email(s) to go."})
        in_batch = 0
        try:
            for i, rid in enumerate(ids):
                if should_stop():
                    break
                s.refresh(c)
                if c.status != "running":
                    break
                ms = store.get_settings_row(s, user_id)  # re-read: pacing edits apply to a running campaign
                if not c.dry_run:
                    cap = get_or_create_settings(s, user_id).daily_cap
                    if sent_today_total(s, user_id) >= cap:
                        _pause(s, c, f"Daily limit ({cap}) reached. Resume tomorrow.")
                        job.emit({"type": "log", "level": "warning", "message": c.note})
                        break
                r = s.get(MailerRecipient, rid)
                res = send_to(s, ctx, rid, campaign_id=c.id, should_stop=should_stop)
                job.emit({"type": "mail", "id": rid, "to": r.email if r else None, "name": r.name if r else None,
                          "company": r.company if r else None, "outcome": res["status"], "error": res.get("error"),
                          "dry_run": c.dry_run})
                if res["status"] == "quota":
                    _pause(s, c, res["error"])
                    break
                if res["status"] == "auth":
                    c.note = res["error"]
                    c.status = "paused"
                    s.commit()
                    job.emit({"type": "error", "message": res["error"]})
                    break
                if res["status"] == "aborted":
                    break
                key = {"sent": "sent", "failed": "failed"}.get(res["status"], "skipped")
                setattr(c, key, getattr(c, key) + 1)
                s.commit()
                job.emit({"type": "progress", "campaign": campaign_dict(c)})
                if res["status"] != "skipped" and i < len(ids) - 1:
                    in_batch += 1
                    wait = jitter(ms.delay_ms)
                    if in_batch >= ms.batch_size:
                        in_batch = 0
                        wait = max(wait, ms.batch_pause_ms / 1000)
                        job.emit({"type": "log", "level": "info",
                                  "message": f"Batch of {ms.batch_size} done, pausing {round(wait)}s"})
                    job.emit({"type": "wait", "seconds": round(wait, 1), "until": time.time() + wait})
                    sleep(wait, should_stop)
        finally:
            if ctx.gmail:
                ctx.gmail.close()
            s.refresh(c)
            if c.status == "running":
                if job.stop_requested:
                    c.status = "stopped"
                elif not remaining_ids(s, c):
                    c.status = "completed"
                else:
                    c.status = "paused"
            if c.status in ("stopped", "completed"):
                c.finished_at = now()
                _release(s, user_id, c.recipient_ids)
            s.commit()
            job.emit({"type": "progress", "campaign": campaign_dict(c)})
            job.emit({"type": "summary", "sent": c.sent, "failed": c.failed, "skipped": c.skipped,
                      "status": c.status, "dry_run": c.dry_run})


def _pause(s: Session, c: MailerCampaign, note: str) -> None:
    c.status, c.note = "paused", note
    s.commit()
