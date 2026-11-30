""""All sites": one search across sites, in order, until the target is reached.

LinkedIn first, then the job boards, then Telegram. Each site gets the number still missing and
the same filters; a site that can't run (no account, blocked, nothing to search) is skipped with a
reason and the chain moves on. Every site still records its own scrape run, so the history and the
per-run Excel export work as for single-site searches.
"""
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from types import SimpleNamespace

from jobscout.db.models import Platform
from jobscout.extract.dates import DateRange
from jobscout.pipeline.scrape import MAX_LIMIT, ScrapeResult, keywords_to_hashtags
from jobscout.scrapers.base import BoardBlocked

log = logging.getLogger(__name__)

# Sites that tend to yield contacts first: foundit hides recruiter emails from guests ("[HIDDEN TEXT]") and
# Instahyre's public pages list mostly older jobs, so they come last before Telegram.
DEFAULT_ORDER = ("linkedin", "naukri", "indeed", "cutshort", "wellfound", "foundit", "instahyre", "telegram")
SITE_NAME = {"linkedin": "LinkedIn", "naukri": "Naukri", "indeed": "Indeed", "foundit": "foundit",
             "instahyre": "Instahyre", "cutshort": "Cutshort", "wellfound": "Wellfound", "telegram": "Telegram"}


@dataclass
class SiteOutcome:
    site: str
    collected: int = 0
    scanned: int = 0
    run_id: int | None = None
    stop_reason: str = ""
    skipped: bool = False          # couldn't run at all

    def as_dict(self) -> dict:
        return {"site": self.site, "name": SITE_NAME.get(self.site, self.site), "collected": self.collected,
                "scanned": self.scanned, "run_id": self.run_id, "stop_reason": self.stop_reason, "skipped": self.skipped}


@dataclass
class ChainResult:
    collected: int = 0
    saved: int = 0
    scanned: int = 0
    skipped: dict[str, int] = field(default_factory=dict)
    failed_accounts: list[str] = field(default_factory=list)
    sites: list[SiteOutcome] = field(default_factory=list)
    stop_reason: str = ""
    stopped: bool = False

    @property
    def run_ids(self) -> list[int]:
        return [s.run_id for s in self.sites if s.run_id]

    @property
    def run_id(self) -> int | None:   # the first run, for code that expects one
        ids = self.run_ids
        return ids[0] if ids else None


# A runner searches one site: (limit, on_progress, on_event, should_stop) -> ScrapeResult
Runner = Callable[..., ScrapeResult]


def default_runners(*, user_id: int, keywords: list[str], date_range: DateRange, exp_min, exp_max, location,
                    work_types, headless, use_ai) -> dict[str, Runner]:
    from jobscout.pipeline.boards import run_board_scrape
    from jobscout.pipeline.scrape import run_scrape
    from jobscout.pipeline.telegram import run_telegram_scrape

    filters = dict(exp_min=exp_min, exp_max=exp_max, location=location, work_types=work_types)

    def linkedin(limit, on_progress, on_event, should_stop):
        return run_scrape(user_id=user_id, platform=Platform.linkedin, tags=keywords_to_hashtags(keywords),
                          date_range=date_range, limit=limit, use_ai=use_ai, headless=headless, **filters,
                          on_progress=on_progress, on_event=on_event, should_stop=should_stop)

    def board(platform):
        def run(limit, on_progress, on_event, should_stop):
            return run_board_scrape(user_id=user_id, platform=platform, keywords=keywords, date_range=date_range,
                                    limit=limit, headless=headless, **filters,
                                    on_progress=on_progress, on_event=on_event, should_stop=should_stop)
        return run

    def telegram(limit, on_progress, on_event, should_stop):
        return run_telegram_scrape(user_id=user_id, keywords=keywords, date_range=date_range, limit=limit, **filters,
                                   on_progress=on_progress, on_event=on_event, should_stop=should_stop)

    runners: dict[str, Runner] = {"linkedin": linkedin, "telegram": telegram}
    for p in (Platform.naukri, Platform.indeed, Platform.foundit, Platform.instahyre, Platform.cutshort, Platform.wellfound):
        runners[p.value] = board(p)
    return runners


def run_chain(
    *, user_id: int, keywords: list[str], date_range: DateRange, limit: int, sites: list[str] | None = None,
    exp_min: int | None = None, exp_max: int | None = None, location: str | None = None,
    work_types: list[str] | None = None, headless: bool | None = None, use_ai: bool = False,
    on_progress=None, on_event=None, should_stop=None, runners: dict[str, Runner] | None = None,
) -> ChainResult:
    """Search `sites` in order (DEFAULT_ORDER by default) until `limit` contacts are found."""
    limit = max(1, min(limit, MAX_LIMIT))
    order = [s for s in (sites or DEFAULT_ORDER) if s in SITE_NAME]
    if not order:
        raise ValueError("Pick at least one site.")
    if runners is None:
        runners = default_runners(user_id=user_id, keywords=keywords, date_range=date_range, exp_min=exp_min,
                                  exp_max=exp_max, location=location, work_types=work_types, headless=headless,
                                  use_ai=use_ai)
    result = ChainResult()

    def stop_requested() -> bool:
        return bool(should_stop and should_stop())

    def emit(e: dict) -> None:
        if on_event:
            on_event(e)

    for i, site in enumerate(order):
        if result.collected >= limit:
            break
        if stop_requested():
            result.stopped = True
            break
        name = SITE_NAME[site]
        remaining = limit - result.collected
        emit({"type": "site", "status": "start", "site": site, "name": name, "index": i + 1, "total": len(order),
              "remaining": remaining})
        log.info("All sites: %s (%d of %d), looking for %d more.", name, i + 1, len(order), remaining)
        before = SimpleNamespace(collected=result.collected, saved=result.saved, scanned=result.scanned)

        def progress(r, before=before):
            if on_progress:
                on_progress(SimpleNamespace(collected=before.collected + r.collected, saved=before.saved + r.saved,
                                            scanned=before.scanned + r.scanned))

        def tagged(e, site=site):
            emit({**e, "site": site})

        outcome = SiteOutcome(site)
        try:
            r = runners[site](remaining, progress, tagged, should_stop)
        except (ValueError, BoardBlocked) as e:   # no account / channels, blocked, nothing to search
            outcome.skipped, outcome.stop_reason = True, str(e)
            log.warning("%s skipped: %s", name, e)
        except Exception as e:  # noqa: BLE001 - one broken site must not end the whole search
            outcome.skipped, outcome.stop_reason = True, f"{type(e).__name__}: {str(e)[:200]}"
            log.exception("%s failed; moving on.", name)
        else:
            outcome.collected, outcome.scanned = r.collected, r.scanned
            outcome.run_id, outcome.stop_reason = r.run_id, r.stop_reason
            result.collected += r.collected
            result.saved += r.saved
            result.scanned += r.scanned
            for k, v in r.skipped.items():
                result.skipped[k] = result.skipped.get(k, 0) + v
            result.failed_accounts += [f"{name}: {a}" for a in r.failed_accounts]
            if r.stopped:
                result.stopped = True
        result.sites.append(outcome)
        emit({"type": "site", "status": "done", **outcome.as_dict(), "total_collected": result.collected})
        if result.stopped:
            break

    if result.stopped:
        result.stop_reason = "stopped by you"
    elif result.collected >= limit:
        result.stop_reason = "target reached"
    else:
        result.stop_reason = "searched every site; found fewer than your target"
    log.info("All sites finished: %d/%d (%s).", result.collected, limit, result.stop_reason)
    return result
