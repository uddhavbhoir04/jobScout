"""Bulk mailer list extraction (no database). Sample files come from the old job-mailer app."""
from pathlib import Path

import pytest

from jobscout.mailer.bulk.columns import map_rows, match_header
from jobscout.mailer.bulk.extract import extract_file, parse_text
from jobscout.mailer.bulk.validate import dedupe_key, validate_email

SAMPLES = Path(__file__).resolve().parents[3] / "job-mailer" / "backend" / "sample-data"
needs_samples = pytest.mark.skipif(not (SAMPLES / "recruiters.xlsx").exists(), reason="job-mailer sample files not found")


def _rows(records):
    return [[r["sno"], r["name"], r["email"], r["title"], r["company"]] for r in records]


def test_header_synonyms():
    assert match_header("S.No") == "sno"
    assert match_header("#") == "sno"
    assert match_header("E-mail Address") == "email"
    assert match_header("Recruiter Name") == "name"
    assert match_header("Job Title") == "title"
    assert match_header("Designation") == "title"
    assert match_header("Organisation") == "company"
    assert match_header("Nimbus Labs") is None


def test_header_below_title_and_reordered_columns():
    res = map_rows([["Recruiter list Q3"], [], ["Company", "Mail ID", "HR Name", "Position"],
                    ["Acme", "hr@acme.example.com", "Sam", "Dev"]])
    assert res["strategy"] == "header"
    assert res["records"][0] == {"sno": "", "name": "Sam", "email": "hr@acme.example.com", "title": "Dev", "company": "Acme"}


def test_positional_fallback():
    res = map_rows([["1", "Sam", "sam@example.com", "Dev", "Acme"]])
    assert res["strategy"] == "positional" and res["records"][0]["company"] == "Acme"


def test_parse_text_keeps_typos_visible():
    recs = parse_text("Priya, priya@acme.com, Node Dev, Acme\nbroken@acme\n\nhr@x.io")
    emails = [r["email"] for r in recs]
    assert "priya@acme.com" in emails and "hr@x.io" in emails and "broken@acme" in emails
    assert validate_email("broken@acme")[1] is False


def test_validation_and_dedupe():
    assert validate_email(" <John.Doe@Example.COM>; ") == ("john.doe@example.com", True, None)
    assert validate_email("rahul.verma.example.com")[2] == "Invalid email format"
    assert validate_email("")[2] == "Missing email"
    assert dedupe_key("A@x.com", " Acme ", "Dev") == dedupe_key("a@x.com", "acme", "dev")


@needs_samples
def test_excel_pdf_agree():
    xlsx = extract_file(SAMPLES / "recruiters.xlsx")
    xls = extract_file(SAMPLES / "recruiters.xls")
    pdf = extract_file(SAMPLES / "recruiters.pdf")  # 2 pages, repeated header, wrapped cell, footer
    assert xlsx["strategy"] == "header" and len(xlsx["records"]) == 25
    assert _rows(xls["records"]) == _rows(xlsx["records"])
    assert pdf["requires_ocr"] is False and pdf["pages"] == 2
    assert _rows(pdf["records"]) == _rows(xlsx["records"])
    long_name = next(r for r in pdf["records"] if r["name"] == "Meera Nair")
    assert long_name["company"] == "International Business Software Consulting Services Private Limited"


@needs_samples
def test_scanned_pdf_needs_ocr():
    res = extract_file(SAMPLES / "recruiters-scanned.pdf")
    assert res["requires_ocr"] is True and res["records"] == []


def test_csv(tmp_path):
    p = tmp_path / "list.csv"
    p.write_text("Name;Email;Title;Company\nSam;sam@acme.io;Dev;Acme\n", encoding="utf-8")
    assert extract_file(p)["records"] == [{"sno": "", "name": "Sam", "email": "sam@acme.io", "title": "Dev", "company": "Acme"}]
