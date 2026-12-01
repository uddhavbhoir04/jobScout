"""Bulk mailer through the API against a local fake SMTP server (no real Gmail)."""
import base64
import sqlite3
import time
from email import message_from_bytes, policy

import pytest

from test_email_api import GOOD_PW, _add_contacts, _signup, app_client, smtp  # noqa: F401 (fixtures)


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    from jobscout.mailer.bulk import campaign

    monkeypatch.setattr(campaign, "RETRY_BASE_SECONDS", 0.01)


def _wait(job_id, timeout=30):
    from jobscout.web.jobs import manager

    end = time.time() + timeout
    while time.time() < end and manager.get(job_id).status == "running":
        time.sleep(0.05)
    return manager.get(job_id)


def _connect(c, cap=50):
    c.put("/api/email/settings", json={"gmail_address": "me@gmail.com", "app_password": GOOD_PW, "sender_name": "Alex",
                                       "daily_cap": cap})
    pdf = base64.b64encode(b"%PDF-1.4 fake resume").decode()
    c.post("/api/email/settings/resume", json={"filename": "CV.pdf", "content_base64": pdf})


def _paste(c, text):
    r = c.post("/api/mailer/recipients", json={"text": text})
    assert r.status_code == 200, r.text
    return r.json()


def test_free_user_is_blocked(app_client):  # noqa: F811
    c = app_client()
    _signup(c, "free@example.com", paid=False)
    for method, path in [("get", "/api/mailer/recipients"), ("get", "/api/mailer/stats"), ("post", "/api/mailer/campaigns"),
                         ("get", "/api/mailer/template"), ("post", "/api/mailer/recipients/import-contacts")]:
        assert getattr(c, method)(path).status_code == 403, path


def test_import_dedupe_and_scraped_contacts(app_client):  # noqa: F811
    c = app_client()
    uid = _signup(c, "me@example.com")
    r = _paste(c, "Name, Email, Title, Company\nSam, sam@acme.io, Dev, Acme\nSam, SAM@acme.io, Dev, Acme\nBad, bad@acme, Dev, Acme")
    assert (r["inserted"], r["duplicates"], r["invalid"]) == (2, 1, 1)

    csv = base64.b64encode(b"Email,Company,Position\nhr@globex.io,Globex,QA\n").decode()
    up = c.post("/api/mailer/upload", json={"filename": "list.csv", "content_base64": csv}).json()
    assert up["inserted"] == 1 and up["strategy"] == "header"
    assert c.post("/api/mailer/upload", json={"filename": "x.exe", "content_base64": csv}).status_code == 422

    _add_contacts(uid, ["recruiter@initech.io", "sam@acme.io"])
    imp = c.post("/api/mailer/recipients/import-contacts").json()
    assert imp["inserted"] == 2  # sam@acme.io from a post has a different title/company -> separate application
    again = c.post("/api/mailer/recipients/import-contacts").json()
    assert again["inserted"] == 0 and again["duplicates"] == 2
    items = c.get("/api/mailer/recipients?search=initech").json()["items"]
    assert items[0]["source"] == "scraped" and items[0]["title"] == "Python Developer"

    st = c.get("/api/mailer/stats").json()
    assert st["invalid_emails"] == 1 and st["duplicates"] >= 3


