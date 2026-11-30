"""foundit, Cutshort, Wellfound and Instahyre parsing (saved live responses, Nov 2026) and URLs."""
import json
from pathlib import Path

from jobscout.scrapers import cutshort, foundit, instahyre, wellfound
from jobscout.scrapers.base import JobListing, slug, years_text

HERE = Path(__file__).parent


def _load(name):
    return json.loads((HERE / name).read_text())


def test_helpers():
    assert slug("Node.js Developer") == "node-js-developer"
    assert years_text(2, 5) == "2-5 Yrs" and years_text(3, None) == "3+ Yrs" and years_text(None, None) is None


# ---------------------------------------------------------------- foundit
def test_foundit_search_and_detail():
    f = _load("fixtures_foundit.json")
    jobs = foundit.parse_search(f["search"], "python developer")
    assert len(jobs) == 5          # the 6th result is an empty slot (no id or title): skipped
    j = jobs[0]
    assert (j.external_id, j.title, j.company) == ("69922540", "Python Developer (Cloud + AI + React.js)", "Info Origin Inc.")
    assert j.location == "Pune, India" and j.experience == "5-7 Yrs" and j.salary is None   # "0-0 INR" = hidden
    assert j.url.startswith("https://www.foundit.in/job/") and j.posted_at is not None
    text = foundit.parse_detail(f["detail"])
    assert len(text) > 200 and "<p>" not in text


def test_foundit_urls():
    assert foundit.search_url("python developer", "Pune", [], 15) == \
        "https://www.foundit.in/srp/results?query=python+developer&locations=Pune&start=15"
    assert "locations=Remote" in foundit.search_url("python", None, ["remote"])


# ---------------------------------------------------------------- Cutshort
def test_cutshort_parse():
    jobs = cutshort.parse_jobs(_load("fixtures_cutshort_next.json"), "python")
    assert len(jobs) == 5
    j = jobs[0]
    assert j.title == "Senior Data Engineer(GCP)" and j.experience == "6-12 Yrs"
    assert j.work_mode == "on-site" and j.salary == "Upto ₹40L / yr" and j.posted_at is not None
    assert j.url.startswith("https://cutshort.io/job/")
    assert "Posted by: Test Recruiter 1" in j.description and len(j.description) > 200
    assert any(x.location == "Remote only" for x in jobs)


def test_cutshort_urls():
    assert cutshort.search_url("python", None, []) == "https://cutshort.io/jobs/python-jobs"
    assert cutshort.search_url("python", "Pune", [], 2) == "https://cutshort.io/jobs/python-jobs-in-pune?page=2"
    assert cutshort.search_url("python", "Pune", ["remote"]) == "https://cutshort.io/jobs/remote-python-jobs"


# ---------------------------------------------------------------- Wellfound
def test_wellfound_parse():
    jobs = wellfound.parse_apollo(_load("fixtures_wellfound_next.json"), "python developer")
    assert len(jobs) == 4
    j = next(x for x in jobs if x.external_id == "1053169")
    assert (j.title, j.company) == ("Python Developer", "Impact Analytics")
    assert j.url == "https://wellfound.com/jobs/1053169-python-developer"
    assert j.experience == "2+ Yrs" and j.location == "Bengaluru, Bangalore Urban" and j.posted_at is not None
    assert "Flask or Django" in j.description
    assert all(x.company for x in jobs)


def test_wellfound_urls():
    assert wellfound.search_url("Python Developer", "Pune", []) == "https://wellfound.com/role/l/python-developer/pune"
    assert wellfound.search_url("python developer", None, [], 2) == "https://wellfound.com/role/l/python-developer/india?page=2"
    assert wellfound.search_url("python developer", "Pune", ["remote"]) == "https://wellfound.com/role/r/python-developer"


# ---------------------------------------------------------------- Instahyre
def test_instahyre_cards_and_job_page():
    f = _load("fixtures_instahyre.json")
    jobs = instahyre.parse_cards(f["cards"], "python")
    assert len(jobs) == 4
    j = jobs[0]
    assert (j.external_id, j.company, j.title) == ("422869", "UnionSys Technologies", "Python Developer")
    assert j.location == "Bangalore, Gurgaon, Pune"
    instahyre.parse_job_ld(f["job_ld"], j)
    assert j.posted_at is not None and j.posted_at.year == 2026 and "Python" in j.description


def test_instahyre_urls():
    assert instahyre.search_url("python", "Pune") == "https://www.instahyre.com/python-jobs-in-pune/"
    assert instahyre.search_url("data analyst", None) == "https://www.instahyre.com/data-analyst-jobs/"
