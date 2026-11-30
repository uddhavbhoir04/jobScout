"""Job links: apply-link detection per site, the multi-site pipeline (needs TEST_DATABASE_URL), the
API and the Excel export."""
import io
import json
from contextlib import contextmanager
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from jobscout.db.models import Account, JobLink, Platform, ScrapeRun
from jobscout.extract.dates import DateRange, now, resolve
from jobscout.scrapers.base import (
    EASY_APPLY,
    EXTERNAL,
    UNKNOWN,
    BoardBlocked,
    JobListing,
    find_url_in_json,
    target_from_href,
)

NAUKRI_JOB = json.loads((Path(__file__).parent / "fixtures_naukri_job.json").read_text(encoding="utf-8"))


def _job(ext, **kw):
    base = dict(external_id=ext, url=f"https://example.test/{ext}", title=f"Python Dev {ext}", company="Acme",
                location="Pune", experience="2-4 Yrs", posted_at=now(), description="Python role")
    return JobListing(**{**base, **kw})


# ---------------------------------------------------------------- helpers
def test_target_from_href():
    own = ("linkedin.com",)
    redirect = "https://www.linkedin.com/jobs/view/externalApply/123?url=https%3A%2F%2Fcareers.acme.com%2Fjobs%2F9&urlHash=x"
    assert target_from_href(redirect, own) == "https://careers.acme.com/jobs/9"
    assert target_from_href("https://boards.greenhouse.io/acme/jobs/1", own) == "https://boards.greenhouse.io/acme/jobs/1"
    assert target_from_href("https://www.linkedin.com/jobs/view/123/", own) is None
    assert target_from_href("/jobs/view/1", own) is None and target_from_href(None, own) is None


def test_find_url_in_json():
    body = {"jobDetails": {"title": "x", "applyRedirectUrl": "https://acme.darwinbox.in/jobs/1",
                           "other": {"applyUrl": "https://www.naukri.com/apply"}}}
    assert find_url_in_json(body, ("applyRedirectUrl",), ("naukri.com",)) == "https://acme.darwinbox.in/jobs/1"
    assert find_url_in_json({"a": [{"ApplyUrl": "https://x.io/1"}]}, ("applyurl",)) == "https://x.io/1"
    assert find_url_in_json({"applyUrl": "https://www.naukri.com/x"}, ("applyUrl",), ("naukri.com",)) is None


def test_linkedin_search_url_easy_apply_only_by_default():
    from jobscout.apply.linkedin import search_url

    week = resolve("last-7d", None, None)
    assert "f_AL=true" in search_url("python", "Pune", week, [])          # auto apply: unchanged
    assert "f_AL" not in search_url("python", "Pune", week, [], easy_apply_only=False)


# ---------------------------------------------------------------- per-site apply_link (fake pages)
class _El:
    def __init__(self, href=None):
        self.href = href

    @property
    def first(self):
        return self

    def count(self):
        return 1 if self.href is not None else 0

    def get_attribute(self, name, timeout=None):
        return self.href


class _Page:
    def __init__(self, href=None, controls=None):
        self.href, self.controls = href, controls or []

    def locator(self, sel):
        return _El(self.href)

    def evaluate(self, js, *a):
        return self.controls


def _no_pause(monkeypatch, *modules):
    for m in modules:
        monkeypatch.setattr(m, "pause", lambda *a, **k: None)


def test_indeed_apply_link(monkeypatch):
    from jobscout.scrapers import indeed

    _no_pause(monkeypatch, indeed)
    monkeypatch.setattr(indeed.IndeedScraper, "_load_job", lambda self, j: None)

    def scraper(href):
        s = indeed.IndeedScraper.__new__(indeed.IndeedScraper)
        s.ctx, s.page, s.headless = object(), _Page(href), False
        return s

    assert scraper(None).apply_link(_job("1", easy_apply=True)) == (None, EASY_APPLY)
    monkeypatch.setattr(indeed, "follow_url", lambda ctx, url, own: "https://jobs.lever.co/acme/1")
    assert scraper("/applystart?jk=1").apply_link(_job("2", easy_apply=False)) == ("https://jobs.lever.co/acme/1", EXTERNAL)
    monkeypatch.setattr(indeed, "follow_url", lambda ctx, url, own: None)   # didn't load: keep Indeed's redirect
    assert scraper("/applystart?jk=3").apply_link(_job("3", easy_apply=False)) == (
        "https://in.indeed.com/applystart?jk=3", EXTERNAL)
    assert scraper(None).apply_link(_job("4", easy_apply=False)) == (None, UNKNOWN)


