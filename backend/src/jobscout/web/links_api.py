"""Job links: the saved jobs with their apply links, and the Excel export.
Starting a search is POST /api/links in web/app.py (it shares the browser-job bookkeeping)."""
import io
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import delete, func, or_, select

from jobscout.db.models import JobLink, Platform, ScrapeRun, User
from jobscout.db.session import new_session
from jobscout.web.auth import current_user

router = APIRouter(prefix="/api", tags=["links"])
Me = Depends(current_user)

Site = Literal["linkedin", "naukri", "indeed"]
ApplyType = Literal["easy_apply", "external", "unknown"]
SITE_NAME = {"linkedin": "LinkedIn", "naukri": "Naukri", "indeed": "Indeed"}
APPLY_TYPE_NAME = {"easy_apply": "Easy Apply", "external": "Company site", "unknown": "Not found"}
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
# (header, width)
XLSX_COLUMNS = (("SNo", 6), ("Site", 10), ("Job title", 40), ("Company", 28), ("Location", 24),
                ("Experience", 12), ("Salary", 18), ("Work mode", 11), ("Posted", 12), ("Apply type", 13),
                ("Job link", 50), ("Apply link", 50), ("Keyword", 20))
MAX_EXPORT = 20_000


def _iso(dt):
    return dt.isoformat() if dt else None


def _query(user_id: int, platform: Site | None, run_ids: list[int] | None, apply_type: ApplyType | None,
           q: str | None):
    stmt = select(JobLink).where(JobLink.user_id == user_id)
    if platform:
        stmt = stmt.where(JobLink.platform == Platform(platform))
    if run_ids:
        stmt = stmt.where(JobLink.run_id.in_(run_ids))
    if apply_type:
        stmt = stmt.where(JobLink.apply_type == apply_type)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(JobLink.title.ilike(like), JobLink.company.ilike(like), JobLink.location.ilike(like),
                              JobLink.keyword.ilike(like)))
    return stmt


def _check_runs(s, user_id: int, run_ids: list[int] | None) -> None:
    if run_ids:
        mine = set(s.scalars(select(ScrapeRun.id).where(ScrapeRun.id.in_(run_ids), ScrapeRun.user_id == user_id)))
        if mine != set(run_ids):
            raise HTTPException(404, "Search not found.")


def _cell(v):
    """Scraped text starting with "=" would be stored as a formula: keep it as text."""
    return " " + v if isinstance(v, str) and v.startswith("=") else v


def _link_dict(j: JobLink) -> dict:
    return {"id": j.id, "platform": j.platform.value, "external_id": j.external_id, "job_url": j.job_url,
            "apply_url": j.apply_url, "apply_type": j.apply_type, "title": j.title, "company": j.company,
            "location": j.location, "experience": j.experience, "salary": j.salary, "work_mode": j.work_mode,
            "posted_at": _iso(j.posted_at), "keyword": j.keyword, "run_id": j.run_id,
            "created_at": _iso(j.created_at)}


@router.get("/links")
def list_links(platform: Site | None = None, run_id: list[int] | None = Query(None),
               apply_type: ApplyType | None = None, q: str | None = Query(None, max_length=200),
               limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0), user: User = Me):
    with new_session() as s:
        _check_runs(s, user.id, run_id)
        stmt = _query(user.id, platform, run_id, apply_type, q)
        total = s.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = s.scalars(stmt.order_by(JobLink.id.desc()).limit(limit).offset(offset)).all()
        return {"total": total, "items": [_link_dict(j) for j in rows]}


@router.get("/links.xlsx")
def export_links(platform: Site | None = None, run_id: list[int] | None = Query(None),
                 apply_type: ApplyType | None = None, q: str | None = Query(None, max_length=200),
                 user: User = Me):
    """Excel sheet of the saved job links (with the same filters as the list). Both link columns are
    clickable; anything not found is left blank."""
    from openpyxl import Workbook
    from openpyxl.styles import Font

    wb = Workbook()
    ws = wb.active
    ws.title = "Job links"
    ws.append([h for h, _ in XLSX_COLUMNS])
    for cell in ws[1]:
        cell.font = Font(bold=True)
    ws.freeze_panes = "A2"
    link_font = Font(color="0563C1", underline="single")
    with new_session() as s:
        _check_runs(s, user.id, run_id)
        stmt = _query(user.id, platform, run_id, apply_type, q).order_by(JobLink.id).limit(MAX_EXPORT)
        for n, j in enumerate(s.scalars(stmt), start=1):
            ws.append([n, SITE_NAME.get(j.platform.value, j.platform.value), *map(_cell, (
                j.title, j.company, j.location, j.experience, j.salary, j.work_mode)),
                j.posted_at.date() if j.posted_at else None, APPLY_TYPE_NAME.get(j.apply_type, j.apply_type),
                *map(_cell, (j.job_url, j.apply_url, j.keyword))])
            for col in (11, 12):
                cell = ws.cell(row=n + 1, column=col)
                if isinstance(cell.value, str) and cell.value.startswith("http"):
                    cell.hyperlink = cell.value
                    cell.font = link_font
            ws.cell(row=n + 1, column=9).number_format = "yyyy-mm-dd"
    for i, (_, width) in enumerate(XLSX_COLUMNS):
        ws.column_dimensions[chr(ord("A") + i)].width = width
    ws.auto_filter.ref = ws.dimensions
    buf = io.BytesIO()
    wb.save(buf)
    name = "job-links" + (f"-run-{'-'.join(map(str, run_id))}" if run_id else "") + ".xlsx"
    return Response(buf.getvalue(), media_type=XLSX_TYPE,
                    headers={"Content-Disposition": f"attachment; filename={name}"})


@router.delete("/links/{link_id}", status_code=204)
def delete_link(link_id: int, user: User = Me):
    with new_session() as s:
        res = s.execute(delete(JobLink).where(JobLink.id == link_id, JobLink.user_id == user.id))
        if not res.rowcount:
            raise HTTPException(404, "Link not found.")
        s.commit()
