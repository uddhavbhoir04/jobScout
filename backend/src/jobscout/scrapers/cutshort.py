"""cutshort.io job search, as a guest.

Cutshort's job-category pages (/jobs/python-jobs, /jobs/python-jobs-in-pune, /jobs/remote-python-jobs)
are server-rendered with the jobs in __NEXT_DATA__, 50 per page, each with its full description and
the recruiter's name. A keyword that isn't one of Cutshort's categories falls back to its first word.

URLs and fields live at the top of this file. Verified against the live site Nov 2026.
"""
import logging
from collections.abc import Iterator

from jobscout.browser.manager import pause
from jobscout.db.models import Platform
from jobscout.extract.dates import DateRange
from jobscout.scrapers.base import JobListing, PageScraper, html_to_text, iso_to_dt, slug, years_text

log = logging.getLogger(__name__)

BASE = "https://cutshort.io"
PAGE_SIZE = 50
MAX_PAGES = 6
REMOTE_TYPE = {"remote_only": "remote", "remote_okay": "hybrid", "remote_not_okay": "on-site"}


def search_url(keyword: str, location: str | None, work_types: list[str], page: int = 1) -> str:
    s = slug(keyword)
    path = f"/jobs/remote-{s}-jobs" if set(work_types) == {"remote"} else f"/jobs/{s}-jobs" + (f"-in-{slug(location)}" if location else "")
    return BASE + path + (f"?page={page}" if page > 1 else "")


def jobs_in(next_data: dict) -> list[dict]:
    try:
        for q in next_data["props"]["pageProps"]["dehydratedState"]["queries"]:
            page = ((q.get("state") or {}).get("data") or {}).get("data", {}).get("pageData") or {}
            if "jobs" in page:
                return page["jobs"] or []
    except (KeyError, TypeError, AttributeError):
        pass
    return []


def parse_jobs(next_data: dict, keyword: str = "") -> list[JobListing]:
    out = []
    for j in jobs_in(next_data):
        if not j.get("_id") or not j.get("headline"):
            continue
        facts = j.get("jobFactSummary") or {}
        exp = j.get("expRange") or {}
        desc = html_to_text(j.get("sanitizedComment"))
        recruiter = (j.get("createdBy") or {}).get("name")
        if recruiter:
            desc += f"\n\nPosted by: {recruiter}"
        out.append(JobListing(
            external_id=j["_id"], url=j.get("publicUrl"), title=j["headline"].strip(),
            company=(facts.get("companyName") or (j.get("companyDetails") or {}).get("name") or "").strip() or None,
            location=j.get("locationsText") or None,
            experience=years_text(exp.get("min"), exp.get("max")),
            salary=j.get("salaryRangeText") or None, work_mode=REMOTE_TYPE.get(j.get("remoteType") or ""),
            posted_at=iso_to_dt(facts.get("postedDate")), description=desc, search_tag=keyword,
        ))
    return out


class CutshortScraper(PageScraper):
    platform = Platform.cutshort
    NAME = "Cutshort"

    def search(self, keyword: str, location: str | None, date_range: DateRange,
               work_types: list[str]) -> Iterator[JobListing]:
        words = keyword.split()
        tries = [keyword] + ([words[0]] if len(words) > 1 else [])
        for kw in tries:   # "python developer" isn't a Cutshort category: fall back to "python"
            found = False
            seen: set[str] = set()
            for page in range(1, MAX_PAGES + 1):
                url = search_url(kw, location, work_types, page)
                log.info("Cutshort: %s", url)
                jobs = [j for j in parse_jobs(self.next_data(url) or {}, keyword) if j.external_id not in seen]
                if not jobs:   # no (new) jobs: some pages ignore ?page= and repeat page 1
                    break
                seen.update(j.external_id for j in jobs)
                found = True
                yield from jobs
                if len(jobs) < PAGE_SIZE:
                    break
                pause(2, 4)
            if found:
                return
