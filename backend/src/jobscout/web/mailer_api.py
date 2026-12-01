"""Bulk mailer API (ported from job-mailer): recipient lists, template, paced Gmail campaigns, history.

Paid-only like the rest of the email module. Uses the same Gmail login, sender name, resume and daily
cap as AI outreach (EmailSettings), so both features share one Gmail account and one daily limit."""
import base64
import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import Integer, delete, func, or_, select, update

from jobscout.config import get_settings
from jobscout.db.models import MailerCampaign, MailerLog, MailerRecipient, MailerSuppression, User
from jobscout.db.session import new_session
from jobscout.extract.dates import now
from jobscout.mailer.bulk import campaign as camp
from jobscout.mailer.bulk import store
from jobscout.mailer.bulk.extract import ALLOWED, OcrUnavailable, UnsupportedFile, extract_file, ocr_available, parse_text
from jobscout.mailer.bulk.template import DEFAULT_BODY_HTML, DEFAULT_SUBJECT, PLACEHOLDERS, Sender, render
from jobscout.mailer.bulk.validate import dedupe_key, validate_email
from jobscout.mailer.sender_config import daily_cap_for, get_or_create_settings
from jobscout.web.auth import paid_user
from jobscout.web.jobs import Job, manager

router = APIRouter(prefix="/api/mailer", tags=["mailer"])
Me = Depends(paid_user)  # RBAC: paid-only, like the Emails page
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
SORTABLE = {"id", "sno", "name", "email", "title", "company", "status", "sent_at", "created_at"}
STATUSES = {"pending", "queued", "sending", "sent", "failed", "unsubscribed"}


def _iso(dt):
    return dt.isoformat() if dt else None


def _recipient(r: MailerRecipient) -> dict:
    return {"id": r.id, "sno": r.sno, "name": r.name, "email": r.email, "title": r.title, "company": r.company,
            "is_valid_email": r.is_valid_email, "validation_error": r.validation_error, "status": r.status,
            "attempts": r.attempts, "last_error": r.last_error, "sent_at": _iso(r.sent_at),
            "dry_run_sent": r.dry_run_sent, "source": r.source, "contact_id": r.contact_id,
            "created_at": _iso(r.created_at)}


def _own(s, user: User, rid: int) -> MailerRecipient:
    r = s.get(MailerRecipient, rid)
    if r is None or r.user_id != user.id:
        raise HTTPException(404, "Record not found")
    return r


def _user_dir(user_id: int) -> Path:
    d = get_settings().data_dir / "mailer" / f"user_{user_id}"
    d.mkdir(parents=True, exist_ok=True)
    return d


# ------------------------------------------------------------------ import
class UploadIn(BaseModel):
    filename: str = Field(min_length=1, max_length=200)
    content_base64: str


@router.post("/upload")
def upload(body: UploadIn, user: User = Me):
    """Import a recruiter list (PDF, XLSX, XLS, CSV). A scanned PDF is kept for a follow-up OCR call."""
    name = Path(body.filename).name
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED:
        raise HTTPException(422, "Upload a PDF, Excel (.xlsx/.xls) or CSV file.")
    try:
        data = base64.b64decode(body.content_base64, validate=True)
    except ValueError:
        raise HTTPException(422, "Could not read the file.")
    if not data or len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(422, "File must be under 5 MB.")
    folder = _user_dir(user.id)
    path = folder / f"upload-{secrets.token_hex(8)}{ext}"
    path.write_bytes(data)
    keep = False
    try:
        try:
            result = extract_file(path)
        except UnsupportedFile as e:
            raise HTTPException(415, str(e))
        except Exception as e:
            raise HTTPException(422, f"Could not read the file: {type(e).__name__}: {e}")
        with new_session() as s:
            if result.get("requires_ocr") and ext == ".pdf":
                ms = store.get_settings_row(s, user.id)
                if ms.pending_ocr_path and ms.pending_ocr_path != str(path):
                    Path(ms.pending_ocr_path).unlink(missing_ok=True)
                ms.pending_ocr_path, ms.pending_ocr_name = str(path), name
                s.commit()
                keep = True
                return {"requires_ocr": True, "ocr_available": ocr_available(), "pages": result.get("pages"),
                        "extracted": 0, "inserted": 0, "duplicates": 0, "invalid": 0, "skipped": []}
            stored = store.store_records(s, user.id, result["records"], f"upload:{name}",
                                         check_mx=get_settings().mailer_validate_mx)
            s.commit()
        return {**stored, "requires_ocr": False, "strategy": result.get("strategy"), "pages": result.get("pages"),
                "sheet": result.get("sheet")}
    finally:
        if not keep:
            path.unlink(missing_ok=True)


