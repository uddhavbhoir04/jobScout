"""instahyre.com job search, as a guest.

Instahyre's search API needs a login, but its public skill pages (/python-jobs/,
/python-jobs-in-pune/) list 20 jobs each. Each job page carries a schema.org JobPosting block
with the description, date and location. Many listings there are older, so date filters drop more.

URLs and selectors live at the top of this file. Verified against the live site Nov 2026.
"""
import json
import logging
import re
from collections.abc import Iterator

from jobscout.browser.manager import pause
from jobscout.db.models import Platform
from jobscout.extract.dates import DateRange
from jobscout.scrapers.base import JobListing, PageScraper, html_to_text, iso_to_dt, slug

log = logging.getLogger(__name__)

BASE = "https://www.instahyre.com"
JOB_LINK = 'a[href*="/job-"]'
_JOB_ID = re.compile(r"/job-(\d+)-")
_CARDS_JS = """(sel) => [...document.querySelectorAll(sel)].map(a => ({href: a.href, text: a.innerText.trim()}))"""


def search_url(keyword: str, location: str | None) -> str:
    return f"{BASE}/{slug(keyword)}-jobs" + (f"-in-{slug(location)}" if location else "") + "/"


def parse_cards(cards: list[dict], keyword: str = "") -> list[JobListing]:
    """Card text: 'Company - Title\\nCity, City\\nFounded in ...'."""
    out, seen = [], set()
    for c in cards:
        m = _JOB_ID.search(c.get("href") or "")
        if not m or m.group(1) in seen:
            continue
        seen.add(m.group(1))
        lines = [ln.strip() for ln in (c.get("text") or "").split("\n") if ln.strip()]
        head = lines[0] if lines else ""
        company, _, title = head.partition(" - ")
        out.append(JobListing(
            external_id=m.group(1), url=c["href"].split("?")[0], title=(title or head).strip(),
            company=company.strip() or None, location=lines[1] if len(lines) > 1 else None, search_tag=keyword,
        ))
    return out


def parse_job_ld(ld: dict, listing: JobListing) -> None:
    """Fill the listing from the job page's schema.org JobPosting."""
    listing.description = html_to_text(ld.get("description")) or listing.description
    listing.posted_at = iso_to_dt(ld.get("datePosted")) or listing.posted_at
    org = (ld.get("hiringOrganization") or {}).get("name")
    listing.company = listing.company or org


class InstahyreScraper(PageScraper):
    platform = Platform.instahyre
    NAME = "Instahyre"

    def search(self, keyword: str, location: str | None, date_range: DateRange,
               work_types: list[str]) -> Iterator[JobListing]:
        words = keyword.split()
        for kw in [keyword] + ([words[0]] if len(words) > 1 else []):
            url = search_url(kw, None if set(work_types) == {"remote"} else location)
            log.info("Instahyre: %s", url)
            self.page.goto(url, wait_until="domcontentloaded", timeout=60_000)
            self.check_blocked()
            try:
                self.page.locator(JOB_LINK).first.wait_for(timeout=12_000)
            except Exception:  # noqa: BLE001
                continue
            jobs = parse_cards(self.page.evaluate(_CARDS_JS, JOB_LINK), keyword)
            if jobs:
                yield from jobs
                return

    def fetch_description(self, listing: JobListing) -> str:
        if not listing.url:
            return listing.description
        self.page.goto(listing.url, wait_until="domcontentloaded", timeout=60_000)
        self.check_blocked()
        for raw in self.page.locator('script[type="application/ld+json"]').all_text_contents():
            try:
                ld = json.loads(raw)
            except ValueError:
                continue
            if ld.get("@type") == "JobPosting":
                parse_job_ld(ld, listing)
                break
        exp = self.page.locator(".job-locations .experience").first
        try:
            if exp.count():
                listing.experience = exp.inner_text(timeout=3_000).strip() or listing.experience
        except Exception:  # noqa: BLE001
            pass
        pause(1, 2)
        return listing.description