def test_naukri_apply_link(monkeypatch):
    from jobscout.scrapers import naukri

    _no_pause(monkeypatch, naukri)
    assert naukri.parse_apply_url(NAUKRI_JOB) is None     # a Naukri-apply job: no outside URL

    def scraper(body, href=None):
        monkeypatch.setattr(naukri.NaukriScraper, "_load_job", lambda self, j: body)
        s = naukri.NaukriScraper.__new__(naukri.NaukriScraper)
        s.page, s.headless = _Page(href), False
        return s

    assert scraper(NAUKRI_JOB).apply_link(_job("1", easy_apply=True)) == (None, EASY_APPLY)
    body = {"jobDetails": {"companyApplyJob": True, "applyRedirectUrl": "https://acme.zohorecruit.in/jobs/1"}}
    assert scraper(body).apply_link(_job("2", easy_apply=False)) == ("https://acme.zohorecruit.in/jobs/1", EXTERNAL)
    monkeypatch.setattr(naukri, "follow_click", lambda page, loc, own: "https://acme.com/careers/7")
    assert scraper({"jobDetails": {}}, href="").apply_link(_job("3", easy_apply=False)) == (
        "https://acme.com/careers/7", EXTERNAL)


def test_linkedin_apply_link(monkeypatch):
    from jobscout.apply import linkedin

    _no_pause(monkeypatch, linkedin)
    monkeypatch.setattr(linkedin.LinkedInApplier, "_open_job", lambda self, j: None)
    clicked = []
    monkeypatch.setattr(linkedin.LinkedInApplier, "_click_through",
                        lambda self, sel: clicked.append(sel) or "https://careers.acme.com/9")

    def applier(controls):
        a = linkedin.LinkedInApplier.__new__(linkedin.LinkedInApplier)
        a.page, a.headless = _Page(controls=controls), False
        return a

    easy = [{"i": 0, "tag": "button", "text": "Easy Apply", "label": "Easy Apply to Python Dev at Acme", "href": ""}]
    assert applier(easy).apply_link(_job("1")) == (None, EASY_APPLY)
    link = [{"i": 0, "tag": "a", "text": "Apply", "label": "Apply on company website",
             "href": "https://www.linkedin.com/redir/redirect/?url=https%3A%2F%2Fjobs.acme.io%2F5"}]
    assert applier(link).apply_link(_job("2")) == ("https://jobs.acme.io/5", EXTERNAL) and not clicked
    button = [{"i": 3, "tag": "button", "text": "Apply", "label": "Apply to Python Dev on company website", "href": ""}]
    assert applier(button).apply_link(_job("3")) == ("https://careers.acme.com/9", EXTERNAL)
    assert clicked == ["[data-jobscout-apply='3']"]
    assert applier([]).apply_link(_job("4")) == (None, UNKNOWN)


# ---------------------------------------------------------------- pipeline (DB)
@pytest.fixture(autouse=True)
def fernet(monkeypatch):
    from cryptography.fernet import Fernet

    from jobscout.config import get_settings

    monkeypatch.setattr(get_settings(), "fernet_key", Fernet.generate_key().decode())


class FakeSite:
    def __init__(self, jobs, links=None, blocked=False, login_ok=True):
        self.jobs, self.links, self.blocked, self.login_ok = jobs, links or {}, blocked, login_ok
        self.opened = []

    def ensure_logged_in(self, email, password, allow_manual):
        return self.login_ok

    def search(self, keyword, location, date_range, work_types):
        if self.blocked:
            raise BoardBlocked("Naukri refused the browser (Access Denied).")
        for j in self.jobs:
            j.search_tag = keyword
            yield j

    def apply_link(self, job):
        self.opened.append(job.external_id)
        if job.external_id == "senior":
            job.description = "We need 8+ years of Python"
        return self.links.get(job.external_id, (None, EASY_APPLY))