@router.post("/upload/ocr")
def upload_ocr(user: User = Me):
    """Run OCR on the last uploaded PDF that had no text layer."""
    with new_session() as s:
        ms = store.get_settings_row(s, user.id)
        path, name = ms.pending_ocr_path, ms.pending_ocr_name
        s.commit()
    if not path or not Path(path).is_file():
        raise HTTPException(404, "No scanned PDF waiting for OCR. Upload it again.")
    try:
        result = extract_file(Path(path), ocr=True)
    except OcrUnavailable as e:
        raise HTTPException(501, str(e))
    with new_session() as s:
        stored = store.store_records(s, user.id, result["records"], f"upload:{name} (OCR)")
        ms = store.get_settings_row(s, user.id)
        ms.pending_ocr_path = ms.pending_ocr_name = None
        s.commit()
    Path(path).unlink(missing_ok=True)
    return {**stored, "requires_ocr": False, "strategy": result.get("strategy"), "pages": result.get("pages")}


class RecordIn(BaseModel):
    sno: str | None = Field(default=None, max_length=50)
    name: str | None = Field(default=None, max_length=300)
    email: str = Field(max_length=320)
    title: str | None = Field(default=None, max_length=300)
    company: str | None = Field(default=None, max_length=300)


class ManualIn(BaseModel):
    records: list[RecordIn] = Field(default_factory=list, max_length=store.MAX_MANUAL)
    text: str = Field(default="", max_length=500_000)


@router.post("/recipients", status_code=200)
def add_recipients(body: ManualIn, user: User = Me):
    """Recruiters typed in, or a pasted list (one per line)."""
    records = [r.model_dump() for r in body.records] + parse_text(body.text)
    records = [r for r in records if (r.get("email") or "").strip()]
    if not records:
        raise HTTPException(422, "No email addresses found. Enter at least one email.")
    if len(records) > store.MAX_MANUAL:
        raise HTTPException(422, f"Too many records at once (max {store.MAX_MANUAL}). Upload a file instead.")
    with new_session() as s:
        res = store.store_records(s, user.id, records, "manual", check_mx=get_settings().mailer_validate_mx)
        s.commit()
    return {**res, "message": f"Added {res['inserted']} recruiter(s); {res['duplicates']} duplicate(s) skipped; "
                              f"{res['invalid']} with invalid email."}


@router.post("/recipients/import-contacts")
def import_contacts(user: User = Me):
    """Copy scraped contacts that have an email into the mailer list (deduped, unsubscribes respected)."""
    with new_session() as s:
        records = store.scraped_contact_records(s, user.id)
        res = store.store_records(s, user.id, records, "scraped")
        s.commit()
    return {**res, "message": f"Imported {res['inserted']} scraped contact(s); "
                              f"{res['duplicates']} already in the list."}


# ------------------------------------------------------------------ recipients
@router.get("/recipients")
def list_recipients(search: str | None = Query(None, max_length=200), status: str | None = Query(None, max_length=100),
                    valid: str | None = Query(None, pattern="^(true|false)$"),
                    sort: str = Query("id", max_length=20), dir: str = Query("asc", pattern="^(asc|desc)$"),
                    limit: int = Query(1000, ge=1, le=5000), offset: int = Query(0, ge=0), user: User = Me):
    R = MailerRecipient
    with new_session() as s:
        stmt = select(R).where(R.user_id == user.id)
        if search:
            like = f"%{search}%"
            stmt = stmt.where(or_(R.name.ilike(like), R.email.ilike(like), R.title.ilike(like), R.company.ilike(like)))
        if status:
            wanted = [x for x in status.split(",") if x in STATUSES]
            stmt = stmt.where(R.status.in_(wanted))
        if valid:
            stmt = stmt.where(R.is_valid_email.is_(valid == "true"))
        total = s.scalar(select(func.count()).select_from(stmt.subquery()))
        col = getattr(R, sort if sort in SORTABLE else "id")
        if sort == "sno":  # numeric order for serial numbers like "2" < "10"
            col = func.nullif(func.regexp_replace(R.sno, "[^0-9]", "", "g"), "").cast(Integer)
        order = col.desc().nulls_last() if dir == "desc" else col.asc().nulls_last()
        rows = s.scalars(stmt.order_by(order, R.id.asc()).limit(limit).offset(offset)).all()
        return {"total": total, "items": [_recipient(r) for r in rows]}


