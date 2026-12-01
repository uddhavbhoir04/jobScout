"""Read recruiter lists from PDF (text or OCR), Excel (.xlsx/.xls), CSV and pasted text."""
import csv
import io
import statistics
from pathlib import Path

from jobscout.mailer.bulk.columns import EMAIL_RE, clean_cell, has_email, map_rows, score_header_row

MIN_CHARS_PER_PAGE = 20
MAX_OCR_PAGES = 30
_SNO = __import__("re").compile(r"^\d+\.?$")


class UnsupportedFile(ValueError):
    pass


class OcrUnavailable(RuntimeError):
    pass


def _median(values) -> float:
    values = [v for v in values if v]
    return statistics.median(values) if values else 0.0


# ------------------------------------------------------------------ table rebuild from positioned words
# items: {"str", "x", "y", "w", "h"} with y growing downward (same as job-mailer's tableReconstruction.js)
def _group_lines(items: list[dict]) -> list[dict]:
    tol = max(2.0, _median([i["h"] for i in items]) * 0.5)
    lines: list[dict] = []
    for it in sorted((i for i in items if clean_cell(i["str"])), key=lambda i: (i["y"], i["x"])):
        if lines and abs(lines[-1]["y"] - it["y"]) <= tol:
            lines[-1]["items"].append(it)
        else:
            lines.append({"y": it["y"], "items": [it]})
    for line in lines:
        line["items"].sort(key=lambda i: i["x"])
    return lines


def _split_by_gaps(line: dict) -> list[dict]:
    char_w = _median([i["w"] / len(i["str"]) for i in line["items"] if i["w"] and i["str"]]) or 5
    cells: list[dict] = []
    cur = None
    for it in line["items"]:
        end = it["x"] + (it["w"] or len(it["str"]) * char_w)
        if cur and it["x"] - cur["end"] <= char_w * 1.5:
            cur["text"] += (" " if it["x"] - cur["end"] > char_w * 0.25 else "") + it["str"]
            cur["end"] = end
        else:
            cur = {"x": it["x"], "text": it["str"], "end": end}
            cells.append(cur)
    return [{"x": c["x"], "text": clean_cell(c["text"])} for c in cells]


def _assign(cells: list[dict], col_starts: list[float]) -> list[str]:
    out = [""] * len(col_starts)
    for cell in cells:
        idx = 0
        for i, start in enumerate(col_starts):
            if cell["x"] + 4 >= start:
                idx = i
        out[idx] = f"{out[idx]} {cell['text']}" if out[idx] else cell["text"]
    return out


def reconstruct_rows(pages: list[list[dict]]) -> list[list[str]]:
    rows: list[list[str]] = []
    header = None
    header_emitted = False
    for items in pages:
        lines = _group_lines(items)
        line_h = _median([b["y"] - a["y"] for a, b in zip(lines, lines[1:])]) or 12
        prev = None
        for line in lines:
            cells = _split_by_gaps(line)
            texts = [c["text"] for c in cells]
            if score_header_row(texts)[0] >= 2 and not any(has_email(t) for t in texts):
                header = [c["x"] for c in cells]
                if not header_emitted:
                    rows.append(texts)
                    header_emitted = True
                prev = None
                continue
            if header is None:
                rows.append(texts)  # no layout yet: map_rows tries positional / regex fallback
                continue
            row = _assign(cells, header)
            wrapped = (prev is not None and not any(has_email(t) for t in row) and not _SNO.match(row[0])
                       and line["y"] - prev["y"] <= line_h * 1.6)
            if wrapped:  # text that wrapped onto a second line inside a cell
                for i, t in enumerate(row):
                    if t:
                        prev["row"][i] = f"{prev['row'][i]} {t}" if prev["row"][i] else t
                prev["y"] = line["y"]
                continue
            rows.append(row)
            prev = {"y": line["y"], "row": row}
    return rows


# ------------------------------------------------------------------ PDF
def _pdf_pages(path: Path) -> list[list[dict]]:
    import pdfplumber

    pages = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            words = page.extract_words(keep_blank_chars=False, use_text_flow=False, x_tolerance=1.5)
            pages.append([{"str": w["text"], "x": w["x0"], "y": w["top"], "w": w["x1"] - w["x0"],
                           "h": w["bottom"] - w["top"]} for w in words])
    return pages


def extract_pdf(path: Path) -> dict:
    pages = _pdf_pages(path)
    chars = sum(len(i["str"].strip()) for p in pages for i in p)
    if not pages or chars < MIN_CHARS_PER_PAGE * len(pages):
        return {"records": [], "requires_ocr": True, "pages": len(pages), "strategy": "none"}
    result = map_rows(reconstruct_rows(pages))
    return {**result, "requires_ocr": not result["records"], "pages": len(pages)}