def _user(session, *platforms):
    from jobscout.security.crypto import encrypt
    from jobscout.security.users import create_user

    uid = create_user(session, "u@example.com", "password123").id
    for p in platforms:
        session.add(Account(user_id=uid, platform=p, login_email=f"me@{p.value}.com", password_enc=encrypt("pw")))
    session.commit()
    return uid


def _run(uid, sites: dict, **kw):
    from jobscout.pipeline.links import run_link_search

    @contextmanager
    def factory(platform, account, headless):
        yield sites[platform]

    week = DateRange("last-7d", now() - timedelta(days=7), now())
    args = dict(user_id=uid, platforms=list(sites), keywords=["python"], date_range=week, limit=10,
                location="Pune", work_types=["hybrid", "on-site"], site_factory=factory)
    events = []
    return run_link_search(**{**args, **kw}, on_event=events.append), events


def _links(session, uid):
    session.expire_all()
    return {(j.platform.value, j.external_id): j for j in session.scalars(select(JobLink).where(JobLink.user_id == uid))}


def test_saves_every_site_with_links_and_skips_known(session):
    uid = _user(session, Platform.linkedin)
    li = FakeSite([_job("1"), _job("2"), _job("senior", experience=None)],
                  links={"2": ("https://careers.acme.com/2", EXTERNAL)})
    nk = FakeSite([_job("1"), _job("chennai", location="Chennai")])
    res, events = _run(uid, {Platform.linkedin: li, Platform.naukri: nk}, exp_max=5)
    assert [s.saved for s in res.sites] == [2, 1]
    assert li.opened == ["1", "2", "senior"] and nk.opened == ["1"]       # Chennai filtered before opening
    assert res.total.skipped == {"experience outside your range": 1, "location doesn't match": 1}
    links = _links(session, uid)
    assert set(links) == {("linkedin", "1"), ("linkedin", "2"), ("naukri", "1")}
    assert links[("linkedin", "2")].apply_url == "https://careers.acme.com/2"
    assert links[("linkedin", "2")].apply_type == EXTERNAL and links[("linkedin", "1")].apply_type == EASY_APPLY
    runs = [session.get(ScrapeRun, i) for i in res.run_ids]
    assert [(r.kind, r.platform, r.posts_saved) for r in runs] == [("links", Platform.linkedin, 2),
                                                                   ("links", Platform.naukri, 1)]
    saved = [e for e in events if e["status"] == "saved"]
    assert saved[1]["apply_url"] == "https://careers.acme.com/2" and saved[1]["kind"] == "link"

    li2 = FakeSite([_job("1"), _job("3")])
    res2, _ = _run(uid, {Platform.linkedin: li2})
    assert li2.opened == ["3"] and res2.total.skipped == {"already saved": 1}


def test_limit_is_per_site(session):
    uid = _user(session)
    nk, ind = FakeSite([_job(str(i)) for i in range(5)]), FakeSite([_job(str(i)) for i in range(5)])
    res, _ = _run(uid, {Platform.naukri: nk, Platform.indeed: ind}, limit=2)
    assert [s.saved for s in res.sites] == [2, 2] and res.total.collected == 4
    assert all(s.stop_reason == "target reached" for s in res.sites)


def test_blocked_site_doesnt_stop_the_others(session):
    uid = _user(session)
    res, _ = _run(uid, {Platform.naukri: FakeSite([], blocked=True), Platform.indeed: FakeSite([_job("1")])})
    assert res.sites[0].stop_reason.startswith("Naukri refused") and res.sites[1].saved == 1


def test_stop_ends_the_whole_run(session):
    uid = _user(session)
    calls = {"n": 0}

    def should_stop():
        calls["n"] += 1
        return calls["n"] > 3

    res, _ = _run(uid, {Platform.naukri: FakeSite([_job(str(i)) for i in range(5)]),
                        Platform.indeed: FakeSite([_job("x")])}, should_stop=should_stop)
    assert res.total.stopped and len(res.sites) == 1 and res.stop_reason == "stopped by you"


def test_linkedin_needs_an_account(session):
    uid = _user(session)
    with pytest.raises(ValueError, match="Connect a LinkedIn account"):
        _run(uid, {Platform.linkedin: FakeSite([_job("1")])})