def test_campaign_sends_html_with_resume_and_shares_daily_cap(smtp, app_client):  # noqa: F811
    c = app_client()
    _signup(c, "me@example.com")
    _connect(c, cap=2)
    c.put("/api/mailer/settings", json={"dry_run": False, "delay_ms": 0, "sender_phone": "+91 99"})
    c.put("/api/mailer/template", json={"subject": "{{Title}} at {{Company}}",
                                        "body_html": "<p>Dear {{Name}}, {{SenderName}} {{SenderPhone}}</p>"})
    _paste(c, "Sam, sam@acme.io, Dev, Acme\nreject@acme.io, , QA, Acme\nKim, kim@acme.io, PM, Acme\nUnsub, u@acme.io, X, Y")
    rows = {r["email"]: r for r in c.get("/api/mailer/recipients").json()["items"]}
    c.post(f"/api/mailer/recipients/{rows['u@acme.io']['id']}/unsubscribe", json={})

    snap = c.post("/api/mailer/campaigns", json={"confirm": True, "recipient_ids": [r["id"] for r in rows.values()]}).json()
    assert snap["ineligible"] == 1 and snap["campaign"]["total"] == 3
    job = _wait(snap["campaign"]["job_id"])
    assert job.status == "done", job.events

    camp = c.get("/api/mailer/campaigns/current").json()["campaign"]
    # cap 2: sam sent, reject failed (permanent), kim sent -> 2 real sends; reject doesn't count
    assert (camp["sent"], camp["failed"]) == (2, 1) and camp["status"] == "completed"
    msg = message_from_bytes(next(m for m in smtp.messages if m.rcpt_tos == ["sam@acme.io"]).content, policy=policy.default)
    assert msg["Subject"] == "Dev at Acme" and msg["List-Unsubscribe"] == "<mailto:me@gmail.com?subject=unsubscribe>"
    html = next(p for p in msg.walk() if p.get_content_type() == "text/html").get_content()
    assert "Dear Sam, Alex +91 99" in html
    assert [p.get_filename() for p in msg.walk() if p.get_filename()] == ["CV.pdf"]
    assert not any(m.rcpt_tos == ["u@acme.io"] for m in smtp.messages)

    # the shared daily cap (2) is used up: AI outreach and further bulk sends are refused today
    assert c.get("/api/email/stats").json()["sent_today"] == 2
    st = c.get("/api/mailer/stats").json()
    assert st["sent_today"] == 2 and st["daily_cap"] == 2
    failed_id = rows["reject@acme.io"]["id"]
    assert c.post("/api/mailer/campaigns", json={"confirm": True, "recipient_ids": [failed_id]}).status_code == 429

    # sent rows are locked; re-sending needs force
    sam = rows["sam@acme.io"]["id"]
    assert c.patch(f"/api/mailer/recipients/{sam}", json={"name": "Samuel"}).status_code == 409
    hist = c.get("/api/mailer/history").json()
    assert {h["status"] for h in hist} >= {"sent", "failed"}


def test_dry_run_pause_resume_stop(smtp, app_client):  # noqa: F811
    c = app_client()
    _signup(c, "me@example.com")
    c.put("/api/mailer/settings", json={"delay_ms": 400, "batch_size": 50})  # dry run is the default
    _paste(c, "\n".join(f"p{i}@acme.io, , Role{i}, Acme" for i in range(5)))
    ids = [r["id"] for r in c.get("/api/mailer/recipients").json()["items"]]

    snap = c.post("/api/mailer/campaigns", json={"confirm": True, "recipient_ids": ids}).json()
    cid, job_id = snap["campaign"]["id"], snap["campaign"]["job_id"]
    assert snap["campaign"]["dry_run"] is True
    # a second campaign can't start while one is active
    assert c.post("/api/mailer/campaigns", json={"confirm": True, "recipient_ids": ids}).status_code == 409
    time.sleep(0.3)
    assert c.post(f"/api/mailer/campaigns/{cid}/pause").json()["campaign"]["status"] == "paused"
    _wait(job_id)
    paused = c.get("/api/mailer/campaigns/current").json()
    assert paused["resumable"] and paused["campaign"]["processed"] < 5

    snap = c.post(f"/api/mailer/campaigns/{cid}/resume").json()
    assert snap["campaign"]["status"] == "running"
    _wait(snap["campaign"]["job_id"])
    done = c.get("/api/mailer/campaigns/current").json()["campaign"]
    assert done["status"] == "completed" and done["sent"] == 5
    assert smtp.messages == []  # dry run: nothing really sent
    rows = c.get("/api/mailer/recipients").json()["items"]
    assert all(r["status"] == "pending" and r["dry_run_sent"] for r in rows)
    assert c.get("/api/mailer/stats").json()["sent_today"] == 0  # dry runs don't use the cap

    # stop: queued rows go back to pending
    snap = c.post("/api/mailer/campaigns", json={"confirm": True, "recipient_ids": ids}).json()
    c.post(f"/api/mailer/campaigns/{snap['campaign']['id']}/stop")
    _wait(snap["campaign"]["job_id"])
    assert c.get("/api/mailer/campaigns/current").json()["campaign"]["status"] == "stopped"
    assert {r["status"] for r in c.get("/api/mailer/recipients").json()["items"]} == {"pending"}


