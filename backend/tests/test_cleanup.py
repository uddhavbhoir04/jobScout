"""db cleanup: what goes, and what is always kept (needs TEST_DATABASE_URL)."""
from datetime import timedelta

from sqlalchemy import func, select, update

from jobscout.db import repo
from jobscout.db.cleanup import delete_items, find, size_report
from jobscout.db.models import (
    Application,
    ApplyStatus,
    Contact,
    EmailOutreach,
    EmailStatus,
    Platform,
    Post,
    RunStatus,
    ScrapeRun,
    UserSession,
)
from jobscout.extract.dates import now
from jobscout.pipeline.scrape import save_contacts
from jobscout.security.users import create_user


def _post(s, uid, ext, emails=(), phones=(), days_old=0, run_id=None):
    p = repo.insert_post(s, user_id=uid, platform=Platform.linkedin, external_id=ext, description="x" * 500,
                         emails=list(emails), phones=list(phones), run_id=run_id)
    if days_old:
        s.execute(update(Post).where(Post.id == p.id).values(scraped_at=now() - timedelta(days=days_old)))
    return p


def _setup(s):
    uid = create_user(s, "u@example.com", "password123").id
    run_empty = ScrapeRun(user_id=uid, platform=Platform.linkedin, account_ids=[], hashtags=[], date_filter="x",
                          requested_limit=5, status=RunStatus.completed, posts_saved=0, finished_at=now())
    run_live = ScrapeRun(user_id=uid, platform=Platform.linkedin, account_ids=[], hashtags=[], date_filter="x",
                         requested_limit=5, status=RunStatus.running, posts_saved=0)
    run_kept = ScrapeRun(user_id=uid, platform=Platform.linkedin, account_ids=[], hashtags=[], date_filter="x",
                         requested_limit=5, status=RunStatus.completed, posts_saved=2, finished_at=now())
    s.add_all([run_empty, run_live, run_kept])
    s.flush()
    good = _post(s, uid, "good", emails=["hr@acme.io"], run_id=run_kept.id)
    bare = _post(s, uid, "bare")                                    # no email/phone: goes
    named = _post(s, uid, "named")                                  # name-only contact, emailed by hand: kept
    old = _post(s, uid, "old", emails=["old@acme.io"], days_old=400)
    save_contacts(s, uid, good.id, "Asha", ["hr@acme.io"], [])
    save_contacts(s, uid, bare.id, "Nobody", [], [])                # name-only contact: goes
    save_contacts(s, uid, named.id, "Ravi", [], [])
    save_contacts(s, uid, old.id, None, ["old@acme.io"], [])
    ravi = s.scalar(select(Contact).where(Contact.name == "Ravi"))
    s.execute(update(EmailOutreach).where(EmailOutreach.contact_id == ravi.id).values(status=EmailStatus.drafted))
    for i, st in enumerate((ApplyStatus.failed, ApplyStatus.dry_run, ApplyStatus.applied, ApplyStatus.needs_you)):
        s.add(Application(user_id=uid, platform=Platform.linkedin, external_id=str(i), status=st, questions=[]))
    s.add_all([UserSession(user_id=uid, token_hash="a" * 64, expires_at=now() - timedelta(days=1)),
               UserSession(user_id=uid, token_hash="b" * 64, expires_at=now() + timedelta(days=1))])
    s.commit()
    return uid


def test_find_and_delete(session):
    _setup(session)
    items = {i.key: i for i in find(session)}
    assert len(items["posts_no_contact"].ids) == 1          # "bare"; "named" is kept (drafted email)
    assert len(items["contacts_name_only"].ids) == 1        # "Nobody"; Ravi is kept
    assert len(items["runs_empty"].ids) == 1                # not the running one, not the one with posts
    assert len(items["applications_dead"].ids) == 2         # failed + dry run
    assert len(items["sessions_expired"].ids) == 1
    assert "posts_old" not in items                         # only with --older-than
    assert items["posts_no_contact"].bytes > 500

    done = delete_items(session, list(items.values()))
    assert done == {"posts_no_contact": 1, "contacts_name_only": 1, "runs_empty": 1, "applications_dead": 2,
                    "sessions_expired": 1}
    assert sorted(session.scalars(select(Post.external_id))) == ["good", "named", "old"]
    assert sorted(session.scalars(select(Contact.name).where(Contact.name.is_not(None)))) == ["Asha", "Ravi"]
    assert session.scalar(select(func.count()).select_from(EmailOutreach)) == 3   # Nobody's outreach went with it
    assert sorted(a.value for a in session.scalars(select(Application.status))) == ["applied", "needs_you"]
    assert session.scalar(select(func.count()).select_from(ScrapeRun)) == 2
    assert {i.key: len(i.ids) for i in find(session)}["posts_no_contact"] == 0     # nothing left to do


def test_older_than_keeps_emailed_contacts_posts(session):
    _setup(session)
    old = {i.key: i for i in find(session, older_than_days=180)}["posts_old"]
    assert len(old.ids) == 1
    # once you've emailed the old post's contact, the post is kept
    c = session.scalar(select(Contact).where(Contact.email == "old@acme.io"))
    session.execute(update(EmailOutreach).where(EmailOutreach.contact_id == c.id).values(status=EmailStatus.sent))
    session.commit()
    assert {i.key: i for i in find(session, older_than_days=180)}["posts_old"].ids == []


def test_size_report(session):
    total, tables = size_report(session)
    assert total > 0 and "posts" in {t[0] for t in tables}