def ocr_available() -> bool:
    try:
        import pdf2image  # noqa: F401
        import pytesseract

        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def extract_pdf_ocr(path: Path) -> dict:
    """Scanned PDFs: render each page and read words with Tesseract (optional extra: jobscout[ocr])."""
    if not ocr_available():
        raise OcrUnavailable("OCR isn't installed on the server (pip install 'jobscout[ocr]' plus the "
                             "tesseract and poppler programs). Upload an Excel/CSV or a text PDF instead.")
    import pytesseract
    from pdf2image import convert_from_path

    pages = []
    for img in convert_from_path(str(path), dpi=200, last_page=MAX_OCR_PAGES):
        d = pytesseract.image_to_data(img, output_type=pytesseract.Output.DICT)
        pages.append([{"str": t, "x": d["left"][i], "y": d["top"][i], "w": d["width"][i], "h": d["height"][i]}
                      for i, t in enumerate(d["text"]) if t and t.strip() and float(d["conf"][i]) > 30])
    result = map_rows(reconstruct_rows(pages))
    return {**result, "requires_ocr": False, "pages": len(pages)}


# ------------------------------------------------------------------ spreadsheets
def _xlsx_sheets(path: Path):
    from openpyxl import load_workbook

    wb = load_workbook(path, read_only=True, data_only=True)
    try:
        for ws in wb.worksheets:
            yield ws.title, [["" if v is None else v for v in row] for row in ws.iter_rows(values_only=True)]
    finally:
        wb.close()


def _xls_sheets(path: Path):
    import xlrd

    book = xlrd.open_workbook(str(path))
    for sheet in book.sheets():
        yield sheet.name, [sheet.row_values(r) for r in range(sheet.nrows)]


def _csv_sheets(path: Path):
    raw = path.read_bytes()
    text = raw.decode("utf-8-sig", errors="replace")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    yield "csv", list(csv.reader(io.StringIO(text), dialect))


def _cell_text(v) -> str:
    if isinstance(v, float) and v.is_integer():
        return str(int(v))  # 1.0 -> "1" (serial numbers)
    return clean_cell(v)


def extract_spreadsheet(path: Path) -> dict:
    ext = path.suffix.lower()
    sheets = _xlsx_sheets(path) if ext == ".xlsx" else _xls_sheets(path) if ext == ".xls" else _csv_sheets(path)
    for name, rows in sheets:
        rows = [[_cell_text(c) for c in r] for r in rows]
        if not rows:
            continue
        result = map_rows(rows)
        if result["records"]:
            return {**result, "sheet": name, "requires_ocr": False}
    return {"records": [], "strategy": "none", "sheet": None, "requires_ocr": False}


ALLOWED = (".pdf", ".xlsx", ".xls", ".csv")


def extract_file(path: Path, ocr: bool = False) -> dict:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return extract_pdf_ocr(path) if ocr else extract_pdf(path)
    if ext in (".xlsx", ".xls", ".csv"):
        return extract_spreadsheet(path)
    raise UnsupportedFile(f"Unsupported file type: {ext or 'none'}. Upload a PDF, Excel or CSV file.")


# ------------------------------------------------------------------ typed / pasted text
def parse_text(text: str) -> list[dict]:
    """One recruiter per line; cells split by tab (spreadsheet copy) or comma/semicolon.
    Accepts: email | Name, email | Name, email, Title, Company | SNo, Name, email, Title, Company.
    A header line is detected automatically."""
    import re

    rows = []
    for line in str(text or "").splitlines():
        line = line.strip()
        if line:
            rows.append([c.strip() for c in (line.split("\t") if "\t" in line else re.split(r"[,;]", line))])
    records = map_rows(rows)["records"]
    have = {r["email"].strip().lower() for r in records}
    # keep lines with an '@' but no valid email, so typos show up as invalid instead of vanishing
    # (with a header row, map_rows already kept them: don't add them twice)
    for row in rows:
        if any(EMAIL_RE.search(c) for c in row):
            continue
        idx = next((i for i, c in enumerate(row) if "@" in c), -1)
        if idx == -1 or row[idx].strip().lower() in have:
            continue
        rest = [c for i, c in enumerate(row) if i != idx]
        parts = rest if rest and _SNO.match(rest[0]) else ["", *rest]
        parts += [""] * (4 - len(parts))
        sno, name, title, company = parts[:4]
        records.append({"sno": sno, "name": name, "email": row[idx], "title": title, "company": company})
    return records
