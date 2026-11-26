"""foundit.in (formerly Monster India) job search, as a guest.

The search page loads its results from foundit's own JSON (/middleware/jobsearch); the full job
description from the job page's schema.org JobPosting. foundit hides recruiter emails from guests
("[Confidential Information]"), so it rarely yields a contact. Many listings are reposts of LinkedIn jobs: the
description is still on foundit.

URLs, endpoints and fields live at the top of this file. Verified against the live site Nov 2026.
"""
import json
import logging
from collections.abc import Iterator
from urllib.parse import urlencode

from jobscout.browser.manager import pause
from jobscout.db.models import Platform
from jobscout.extract.dates import DateRange
from jobscout.scrapers.base import JobListing, PageScraper, epoch_to_dt, html_to_text, years_text

log = logging.getLogger(__name__)

BASE = "https://www.foundit.in"
SEARCH_PAGE = f"{BASE}/srp/results"
SEARCH_API = "/middleware/jobsearch"
DESCRIPTION = ".job-description__content"
# Guests see recruiter emails as "[Confidential Information]": foundit rarely yields a contact without login.
PAGE_SIZE = 15
MAX_PAGES = 10


def search_url(keyword: str, location: str | None, work_types: list[str], start: int = 0) -> str:
    params = [("query", keyword)]
    if location:
        params.append(("locations", location))
    elif set(work_types) == {"remote"}:
        params.append(("locations", "Remote"))
    if start:
        params.append(("start", str(start)))
    return f"{SEARCH_PAGE}?{urlencode(params)}"


def _work_mode(locations: str) -> str | None:
    low = (locations or "").lower()
    return "remote" if "remote" in low or "work from home" in low else ("hybrid" if "hybrid" in low else None)


def parse_search(body: dict, keyword: str = "") -> list[JobListing]:
    data = ((body or {}).get("jobSearchResponse") or {}).get("data") or []
    out = []
    for j in data:
        jid = str(j.get("jobId") or j.get("id") or "")
        if not jid or not j.get("title"):
            continue
        path = j.get("seoJdUrl") or j.get("jdUrl") or ""
        salary = j.get("salary")
        out.append(JobListing(
            external_id=jid, url=(BASE + path) if path.startswith("/") else (path or None),
            title=j["title"].strip(), company=(j.get("companyName") or "").strip() or None,
            location=j.get("locations") or None,
            experience=years_text((j.get("minimumExperience") or {}).get("years"), (j.get("maximumExperience") or {}).get("years")),
            salary=None if j.get("hideSalary") or not salary or salary.startswith("0-0") else salary,
            work_mode=_work_mode(j.get("locations") or ""), posted_at=epoch_to_dt(j.get("createdAt")),
            relative_time=j.get("postedBy"), search_tag=keyword, easy_apply=bool(j.get("quickApplyJob")),
        ))
    return out


def parse_detail(body: dict) -> str:
    d = (body or {}).get("jobDetailResponse") or {}
    text = html_to_text(d.get("description"))
    if d.get("recruiterName"):
        text += f"\n\nRecruiter: {d['recruiterName']}"
    return text


class FounditScraper(PageScraper):
    platform = Platform.foundit
    NAME = "foundit"

    def search(self, keyword: str, location: str | None, date_range: DateRange,
               work_types: list[str]) -> Iterator[JobListing]:
        for page in range(MAX_PAGES):
            url = search_url(keyword, location, work_types, page * PAGE_SIZE)
            log.info("foundit: %s", url)
            try:
                with self.page.expect_response(lambda r: SEARCH_API in r.url, timeout=30_000) as resp:
                    self.page.goto(url, wait_until="domcontentloaded", timeout=60_000)
                body = resp.value.json()
            except Exception as e:  # noqa: BLE001
                self.check_blocked()
                log.warning("foundit: no results data (%s)", e)
                return
            jobs = parse_search(body, keyword)
            if not jobs:
                return
            yield from jobs
            if len(jobs) < PAGE_SIZE:
                return
            pause(2, 4)

    def fetch_description(self, listing: JobListing) -> str:
        """The job page is server-rendered with a schema.org JobPosting (and the description block)."""
        if not listing.url:
            return listing.description
        try:
            self.page.goto(listing.url, wait_until="domcontentloaded", timeout=60_000)
            self.check_blocked()
            text = ""
            for raw in self.page.locator('script[type="application/ld+json"]').all_text_contents():
                try:
                    ld = json.loads(raw)
                except ValueError:
                    continue
                if isinstance(ld, dict) and ld.get("@type") == "JobPosting":
                    text = html_to_text(ld.get("description"))
                    break
            if not text and self.page.locator(DESCRIPTION).count():
                text = self.page.locator(DESCRIPTION).first.inner_text(timeout=5_000).strip()
        except Exception as e:  # noqa: BLE001
            self.check_blocked()
            log.warning("foundit: couldn't read job %s (%s)", listing.external_id, e)
            return listing.description
        pause(0.8, 1.8)
        return text or listing.description
