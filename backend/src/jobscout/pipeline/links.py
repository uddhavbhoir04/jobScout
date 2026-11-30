"""Job links: search LinkedIn / Naukri / Indeed -> filter -> save each job with where to apply.

Unlike Find leads (which keeps only jobs with a recruiter email) every job that passes the filters
is saved, with its page on the site and, for jobs applied to off-site, the company's apply page.
Nothing is applied to.

The ticked sites are searched one after another, each with its own ScrapeRun (kind "links") and its
own target. A site that blocks the browser or can't log in ends only that site's search; Stop ends
the whole run. Jobs already saved by an earlier run are skipped.

LinkedIn's job search needs a logged-in account; Naukri and Indeed use one when there is one and
search as a guest otherwise.
"""
import logging
from dataclasses import dataclass, field
from datetime import timedelta

from sqlalchemy import inspect, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.dialects.postgresql import insert as pg_insert

from jobscout.browser.manager import open_context
from jobscout.config import get_settings
from jobscout.db.models import JobLink, Platform, RunStatus, ScrapeRun
from jobscout.db.session import new_session
from jobscout.extract.dates import DateRange, now
from jobscout.pipeline.boards import BoardFilters, _BrowserScraper, listing_header, log_in, plan_searches
from jobscout.pipeline.scrape import MAX_LIMIT, ScrapeResult, load_accounts
from jobscout.pipeline.telegram import normalise_keywords
from jobscout.scrapers.base import BoardBlocked, JobListing, LoginRequired

log = logging.getLogger(__name__)

SITES = (Platform.linkedin, Platform.naukri, Platform.indeed)
SITE_NAME = {Platform.linkedin: "LinkedIn", Platform.naukri: "Naukri", Platform.indeed: "Indeed"}
NEEDS_ACCOUNT = (Platform.linkedin,)
MAX_CHECKED = 600   # per site: stop a search that can never fill its target


@dataclass
class SiteResult:
    platform: Platform
    run_id: int
    scanned: int = 0
    saved: int = 0
    stop_reason: str = ""
    skipped: dict[str, int] = field(default_factory=dict)

    def as_dict(self) -> dict:
        """Same shape as the "All sites" search's SiteOutcome in the frontend."""
        return {"site": self.platform.value, "name": SITE_NAME[self.platform], "run_id": self.run_id,
                "scanned": self.scanned, "collected": self.saved, "stop_reason": self.stop_reason,
                "skipped": False, "skip_reasons": self.skipped}


@dataclass
class LinksResult:
    sites: list[SiteResult] = field(default_factory=list)
    total: ScrapeResult = field(default_factory=lambda: ScrapeResult(run_id=0))   # all sites together

    @property
    def run_ids(self) -> list[int]:
        return [s.run_id for s in self.sites]

    @property
    def stop_reason(self) -> str:
        if self.total.stopped:
            return "stopped by you"
        return "; ".join(f"{SITE_NAME[s.platform]}: {s.stop_reason}" for s in self.sites)


def preflight(session, user_id: int, platforms: list[Platform]) -> str | None:
    """Why a run can't start (a site that needs an account has none), or None."""
    for p in platforms:
        if p in NEEDS_ACCOUNT and not load_accounts(session, user_id, p, None):
            return (f"Connect a {SITE_NAME[p]} account on the Accounts page first: "
                    f"{SITE_NAME[p]}'s job search needs you to be logged in. Or untick {SITE_NAME[p]}.")
    return None


class DatabaseNotReady(RuntimeError):
    """The job_links table is missing: the database needs `jobscout db upgrade`."""


def check_table(session) -> None:
    if not inspect(session.get_bind()).has_table(JobLink.__tablename__):
        raise DatabaseNotReady("The database isn't set up for Job links yet: run `jobscout db upgrade`, "
                               "then restart `jobscout serve`.")


def known_ids(session, user_id: int, platform: Platform, ids: list[str]) -> set[str]:
    if not ids:
        return set()
    return set(session.scalars(select(JobLink.external_id).where(
        JobLink.user_id == user_id, JobLink.platform == platform, JobLink.external_id.in_(ids))))