class RecipientPatch(BaseModel):
    sno: str | None = Field(default=None, max_length=50)
    name: str | None = Field(default=None, max_length=300)
    email: str | None = Field(default=None, max_length=320)
    title: str | None = Field(default=None, max_length=300)
    company: str | None = Field(default=None, max_length=300)


@router.patch("/recipients/{rid}")
def edit_recipient(rid: int, body: RecipientPatch, user: User = Me):
    with new_session() as s:
        r = _own(s, user, rid)
        if r.status in store.LOCKED:
            raise HTTPException(409, "Record is being sent; pause the campaign first.")
        if r.status == "sent":
            raise HTTPException(409, "This application was already sent and can no longer be edited.")
        for f in ("sno", "name", "title", "company"):
            v = getattr(body, f)
            if v is not None:
                setattr(r, f, v.strip())
        email, valid, error = validate_email(body.email if body.email is not None else r.email,
                                             check_mx=get_settings().mailer_validate_mx)
        if not email:
            raise HTTPException(422, "Email is required.")
        key = dedupe_key(email, r.company, r.title)
        clash = s.scalar(select(MailerRecipient.id).where(MailerRecipient.user_id == user.id,
                                                          MailerRecipient.dedupe_key == key,
                                                          MailerRecipient.id != r.id))
        if clash:
            raise HTTPException(409, "Another record already has the same email, company and title.")
        r.email, r.is_valid_email, r.validation_error, r.dedupe_key = email, valid, error, key
        if store.is_suppressed(s, user.id, email):
            r.status = "unsubscribed"
        elif r.status == "unsubscribed":
            r.status = "pending"
        s.commit()
        s.refresh(r)
        return _recipient(r)


@router.delete("/recipients/{rid}")
def delete_recipient(rid: int, user: User = Me):
    with new_session() as s:
        r = _own(s, user, rid)
        if r.status in store.LOCKED:
            raise HTTPException(409, "Record is being sent and cannot be deleted right now.")
        s.delete(r)
        s.commit()
    return {"deleted": 1}


class IdsIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=5000)


@router.post("/recipients/bulk-delete")
def bulk_delete(body: IdsIn, user: User = Me):
    with new_session() as s:
        res = s.execute(delete(MailerRecipient).where(MailerRecipient.user_id == user.id,
                                                      MailerRecipient.id.in_(body.ids),
                                                      MailerRecipient.status.not_in(store.LOCKED)))
        s.commit()
    return {"deleted": res.rowcount}


class ReasonIn(BaseModel):
    reason: str | None = Field(default=None, max_length=200)


@router.post("/recipients/{rid}/unsubscribe")
def unsubscribe(rid: int, body: ReasonIn | None = None, user: User = Me):
    with new_session() as s:
        r = _own(s, user, rid)
        store.add_suppression(s, user.id, r.email, (body.reason if body else None) or "unsubscribe")
        s.commit()
        s.refresh(r)
        return _recipient(r)


# ------------------------------------------------------------------ suppressions
def _suppressions(s, user_id: int) -> list[dict]:
    rows = s.scalars(select(MailerSuppression).where(MailerSuppression.user_id == user_id)
                     .order_by(MailerSuppression.id.desc())).all()
    return [{"id": x.id, "email": x.email, "reason": x.reason, "created_at": _iso(x.created_at)} for x in rows]


@router.get("/suppressions")
def list_suppressions(user: User = Me):
    with new_session() as s:
        return _suppressions(s, user.id)


class SuppressionIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    reason: str | None = Field(default=None, max_length=200)


@router.post("/suppressions")
def add_suppression(body: SuppressionIn, user: User = Me):
    with new_session() as s:
        store.add_suppression(s, user.id, body.email, body.reason or "manual")
        s.commit()
        return _suppressions(s, user.id)


@router.delete("/suppressions/{email}")
def remove_suppression(email: str, user: User = Me):
    with new_session() as s:
        store.remove_suppression(s, user.id, email)
        s.commit()
        return _suppressions(s, user.id)