def test_isolation_between_users(app_client):  # noqa: F811
    a, b = app_client(), app_client()
    _signup(a, "a@example.com")
    _signup(b, "b@example.com")
    _paste(a, "x@acme.io")
    rid = a.get("/api/mailer/recipients").json()["items"][0]["id"]
    assert b.get("/api/mailer/recipients").json()["total"] == 0
    assert b.patch(f"/api/mailer/recipients/{rid}", json={"name": "z"}).status_code == 404
    assert b.delete(f"/api/mailer/recipients/{rid}").status_code == 404
    assert b.post(f"/api/mailer/send-one/{rid}", json={"confirm": True}).status_code == 404


def test_import_job_mailer_sqlite(app_client, tmp_path):  # noqa: F811
    c = app_client()
    uid = _signup(c, "me@example.com")
    db = sqlite3.connect(tmp_path / "app.db")
    db.executescript("""
      CREATE TABLE recruiters (id INTEGER PRIMARY KEY, sno TEXT, name TEXT, email TEXT, title TEXT, company TEXT,
        dedupe_key TEXT, is_valid_email INTEGER, validation_error TEXT, status TEXT, attempts INTEGER, last_error TEXT,
        sent_at TEXT, message_id TEXT, dry_run_sent INTEGER, source_file TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE suppression_list (id INTEGER PRIMARY KEY, email TEXT, reason TEXT, created_at TEXT);
      CREATE TABLE email_templates (id INTEGER PRIMARY KEY, name TEXT, subject TEXT, body_html TEXT, body_text TEXT,
        is_default INTEGER, updated_at TEXT);
      CREATE TABLE email_logs (id INTEGER PRIMARY KEY, recruiter_id INTEGER, campaign_id INTEGER, email TEXT, company TEXT,
        title TEXT, subject TEXT, status TEXT, error TEXT, message_id TEXT, dry_run INTEGER, attempt INTEGER, created_at TEXT);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO recruiters VALUES (1,'1','Sam','sam@acme.io','Dev','Acme','k',1,NULL,'sent',1,NULL,'2026-11-30 10:00:00','<m@x>',0,'a.xlsx','2026-11-29 10:00:00','');
      INSERT INTO recruiters VALUES (2,'2','Kim','kim@acme.io','PM','Acme','k2',1,NULL,'queued',0,NULL,NULL,NULL,0,'a.xlsx','2026-11-29 10:00:00','');
      INSERT INTO suppression_list VALUES (1,'kim@acme.io','unsubscribe','2026-11-29 10:00:00');
      INSERT INTO email_templates VALUES (1,'Default','My {{Title}}','<p>Hi {{Name}}</p>','',1,'');
      INSERT INTO email_logs VALUES (1,1,1,'sam@acme.io','Acme','Dev','My Dev','sent',NULL,'<m@x>',0,1,'2026-11-30 10:00:00');
      INSERT INTO settings VALUES ('senderPhone','"+91 99"'), ('delayMs','45000');
    """)
    db.commit()
    db.close()
    from jobscout.mailer.bulk.importer import import_job_mailer

    counts = import_job_mailer(tmp_path / "app.db", uid)
    assert counts["recruiters"] == 2 and counts["unsubscribes"] == 1 and counts["history rows"] == 1
    rows = {r["email"]: r for r in c.get("/api/mailer/recipients").json()["items"]}
    assert rows["sam@acme.io"]["status"] == "sent" and rows["kim@acme.io"]["status"] == "unsubscribed"
    assert c.get("/api/mailer/template").json()["subject"] == "My {{Title}}"
    s = c.get("/api/mailer/settings").json()
    assert s["sender_phone"] == "+91 99" and s["delay_ms"] == 45000
    assert import_job_mailer(tmp_path / "app.db", uid)["recruiters"] == 0  # idempotent