def test_linkedin_login_failure_moves_on(session):
    uid = _user(session, Platform.linkedin)
    res, _ = _run(uid, {Platform.linkedin: FakeSite([_job("1")], login_ok=False),
                        Platform.indeed: FakeSite([_job("1")])})
    assert "couldn't log in" in res.sites[0].stop_reason and res.sites[0].saved == 0
    assert res.sites[1].saved == 1 and res.total.failed_accounts == ["me@linkedin.com"]


# ---------------------------------------------------------------- API + Excel (DB)
@pytest.fixture
def client(db):
    from jobscout.web.app import app

    def make(email):
        c = TestClient(app)
        assert c.post("/api/auth/register", json={"email": email, "password": "password123"}).status_code == 201
        return c
    return make


def test_start_checks(client):
    c = client("a@x.io")
    assert c.post("/api/links", json={"sources": [], "keywords": ["python"]}).status_code == 422
    assert c.post("/api/links", json={"sources": ["naukri"], "keywords": []}).status_code == 422
    assert c.post("/api/links", json={"sources": ["telegram"], "keywords": ["python"]}).status_code == 422
    assert c.post("/api/links", json={"sources": ["naukri"], "keywords": ["python"], "limit": 101}).status_code == 422
    r = c.post("/api/links", json={"sources": ["naukri", "linkedin"], "keywords": ["python"]})
    assert r.status_code == 422 and "Connect a LinkedIn account" in r.json()["detail"]


def test_list_and_excel_export(client):
    from openpyxl import load_workbook

    from jobscout.db.models import User
    from jobscout.db.session import new_session

    alice, bob = client("alice@x.io"), client("bob@x.io")
    with new_session() as s:
        uid = s.scalar(select(User.id).where(User.email == "alice@x.io"))
        runs = [ScrapeRun(user_id=uid, kind="links", platform=p, hashtags=["python"], date_filter="last-7d",
                          requested_limit=5) for p in (Platform.naukri, Platform.indeed)]
        s.add_all(runs)
        s.flush()
        s.add_all([
            JobLink(user_id=uid, platform=Platform.naukri, external_id="1", title="Python Dev", company="Acme",
                    job_url="https://www.naukri.com/job-1", apply_url="https://careers.acme.com/1",
                    apply_type="external", posted_at=now(), keyword="python", run_id=runs[0].id),
            JobLink(user_id=uid, platform=Platform.indeed, external_id="2", title="=HYPERLINK(\"x\")",
                    job_url="https://in.indeed.com/viewjob?jk=2", apply_type="easy_apply", run_id=runs[1].id),
        ])
        s.commit()
        run_ids = [r.id for r in runs]

    assert alice.get("/api/links").json()["total"] == 2
    assert [i["title"] for i in alice.get("/api/links?platform=naukri").json()["items"]] == ["Python Dev"]
    assert bob.get("/api/links").json()["total"] == 0
    assert bob.get(f"/api/links.xlsx?run_id={run_ids[0]}").status_code == 404

    r = alice.get(f"/api/links.xlsx?run_id={run_ids[0]}&run_id={run_ids[1]}")
    assert r.status_code == 200 and "job-links-run-" in r.headers["content-disposition"]
    ws = load_workbook(io.BytesIO(r.content)).active
    rows = list(ws.iter_rows(values_only=True))
    assert rows[0][:3] == ("SNo", "Site", "Job title") and rows[0][-3:] == ("Job link", "Apply link", "Keyword")
    assert rows[1][1] == "Naukri" and rows[1][9] == "Company site" and rows[1][11] == "https://careers.acme.com/1"
    assert ws.cell(row=2, column=12).hyperlink.target == "https://careers.acme.com/1"
    assert rows[2][2] == ' =HYPERLINK("x")' and rows[2][9] == "Easy Apply" and rows[2][11] is None
    only_first = load_workbook(io.BytesIO(alice.get(f"/api/links.xlsx?run_id={run_ids[0]}").content)).active
    assert only_first.max_row == 2

    link_id = alice.get("/api/links?platform=indeed").json()["items"][0]["id"]
    assert bob.delete(f"/api/links/{link_id}").status_code == 404
    assert alice.delete(f"/api/links/{link_id}").status_code == 204
    assert alice.get("/api/links").json()["total"] == 1