# ------------------------------------------------------------------ template
def _template(t) -> dict:
    return {"subject": t.subject, "body_html": t.body_html, "body_text": t.body_text,
            "updated_at": _iso(t.updated_at), "placeholders": PLACEHOLDERS}


@router.get("/template")
def get_template(user: User = Me):
    with new_session() as s:
        t = store.get_template(s, user.id)
        s.commit()
        return _template(t)


class TemplateIn(BaseModel):
    subject: str = Field(max_length=300)
    body_html: str = Field(max_length=50_000)
    body_text: str = Field(default="", max_length=50_000)


@router.put("/template")
def save_template(body: TemplateIn, user: User = Me):
    if not body.subject.strip():
        raise HTTPException(422, "Subject is required.")
    if not body.body_html.strip():
        raise HTTPException(422, "Email body is required.")
    with new_session() as s:
        t = store.get_template(s, user.id)
        t.subject, t.body_html, t.body_text = body.subject.strip(), body.body_html, body.body_text or ""
        s.commit()
        s.refresh(t)
        return _template(t)


@router.post("/template/reset")
def reset_template(user: User = Me):
    with new_session() as s:
        t = store.get_template(s, user.id)
        t.subject, t.body_html, t.body_text = DEFAULT_SUBJECT, DEFAULT_BODY_HTML, ""
        s.commit()
        s.refresh(t)
        return _template(t)


class PreviewIn(BaseModel):
    recipient_id: int | None = None
    template: TemplateIn | None = None


SAMPLE = {"sno": "1", "name": "Jane Doe", "email": "jane.doe@example.com", "title": "Full Stack Developer",
          "company": "Example Corp"}


@router.post("/template/preview")
def preview(body: PreviewIn, user: User = Me):
    with new_session() as s:
        t = body.template if body.template and body.template.subject else store.get_template(s, user.id)
        if body.recipient_id:
            r = _own(s, user, body.recipient_id)
            rec = {"sno": r.sno, "name": r.name, "email": r.email, "title": r.title, "company": r.company}
        else:
            rec = SAMPLE
        es = get_or_create_settings(s, user.id)
        ms = store.get_settings_row(s, user.id)
        sender = Sender(name=es.sender_name or "", phone=ms.sender_phone or "", email=es.gmail_address or "")
        out = render(t.subject, t.body_html, t.body_text, rec, sender)
        s.commit()
        frm = f"{sender.name} <{sender.email or 'Gmail not connected'}>" if sender.name else (sender.email or "")
        warnings = list(out.warnings)
        if not es.resume_filename:
            warnings.append("No resume uploaded yet (Settings → Resume)")
        return {"subject": out.subject, "html": out.html, "text": out.text, "warnings": warnings,
                "to": rec["email"], "from": frm, "attachment": es.resume_filename}


# ------------------------------------------------------------------ settings + stats + history
def _mailer_settings(ms, es) -> dict:
    return {"sender_phone": ms.sender_phone or "", "delay_ms": ms.delay_ms, "batch_size": ms.batch_size,
            "batch_pause_ms": ms.batch_pause_ms, "dry_run": ms.dry_run, "daily_cap": es.daily_cap,
            "sender_name": es.sender_name or "", "gmail_address": es.gmail_address,
            "connected": bool(es.gmail_address and es.app_password_enc), "resume_filename": es.resume_filename,
            "ocr_available": ocr_available()}


@router.get("/settings")
def get_mailer_settings(user: User = Me):
    with new_session() as s:
        ms, es = store.get_settings_row(s, user.id), get_or_create_settings(s, user.id)
        s.commit()
        return _mailer_settings(ms, es)


class MailerSettingsIn(BaseModel):
    sender_phone: str | None = Field(default=None, max_length=40)
    delay_ms: int | None = Field(default=None, ge=0, le=3_600_000)
    batch_size: int | None = Field(default=None, ge=1, le=500)
    batch_pause_ms: int | None = Field(default=None, ge=0, le=24 * 3_600_000)
    dry_run: bool | None = None


