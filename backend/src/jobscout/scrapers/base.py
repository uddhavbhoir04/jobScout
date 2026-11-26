import html
import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from jobscout.db.models import Platform
from jobscout.extract.dates import DateRange


class LoginRequired(RuntimeError):
    """The site asked for login / checkpoint in the middle of scraping."""


@dataclass
class RawPost:
    external_id: str
    url: str | None
    author_name: str | None
    author_profile_url: str | None
    text: str
    relative_time: str | None
    posted_at: datetime | None
    search_tag: str


class Scraper(Protocol):
    platform: Platform

    def ensure_logged_in(self, email: str, password: str, allow_manual: bool) -> bool: ...

    def search(self, tag: str, date_range: DateRange) -> Iterator[RawPost]: ...


# ---------------------------------------------------------------- job boards (Naukri, Indeed)
class BoardBlocked(RuntimeError):
    """The job board refused the browser (bot check, sign-in wall). Message is shown to the user."""


@dataclass
class JobListing:
    """One job from a job board's search results. `description` starts as the search snippet
    and is replaced by the full text from the job page (fetch_description)."""
    external_id: str
    url: str | None
    title: str
    company: str | None
    location: str | None = None
    experience: str | None = None      # as the site shows it, e.g. "3-6 Yrs"
    salary: str | None = None
    work_mode: str | None = None       # "remote" | "hybrid" | "on-site" | None (not stated)
    posted_at: datetime | None = None
    relative_time: str | None = None   # "Today", "1 Day Ago"... for the live feed
    description: str = ""
    search_tag: str = ""
    easy_apply: bool | None = None     # can be applied to on the site itself (None = unknown)


class JobBoardScraper(Protocol):
    platform: Platform

    def search(self, keyword: str, location: str | None, date_range: DateRange,
               work_types: list[str]) -> Iterator[JobListing]: ...

    def fetch_description(self, listing: JobListing) -> str: ...


_TAG_BREAKS = re.compile(r"(?i)<\s*(?:br|/p|/ul|/ol|/div|/h\d|/tr)\s*/?>")
_LI = re.compile(r"(?i)<\s*li[^>]*>")
_TAGS = re.compile(r"<[^>]+>")


def html_to_text(html_text: str | None) -> str:
    """Job descriptions come as HTML: keep line breaks and bullets, drop the tags."""
    if not html_text:
        return ""
    s = _TAG_BREAKS.sub("\n", html_text)
    s = _LI.sub("\n• ", s)
    s = html.unescape(_TAGS.sub("", s)).replace("\xa0", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n[ \t]+", "\n", s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()


def slug(text: str) -> str:
    """'Node.js Developer' -> 'node-js-developer' (URL path pieces on the job boards)."""
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")


def epoch_to_dt(value, ms: bool = True) -> datetime | None:
    try:
        return datetime.fromtimestamp(int(value) / (1000 if ms else 1)).astimezone()
    except (TypeError, ValueError, OSError):
        return None


def iso_to_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.astimezone()
    except ValueError:
        return None


def years_text(lo, hi) -> str | None:
    """(2, 5) -> '2-5 Yrs', (3, None) -> '3+ Yrs' (the shape the experience filter reads)."""
    if lo is None and hi is None:
        return None
    if hi is None:
        return f"{lo}+ Yrs"
    return f"{lo if lo is not None else 0}-{hi} Yrs"


class PageScraper:
    """Base for boards searched by opening pages in the shared browser (guest profile)."""

    def __init__(self, ctx, headless: bool = False):
        self.ctx = ctx
        self.headless = headless
        self.page = ctx.pages[0] if ctx.pages else ctx.new_page()

    def next_data(self, url: str) -> dict | None:
        """Open a Next.js page and return its __NEXT_DATA__ JSON (None if the page has none)."""
        import json

        self.page.goto(url, wait_until="domcontentloaded", timeout=60_000)
        self.check_blocked()
        raw = self.page.evaluate("() => (document.getElementById('__NEXT_DATA__') || {textContent: ''}).textContent")
        try:
            return json.loads(raw) if raw else None
        except ValueError:
            return None

    BLOCK_TITLES = ("just a moment", "access denied", "attention required", "are you a robot", "security check")
    NAME = "This site"

    def check_blocked(self) -> None:
        try:
            title = self.page.title().lower()
        except Exception:  # noqa: BLE001
            return
        if any(t in title for t in self.BLOCK_TITLES):
            hint = " Turn on “Show the browser window” and try again." if self.headless else ""
            raise BoardBlocked(f"{self.NAME} asked for a human check.{hint}")

    def fetch_description(self, listing: "JobListing") -> str:
        return listing.description
