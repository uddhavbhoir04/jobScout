"""wellfound.com (AngelList Talent) job search, as a guest.

Role pages (/role/l/python-developer/pune, /role/r/python-developer for remote) are server-rendered
with the jobs in the page's Apollo state (__NEXT_DATA__), each with its full description; the
companies are separate StartupResult entries that point at their jobs.

URLs and fields live at the top of this file. Verified against the live site Nov 2026.
"""
import logging
from collections.abc import Iterator

from jobscout.browser.manager import pause
from jobscout.db.models import Platform
from jobscout.extract.dates import DateRange
from jobscout.scrapers.base import JobListing, PageScraper, epoch_to_dt, html_to_text, slug, years_text

log = logging.getLogger(__name__)

BASE = "https://wellfound.com"
MAX_PAGES = 5


def search_url(keyword: str, location: str | None, work_types: list[str], page: int = 1) -> str:
    role = slug(keyword)
    path = f"/role/r/{role}" if set(work_types) == {"remote"} else f"/role/l/{role}/{slug(location or 'india')}"
    return BASE + path + (f"?page={page}" if page > 1 else "")


def parse_apollo(next_data: dict, keyword: str = "") -> list[JobListing]:
    try:
        data = next_data["props"]["pageProps"]["apolloState"]["data"]
    except (KeyError, TypeError):
        return []
    company: dict[str, str] = {}
    for v in data.values():
        if isinstance(v, dict) and v.get("__typename") == "StartupResult":
            for ref in v.get("highlightedJobListings") or []:
                company[ref.get("__ref", "")] = v.get("name")
    out = []
    for key, j in data.items():
        if not isinstance(j, dict) or j.get("__typename") != "JobListingSearchResult" or not j.get("id"):
            continue
        locs = j.get("locationNames") or []
        out.append(JobListing(
            external_id=str(j["id"]), url=f"{BASE}/jobs/{j['id']}-{j.get('slug') or slug(j.get('title', ''))}",
            title=(j.get("title") or "").strip(), company=company.get(key),
            location=", ".join(locs) or ("Remote" if j.get("remote") else None),
            experience=years_text(j.get("yearsExperienceMin"), j.get("yearsExperienceMax")),
            salary=j.get("compensation") or None, work_mode="remote" if j.get("remote") else None,
            posted_at=epoch_to_dt(j.get("liveStartAt"), ms=False),
            description=html_to_text(j.get("description")), search_tag=keyword,
        ))
    return out


class WellfoundScraper(PageScraper):
    platform = Platform.wellfound
    NAME = "Wellfound"

    def search(self, keyword: str, location: str | None, date_range: DateRange,
               work_types: list[str]) -> Iterator[JobListing]:
        seen: set[str] = set()
        for page in range(1, MAX_PAGES + 1):
            url = search_url(keyword, location, work_types, page)
            log.info("Wellfound: %s", url)
            jobs = [j for j in parse_apollo(self.next_data(url) or {}, keyword) if j.external_id not in seen]
            if not jobs:   # no (new) jobs: past the last page
                return
            seen.update(j.external_id for j in jobs)
            yield from jobs
            pause(2, 4)