@router.put("/settings")
def save_mailer_settings(body: MailerSettingsIn, user: User = Me):
    with new_session() as s:
        ms = store.get_settings_row(s, user.id)
        for f, v in body.model_dump(exclude_none=True).items():
            setattr(ms, f, v.strip() if isinstance(v, str) else v)
        if body.dry_run is False and get_settings().mailer_force_dry_run:
            ms.dry_run = True
            s.commit()
            raise HTTPException(409, "Dry run is forced on by the server (MAILER_FORCE_DRY_RUN).")
        s.commit()
        return _mailer_settings(ms, get_or_create_settings(s, user.id))


@router.get("/stats")
def mailer_stats(user: User = Me):
    with new_session() as s:
        out = store.stats(s, user.id)
        out["sent_today"] = camp.sent_today_total(s, user.id)
        out["daily_cap"] = daily_cap_for(s, user.id)
        return out


@router.get("/history")
def history(status: str | None = Query(None, max_length=20), recipient_id: int | None = None,
            limit: int = Query(200, ge=1, le=1000), user: User = Me):
    with new_session() as s:
        stmt = select(MailerLog).where(MailerLog.user_id == user.id)
        if status:
            stmt = stmt.where(MailerLog.status == status)
        if recipient_id:
            stmt = stmt.where(MailerLog.recipient_id == recipient_id)
        rows = s.scalars(stmt.order_by(MailerLog.id.desc()).limit(limit)).all()
        return [{"id": x.id, "recipient_id": x.recipient_id, "campaign_id": x.campaign_id, "email": x.email,
                 "company": x.company, "title": x.title, "subject": x.subject, "status": x.status, "error": x.error,
                 "message_id": x.message_id, "dry_run": x.dry_run, "attempt": x.attempt,
                 "created_at": _iso(x.created_at)} for x in rows]


# ------------------------------------------------------------------ sending
def _busy(user: User) -> Job | None:
    return manager.running((camp.JOB_KIND,), user_id=user.id)


class SendOneIn(BaseModel):
    confirm: bool = False
    force: bool = False


@router.post("/send-one/{rid}")
def send_one(rid: int, body: SendOneIn, user: User = Me):
    """Send to one recruiter right now (force re-sends to someone already sent)."""
    if not body.confirm:
        raise HTTPException(422, "Confirm sending first.")
    if _busy(user):
        raise HTTPException(409, "A campaign is running. Pause it first.")
    with new_session() as s:
        r = _own(s, user, rid)
        ms = store.get_settings_row(s, user.id)
        dry = ms.dry_run or get_settings().mailer_force_dry_run
        if not dry:
            cap = daily_cap_for(s, user.id)
            if camp.sent_today_total(s, user.id) >= cap:
                raise HTTPException(429, f"Daily limit ({cap}) reached. Try again tomorrow.")
        try:
            ctx = camp.make_context(s, user.id, dry)
        except camp.CampaignError as e:
            raise HTTPException(e.status, str(e))
        try:
            res = camp.send_to(s, ctx, r.id, force=body.force)
        finally:
            if ctx.gmail:
                ctx.gmail.close()
        s.refresh(r)
        return {**res, "dry_run": dry, "recipient": _recipient(r)}


class CampaignIn(BaseModel):
    confirm: bool = False
    recipient_ids: list[int] = Field(min_length=1, max_length=5000)


def _start_job(user_id: int, c: MailerCampaign, ids: list[int]) -> Job:
    cid = c.id
    return manager.start(camp.JOB_KIND, {"campaign_id": cid, "count": len(ids)},
                         lambda j: camp.run(j, user_id, cid, ids), user_id=user_id)


def _snapshot(s, user: User) -> dict:
    camp.recover(s, user.id, manager)
    c = camp.latest(s, user.id)
    job = manager.get(c.job_id) if c and c.job_id else None
    return {"campaign": camp.campaign_dict(c, job), "job": job.summary() if job else None,
            "resumable": bool(c and c.status == "paused")}


@router.get("/campaigns/current")
def current_campaign(user: User = Me):
    with new_session() as s:
        return _snapshot(s, user)


