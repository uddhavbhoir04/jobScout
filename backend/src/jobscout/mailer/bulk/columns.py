"""Column mapping shared by the PDF, OCR and Excel extractors.

Input: a 2-D list of cell strings (rows x columns). Output: records {sno, name, email, title, company}.
"""
import re

FIELDS = ("sno", "name", "email", "title", "company")

# Compared after normalisation (lower-case, alphanumerics only).
SYNONYMS = {
    "sno": {"sno", "sn", "srno", "sr", "serial", "serialno", "serialnumber", "no", "num", "number", "slno", "id",
            "index"},
    "name": {"name", "recruiter", "recruitername", "hrname", "hr", "contact", "contactname", "contactperson",
             "fullname", "person", "recruitersname"},
    "email": {"email", "emailid", "emailaddress", "mail", "mailid", "emails", "contactemail", "recruiteremail",
              "hremail", "emailaddresses"},
    "title": {"title", "jobtitle", "position", "role", "designation", "jobrole", "opening", "job", "jobposition",
              "post", "vacancy"},
    "company": {"company", "companyname", "organization", "organisation", "org", "employer", "firm", "client",
                "compnay"},
}

EMAIL_RE = re.compile(r"[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)
_SNO_RE = re.compile(r"^\d+\.?$")


def clean_cell(v) -> str:
    return re.sub(r"\s+", " ", "" if v is None else str(v)).strip()


def _norm_header(s) -> str:
    return re.sub(r"[^a-z0-9]", "", str(s or "").lower())


def has_email(cell) -> bool:
    return bool(EMAIL_RE.search(str(cell or "")))


def match_header(cell) -> str | None:
    """The field a header cell refers to, or None. '#' means sno."""
    raw = clean_cell(cell)
    if not raw:
        return None
    h = _norm_header(raw)
    if raw == "#":
        return "sno"
    if not h:
        return None
    for field in FIELDS:
        if h in SYNONYMS[field]:
            return field
    # loose contains-match for headers like "Recruiter Email ID" or "Job Title (Role)"
    if "email" in h or "mail" in h:
        return "email"
    if "company" in h or "organi" in h:
        return "company"
    if any(w in h for w in ("title", "position", "designation", "role")):
        return "title"
    if "name" in h or "recruiter" in h:
        return "name"
    if re.fullmatch(r"(s|sr|sl)?no", h):
        return "sno"
    return None


def score_header_row(row) -> tuple[int, dict[str, int]]:
    """(number of distinct fields matched, {field: column index}). A row with an email is never a header."""
    mapping: dict[str, int] = {}
    if any(has_email(c) for c in row):
        return 0, mapping
    for idx, cell in enumerate(row):
        field = match_header(cell)
        if field and field not in mapping:
            mapping[field] = idx
    return len(mapping), mapping


def detect_header_row(rows, scan: int = 10) -> tuple[int, dict[str, int]] | None:
    best = (-1, 0, {})
    for index, row in enumerate(rows[:scan]):
        score, mapping = score_header_row(row)
        if score > best[1]:
            best = (index, score, mapping)
    index, score, mapping = best
    # at least 2 recognised columns, one of which should be email
    if score >= 2 and ("email" in mapping or score >= 3):
        return index, mapping
    return None


def map_rows(rows) -> dict:
    """Header detection -> positional fallback (SNo, Name, Email, Title, Company) -> regex email."""
    cleaned = [[clean_cell(c) for c in r] for r in rows if isinstance(r, (list, tuple))]
    cleaned = [r for r in cleaned if any(r)]
    header = detect_header_row(cleaned)
    records: list[dict] = []

    if header:
        strategy = "header"
        index, mapping = header
        for row in cleaned[index + 1:]:
            if score_header_row(row)[0] >= 2:
                continue  # repeated header (e.g. on every PDF page)
            row_has_email = any(has_email(c) for c in row)
            if not row_has_email and sum(1 for c in row if c) <= 1:
                continue  # footers, page numbers, stray notes
            rec = {f: clean_cell(row[mapping[f]]) if f in mapping and mapping[f] < len(row) else "" for f in FIELDS}
            if not rec["email"]:  # misaligned cells: take an email from anywhere in the row
                m = EMAIL_RE.search(" ".join(row))
                rec["email"] = m.group(0) if m else ""
            records.append(rec)
    else:
        strategy = "positional"
        for row in cleaned:
            email_idx = next((i for i, c in enumerate(row) if has_email(c)), -1)
            if email_idx == -1:
                continue
            if len(row) >= 5 and email_idx == 2:
                records.append(dict(zip(FIELDS, row[:5])))
            else:
                strategy = "regex"
                rest = [c for i, c in enumerate(row) if i != email_idx]
                parts = rest if rest and _SNO_RE.match(rest[0]) else ["", *rest]
                parts += [""] * (4 - len(parts))
                sno, name, title, company = parts[:4]
                records.append({"sno": sno, "name": name, "email": EMAIL_RE.search(row[email_idx]).group(0),
                                "title": title, "company": company})

    records = [r for r in records if any(r[f] for f in FIELDS)]
    return {"records": records, "strategy": strategy, "columns": header[1] if header else None}
