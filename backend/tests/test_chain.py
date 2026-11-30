"""The "All sites" chain: order, shared target, skipping sites that can't run, Stop."""
import pytest

from jobscout.extract.dates import DateRange, now
from jobscout.pipeline.chain import run_chain
from jobscout.pipeline.scrape import ScrapeResult, keywords_to_hashtags
from jobscout.scrapers.base import BoardBlocked


def test_keywords_to_hashtags():
    assert keywords_to_hashtags(["Node.js developer", "c++", " ", "python developer", "Python Developer"]) == \
        ["#nodejsdeveloper", "#c", "#pythondeveloper"]


class Site:
    def __init__(self, name, found=0, error=None, stop_after=False, run_id=1):
        self.name, self.found, self.error, self.stop_after, self.run_id = name, found, error, stop_after, run_id
        self.asked = None

    def __call__(self, limit, on_progress, on_event, should_stop):
        self.asked = limit
        if self.error:
            raise self.error
        r = ScrapeResult(run_id=self.run_id)
        r.collected = r.saved = min(self.found, limit)
        r.scanned = 10
        r.skipped = {"no email": 2}
        on_progress(r)
        on_event({"type": "post", "status": "saved"})
        r.stop_reason = "ran out"
        r.stopped = self.stop_after
        return r


def _run(runners, limit=10, sites=None, stop=None):
    events, progress = [], []
    week = DateRange("last-7d", now(), now())
    res = run_chain(user_id=1, keywords=["python"], date_range=week, limit=limit, sites=sites or list(runners),
                    runners=runners, on_event=events.append, on_progress=progress.append, should_stop=stop)
    return res, events, progress


def test_target_is_shared_in_order_and_stops_when_reached():
    sites = {"linkedin": Site("li", 3, run_id=11), "naukri": Site("nk", 4, run_id=12),
             "indeed": Site("in", 50, run_id=13), "telegram": Site("tg", 50, run_id=14)}
    res, events, progress = _run(sites)
    assert [s.asked for s in sites.values()] == [10, 7, 3, None]   # each gets what's still missing
    assert res.collected == 10 and res.stop_reason == "target reached"
    assert res.run_ids == [11, 12, 13] and res.skipped == {"no email": 6}
    assert [p.collected for p in progress] == [3, 7, 10]         # one running total across sites
    assert all(e["site"] for e in events if e["type"] == "post")
    starts = [e for e in events if e["type"] == "site" and e["status"] == "start"]
    assert [(e["site"], e["index"], e["remaining"]) for e in starts] == [("linkedin", 1, 10), ("naukri", 2, 7), ("indeed", 3, 3)]


@pytest.mark.parametrize("error", [ValueError("No active linkedin accounts."), BoardBlocked("Naukri refused"), RuntimeError("boom")])
def test_a_site_that_cannot_run_is_skipped(error):
    sites = {"linkedin": Site("li", error=error), "naukri": Site("nk", 2, run_id=5)}
    res, events, _ = _run(sites)
    assert res.collected == 2 and res.run_ids == [5]
    assert res.sites[0].skipped and str(error)[:10] in res.sites[0].stop_reason
    assert res.stop_reason == "searched every site; found fewer than your target"


def test_stop_ends_the_chain():
    sites = {"linkedin": Site("li", 1, stop_after=True), "naukri": Site("nk", 5)}
    res, _, _ = _run(sites)
    assert sites["naukri"].asked is None and res.stopped and res.stop_reason == "stopped by you"
    res2, _, _ = _run({"linkedin": Site("li", 1)}, stop=lambda: True)
    assert res2.stopped and res2.collected == 0


def test_only_the_chosen_sites_in_the_given_order():
    sites = {"linkedin": Site("li", 1), "naukri": Site("nk", 1), "telegram": Site("tg", 1)}
    res, _, _ = _run(sites, sites=["telegram", "naukri"])
    assert [s.site for s in res.sites] == ["telegram", "naukri"] and sites["linkedin"].asked is None