@router.post("/campaigns")
def start_campaign(body: CampaignIn, user: User = Me):
    if not body.confirm:
        raise HTTPException(422, "Confirm sending first.")
    with new_session() as s:
        camp.recover(s, user.id, manager)
        if _busy(user) or s.scalar(select(func.count()).select_from(MailerCampaign).where(
                MailerCampaign.user_id == user.id, MailerCampaign.status.in_(("running", "paused")))):
            raise HTTPException(409, "A campaign is already active. Resume or stop it first.")
        ms = store.get_settings_row(s, user.id)
        dry = ms.dry_run or get_settings().mailer_force_dry_run
        try:
            camp.make_context(s, user.id, dry)  # Gmail + resume present (real sends)
        except camp.CampaignError as e:
            raise HTTPException(e.status, str(e))
        ids = list(dict.fromkeys(body.recipient_ids))
        suppressed = store.suppressed_set(s, user.id)
        rows = s.scalars(select(MailerRecipient).where(MailerRecipient.user_id == user.id,
                                                       MailerRecipient.id.in_(ids))).all()
        eligible = {r.id for r in rows
                    if r.is_valid_email and r.status in ("pending", "failed") and r.email not in suppressed}
        eligible_ids = [i for i in ids if i in eligible]
        if not eligible_ids:
            raise HTTPException(422, "Nothing to send: the selected records are already sent, invalid or unsubscribed.")
        if not dry:
            cap = daily_cap_for(s, user.id)
            if camp.sent_today_total(s, user.id) >= cap:
                raise HTTPException(429, f"Daily limit ({cap}) reached. Try again tomorrow.")
        c = MailerCampaign(user_id=user.id, status="running", total=len(eligible_ids), dry_run=dry,
                           recipient_ids=eligible_ids)
        s.add(c)
        s.flush()
        s.execute(update(MailerRecipient).where(MailerRecipient.id.in_(eligible_ids),
                                                MailerRecipient.status.in_(("pending", "failed")))
                  .values(status="queued"))
        s.commit()
        job = _start_job(user.id, c, eligible_ids)
        c.job_id = job.id
        s.commit()
        out = _snapshot(s, user)
        out["ineligible"] = len(ids) - len(eligible_ids)
        return out


def _own_campaign(s, user: User, cid: int) -> MailerCampaign:
    c = s.get(MailerCampaign, cid)
    if c is None or c.user_id != user.id:
        raise HTTPException(404, "Campaign not found")
    return c


@router.post("/campaigns/{cid}/pause")
def pause_campaign(cid: int, user: User = Me):
    with new_session() as s:
        c = _own_campaign(s, user, cid)
        if c.status != "running":
            raise HTTPException(409, "No running campaign to pause.")
        c.status, c.note = "paused", "Paused by you"
        s.commit()
        job = manager.get(c.job_id) if c.job_id else None
        if job:
            job.stop_requested = True
        return _snapshot(s, user)


@router.post("/campaigns/{cid}/resume")
def resume_campaign(cid: int, user: User = Me):
    with new_session() as s:
        camp.recover(s, user.id, manager)
        c = _own_campaign(s, user, cid)
        if c.status != "paused":
            raise HTTPException(409, "No paused campaign to resume.")
        if _busy(user):
            raise HTTPException(409, "The campaign is still finishing its current email. Try again in a moment.")
        if not c.dry_run:
            cap = daily_cap_for(s, user.id)
            if camp.sent_today_total(s, user.id) >= cap:
                raise HTTPException(429, f"Daily limit ({cap}) reached. Try again tomorrow.")
        try:
            camp.make_context(s, user.id, c.dry_run)
        except camp.CampaignError as e:
            raise HTTPException(e.status, str(e))
        ids = camp.remaining_ids(s, c)
        s.execute(update(MailerRecipient).where(MailerRecipient.user_id == user.id, MailerRecipient.id.in_(ids),
                                                MailerRecipient.status.in_(("pending", "failed")))
                  .values(status="queued"))
        c.status, c.note = "running", None
        s.commit()
        job = _start_job(user.id, c, ids)
        c.job_id = job.id
        s.commit()
        return _snapshot(s, user)


@router.post("/campaigns/{cid}/stop")
def stop_campaign(cid: int, user: User = Me):
    with new_session() as s:
        c = _own_campaign(s, user, cid)
        if c.status not in ("running", "paused"):
            raise HTTPException(409, "No active campaign.")
        job = manager.get(c.job_id) if c.job_id else None
        c.status = "stopped"
        if job and job.status == "running":
            job.stop_requested = True  # the job releases its queued rows when it ends
        else:
            c.finished_at = now()
            camp._release(s, user.id, c.recipient_ids)
        s.commit()
        return _snapshot(s, user)