def save_link(session, user_id: int, platform: Platform, job: JobListing, apply_url: str | None,
              apply_type: str, run_id: int) -> int | None:
    """Insert the job; None if it was already saved (by a run going on at the same time)."""
    stmt = pg_insert(JobLink).values(
        user_id=user_id, platform=platform, external_id=job.external_id, job_url=job.url, apply_url=apply_url,
        apply_type=apply_type, title=job.title, company=job.company, location=job.location,
        experience=job.experience, salary=job.salary, work_mode=job.work_mode, posted_at=job.posted_at,
        keyword=job.search_tag or None, run_id=run_id,
    ).on_conflict_do_nothing(constraint="uq_job_links_user_platform_external_id").returning(JobLink.id)
    return session.execute(stmt).scalar()


def _event(job: JobListing, platform: Platform, status: str, reason: str | None = None, **extra) -> dict:
    """Same shape as the scrape feed's post events, so LiveFeed renders it."""
    return {"type": "post", "status": status, "reason": reason, "kind": "link", "site": platform.value,
            "tag": f"{SITE_NAME[platform]}: {job.search_tag}", "author": job.company, "author_url": None,
            "posted": job.relative_time, "text": (listing_header(job) + "\n\n" + job.description)[:1200],
            "url": job.url, "job_title": job.title, "company": job.company, "location": job.location,
            "salary": job.salary, "experience": job.experience, "work_mode": job.work_mode, **extra}


