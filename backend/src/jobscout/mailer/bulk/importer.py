"""One-off import of the standalone job-mailer app's SQLite database into a user's bulk mailer."""
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from jobscout.db.models import MailerLog, MailerRecipient, MailerSuppression
from jobscout.db.session import new_session
from jobscout.mailer.bulk import store
from jobscout.mailer.bulk.validate import dedupe_key, normalize_email

_STATUS = {"queued": "pending", "sending": "pending"}  # nothing is in flight after a move


def _ts(v) -> datetime | None:
    """job-mailer stored UTC as 'YYYY-MM-DD HH:MM:SS' (sqlite datetime('now')) or ISO strings."""
    if not v:
        return None
    try:
        dt = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _rows(db: sqlite3.Connection, table: str) -> list[sqlite3.Row]:
    try:
        return db.execute(f"SELECT * FROM {table} ORDER BY id").fetchall()  # noqa: S608 (fixed table names)
    except sqlite3.OperationalError:
        return []


def import_job_mailer(path: Path, user_id: int, with_template: bool = True) -> dict[str, int]:
    src = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row
    counts = {"recruiters": 0, "duplicates": 0, "unsubscribes": 0, "history rows": 0}
    try:
        try:  # key/value table (no id column)
            raw = src.execute("SELECT key, value FROM settings").fetchall()
        except sqlite3.OperationalError:
            raw = []
        settings = {}
        for r in raw:
            try:
                settings[r["key"]] = json.loads(r["value"]) if r["value"] is not None else None
            except ValueError:
                settings[r["key"]] = r["value"]
        with new_session() as s:
            id_map: dict[int, int] = {}
            for r in _rows(src, "recruiters"):
                email = normalize_email(r["email"])
                key = dedupe_key(email, r["company"] or "", r["title"] or "")
                res = s.execute(pg_insert(MailerRecipient).values(
                    user_id=user_id, sno=(str(r["sno"]) if r["sno"] not in (None, "") else None),
                    name=r["name"] or "", email=email, title=r["title"] or "", company=r["company"] or "",
                    dedupe_key=key, is_valid_email=bool(r["is_valid_email"]), validation_error=r["validation_error"],
                    status=_STATUS.get(r["status"], r["status"] or "pending"), attempts=r["attempts"] or 0,
                    last_error=r["last_error"], sent_at=_ts(r["sent_at"]), message_id=r["message_id"],
                    dry_run_sent=bool(r["dry_run_sent"]), source=f"job-mailer:{r['source_file'] or 'import'}",
                    created_at=_ts(r["created_at"]) or datetime.now(timezone.utc),
                ).on_conflict_do_nothing(constraint="uq_mailer_recipients_user_dedupe").returning(MailerRecipient.id))
                new_id = res.scalar()
                if new_id is None:
                    counts["duplicates"] += 1
                    new_id = s.scalar(select(MailerRecipient.id).where(MailerRecipient.user_id == user_id,
                                                                       MailerRecipient.dedupe_key == key))
                else:
                    counts["recruiters"] += 1
                id_map[r["id"]] = new_id

            for r in _rows(src, "suppression_list"):
                res = s.execute(pg_insert(MailerSuppression).values(
                    user_id=user_id, email=normalize_email(r["email"]), reason=r["reason"],
                    created_at=_ts(r["created_at"]) or datetime.now(timezone.utc),
                ).on_conflict_do_nothing(constraint="uq_mailer_suppressions_user_email").returning(MailerSuppression.id))
                counts["unsubscribes"] += 1 if res.scalar() else 0

            for r in _rows(src, "email_logs"):
                s.add(MailerLog(user_id=user_id, recipient_id=id_map.get(r["recruiter_id"]), campaign_id=None,
                                email=r["email"], company=r["company"], title=r["title"], subject=r["subject"],
                                status=r["status"], error=r["error"], message_id=r["message_id"],
                                dry_run=bool(r["dry_run"]), attempt=r["attempt"] or 1,
                                created_at=_ts(r["created_at"]) or datetime.now(timezone.utc)))
                counts["history rows"] += 1

            if with_template:
                tpls = [t for t in _rows(src, "email_templates") if t["is_default"]] or _rows(src, "email_templates")
                if tpls:
                    t = store.get_template(s, user_id)
                    t.subject, t.body_html, t.body_text = tpls[0]["subject"], tpls[0]["body_html"], tpls[0]["body_text"] or ""
                    counts["templates"] = 1

            ms = store.get_settings_row(s, user_id)
            if settings.get("senderPhone"):
                ms.sender_phone = str(settings["senderPhone"])
            for src_key, attr in (("delayMs", "delay_ms"), ("batchSize", "batch_size"), ("batchPauseMs", "batch_pause_ms")):
                if isinstance(settings.get(src_key), (int, float)):
                    setattr(ms, attr, int(settings[src_key]))
            for sup in s.scalars(select(MailerSuppression.email).where(MailerSuppression.user_id == user_id)).all():
                store.add_suppression(s, user_id, sup)  # mark matching recruiters unsubscribed
            s.commit()
    finally:
        src.close()
    return counts