def run_link_search(
    *, user_id: int, platforms: list[Platform], keywords: list[str], date_range: DateRange, limit: int,
    exp_min: int | None = None, exp_max: int | None = None, location: str | None = None,
    work_types: list[str] | None = None, headless: bool | None = None,
    on_progress=None, on_event=None, should_stop=None, site_factory=None,
) -> LinksResult:
    """Save up to `limit` matching jobs per site, with their apply links.

    `site_factory(platform, account, headless)` (tests) returns a context manager yielding an object
    with ensure_logged_in / search / apply_link; by default a real browser is opened.
    """
    platforms = list(dict.fromkeys(platforms))
    if not platforms or any(p not in SITES for p in platforms):
        raise ValueError("Pick LinkedIn, Naukri and/or Indeed.")
    keywords = normalise_keywords(keywords)
    if not keywords:
        raise ValueError("Add at least one job title or skill to search for.")
    headless = get_settings().headless if headless is None else headless
    limit = max(1, min(limit, MAX_LIMIT))
    filters = BoardFilters(exp_min=exp_min, exp_max=exp_max, location=location, work_types=work_types)
    searches = plan_searches(keywords, location, work_types)
    # "last 3 days" ends when the run starts; a job posted during the run still counts.
    open_ended = date_range.end >= now() - timedelta(minutes=5)
    out = LinksResult()
    total = out.total
    site_factory = site_factory or _browser_site

    def stopped() -> bool:
        if should_stop and should_stop():
            total.stopped = True
        return total.stopped

    session = new_session()
    try:
        check_table(session)
        if problem := preflight(session, user_id, platforms):
            raise ValueError(problem)
    except Exception:
        session.close()
        raise
    try:
        for platform in platforms:
            if stopped():
                break
            site = SITE_NAME[platform]
            account = next(iter(load_accounts(session, user_id, platform, None)), None)
            run = ScrapeRun(user_id=user_id, kind="links", platform=platform,
                            account_ids=[account.id] if account else [], hashtags=keywords,
                            date_filter=date_range.label, requested_limit=limit)
            session.add(run)
            session.commit()
            res = SiteResult(platform, run.id)
            out.sites.append(res)
            if total.run_id == 0:
                total.run_id = run.id
            seen: set[str] = set()

            def skip(job: JobListing, reason: str, notify: bool = True, res=res, platform=platform) -> None:
                res.skipped[reason] = res.skipped.get(reason, 0) + 1
                total.skip(reason)
                if on_event and notify:
                    on_event(_event(job, platform, "skipped", reason))

            def site_done(res=res) -> bool:
                return stopped() or res.saved >= limit or res.scanned >= MAX_CHECKED

            def process(scraper, job: JobListing, res=res, platform=platform, seen=seen, run=run) -> None:
                res.scanned += 1
                total.scanned += 1
                if on_progress:
                    on_progress(total)
                if job.external_id in seen:
                    skip(job, "duplicate in this run", notify=False)
                    return
                seen.add(job.external_id)
                if job.posted_at is not None and (job.posted_at < date_range.start
                                                  or (not open_ended and job.posted_at > date_range.end)):
                    skip(job, "outside date range")
                    return
                if reason := filters.listing_reason(job):
                    skip(job, reason)
                    return
                if known_ids(session, user_id, platform, [job.external_id]):
                    skip(job, "already saved")
                    return
                undated = job.posted_at is None
                apply_url, apply_type = scraper.apply_link(job)   # opens the job page: full description too
                if undated and job.posted_at is not None and job.posted_at < date_range.start:
                    skip(job, "outside date range")
                    return
                if reason := filters.description_reason(job):
                    skip(job, reason)
                    return
                link_id = save_link(session, user_id, platform, job, apply_url, apply_type, run.id)
                session.commit()
                if link_id is None:
                    skip(job, "already saved")
                    return
                res.saved += 1
                total.saved += 1
                total.collected += 1
                if on_event:
                    on_event(_event(job, platform, "saved", link_id=link_id, apply_url=apply_url,
                                    apply_type=apply_type, counted=True))
                if on_progress:
                    on_progress(total)

            try:
                with site_factory(platform, account, headless) as scraper:
                    if account is not None and not log_in(session, scraper, account, headless):
                        total.failed_accounts.append(account.login_email)
                        if platform in NEEDS_ACCOUNT:
                            raise LoginRequired(f"couldn't log in as {account.login_email}: log in again on the "
                                                "Accounts page")
                        log.warning("%s login failed for %s: searching as a guest.", site, account.login_email)
                    for s in searches:
                        if site_done():
                            break
                        log.info("%s: jobs for “%s” in %s…", site, s.keyword,
                                 s.location or ("anywhere (remote)" if s.work_types == ("remote",) else "India"))
                        for job in scraper.search(s.keyword, s.location, date_range, list(s.work_types)):
                            if site_done():
                                break
                            process(scraper, job)
                if stopped():
                    res.stop_reason = "stopped by you"
                elif res.saved >= limit:
                    res.stop_reason = "target reached"
                elif res.scanned >= MAX_CHECKED:
                    res.stop_reason = f"safety limit: checked {res.scanned} jobs"
                else:
                    res.stop_reason = "no more matching jobs for these keywords and dates"
                run.status = RunStatus.completed
            except (BoardBlocked, LoginRequired) as e:
                res.stop_reason = str(e)
                run.status = RunStatus.completed
                log.error("%s: %s", site, e)
            except SQLAlchemyError as e:  # the database, not the site: no point trying the next one
                session.rollback()
                run.status = RunStatus.failed
                run.error = f"{type(e).__name__}: {e}"[:2000]
                run.finished_at = now()
                session.add(run)
                session.commit()
                raise
            except Exception as e:  # noqa: BLE001 - one site breaking doesn't lose the others
                session.rollback()
                res.stop_reason = f"error: {type(e).__name__}"
                run.status = RunStatus.failed
                run.error = f"{type(e).__name__}: {e}"[:2000]
                log.exception("%s search failed", site)
            run.posts_scanned = res.scanned
            run.posts_saved = res.saved
            run.finished_at = now()
            session.add(run)
            session.commit()
            log.info("%s: %d/%d jobs saved (%s).", site, res.saved, limit, res.stop_reason)
    finally:
        session.close()
    total.stop_reason = out.stop_reason
    return out


class _LinkedInSite:
    """LinkedIn's job search (all jobs, not only Easy Apply) in the account's browser profile."""

    def __init__(self, account, headless: bool):
        self.account, self.headless = account, headless
        self._cm = None
        self.applier = None

    def __enter__(self):
        from jobscout.apply.linkedin import LinkedInApplier

        self._cm = open_context(self.account, headless=self.headless)
        self.applier = LinkedInApplier(self._cm.__enter__(), self.headless)
        return self

    def __exit__(self, *exc):
        return self._cm.__exit__(*exc)

    def ensure_logged_in(self, email: str, password: str, allow_manual: bool) -> bool:
        return self.applier.ensure_logged_in(email, password, allow_manual)

    def search(self, keyword, location, date_range, work_types):
        return self.applier.search(keyword, location, date_range, work_types, easy_apply_only=False)

    def apply_link(self, job: JobListing):
        return self.applier.apply_link(job)


def _browser_site(platform: Platform, account, headless: bool):
    if platform == Platform.linkedin:
        return _LinkedInSite(account, headless)
    return _BrowserScraper(platform, headless, account)
