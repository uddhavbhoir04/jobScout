"""Remove data jobscout doesn't need, to stay well inside a small database plan (e.g. 1 GB).

`find(session)` lists what would go, per kind, with an estimate of the space it uses; `delete(...)`
removes it. Nothing a person acted on is touched: contacts you've emailed (or drafted an email for)
and the posts they came from are always kept, as are running searches and sent applications.
"""
from dataclasses import dataclass, field
from datetime import timedelta

from sqlalchemy import delete, exists, func, not_, select, text
from sqlalchemy.orm import Session

from jobscout.db.models import (
    Application,
    ApplyStatus,
    Contact,
    ContactPost,
    EmailOutreach,
    EmailStatus,
    Post,
    RunStatus,
    ScrapeRun,
    UserSession,
)
from jobscout.extract.dates import now

# Outreach in one of these states means a person acted on the contact: keep it and its posts.
ACTED_ON = (EmailStatus.drafted, EmailStatus.sending, EmailStatus.sent, EmailStatus.bounced, EmailStatus.replied)


@dataclass
class Item:
    key: str
    label: str
    table: type
    ids: list[int] = field(default_factory=list)
    bytes: int = 0


def _acted_on_post_ids():
    """Posts linked to a contact whose outreach a person acted on (drafted / sent / replied...)."""
    return (select(ContactPost.post_id)
            .join(EmailOutreach, EmailOutreach.contact_id == ContactPost.contact_id)
            .where(EmailOutreach.status.in_(ACTED_ON)))


def _empty(col):
    return func.cardinality(col) == 0


def queries(older_than_days: int | None = None) -> list[tuple[str, str, type, object]]:
    """(key, label, model, select of ids) for every kind of unneeded data."""
    keep_posts = _acted_on_post_ids()
    out = [
        ("posts_no_contact", "Posts with no email or phone", Post,
         select(Post.id).where(_empty(Post.emails), _empty(Post.phones), Post.id.not_in(keep_posts))),
        ("contacts_name_only", "Contacts with no email or phone", Contact,
         select(Contact.id).where(Contact.email.is_(None), Contact.phone.is_(None),
                                  not_(exists().where(EmailOutreach.contact_id == Contact.id,
                                                      EmailOutreach.status.in_(ACTED_ON))))),
        ("runs_empty", "Searches that saved nothing", ScrapeRun,
         select(ScrapeRun.id).where(ScrapeRun.posts_saved == 0, ScrapeRun.status != RunStatus.running,
                                    ScrapeRun.finished_at.is_not(None))),
        ("applications_dead", "Auto-apply rows that failed or were dry runs", Application,
         select(Application.id).where(Application.status.in_((ApplyStatus.failed, ApplyStatus.dry_run)))),
        ("sessions_expired", "Expired logins", UserSession,
         select(UserSession.id).where(UserSession.expires_at < func.now())),
    ]
    if older_than_days is not None:
        cutoff = now() - timedelta(days=older_than_days)
        out.append((
            "posts_old", f"Posts saved more than {older_than_days} days ago", Post,
            select(Post.id).where(Post.scraped_at < cutoff, Post.id.not_in(keep_posts)),
        ))
    return out


def find(session: Session, older_than_days: int | None = None) -> list[Item]:
    items: list[Item] = []
    seen_posts: set[int] = set()
    for key, label, model, q in queries(older_than_days):
        ids = list(session.scalars(q))
        if model is Post:   # an old post with no contact is counted once
            ids = [i for i in ids if i not in seen_posts]
            seen_posts.update(ids)
        size = 0
        if ids:
            size = session.scalar(
                select(func.coalesce(func.sum(func.pg_column_size(text(model.__tablename__ + ".*"))), 0))
                .select_from(model).where(model.id.in_(ids))) or 0
        items.append(Item(key, label, model, ids, int(size)))
    return items


def delete_items(session: Session, items: list[Item]) -> dict[str, int]:
    """Delete everything in `items`. Linked rows go with them (contact links, outreach of deleted
    contacts); posts / runs referenced elsewhere are just unlinked (ON DELETE SET NULL)."""
    done: dict[str, int] = {}
    for it in items:
        if not it.ids:
            continue
        res = session.execute(delete(it.table).where(it.table.id.in_(it.ids)))
        done[it.key] = res.rowcount or 0
    session.commit()
    return done


def size_report(session: Session) -> tuple[int, list[tuple[str, int, int]]]:
    """(database bytes, [(table, bytes incl. indexes, rows)]) for the public tables."""
    total = session.scalar(text("select pg_database_size(current_database())"))
    rows = session.execute(text("""
        select c.relname, pg_total_relation_size(c.oid)
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
        order by pg_total_relation_size(c.oid) desc""")).all()
    # exact counts (the planner's estimate can be stale); cheap at the sizes jobscout runs at
    return int(total), [(name, int(size), int(session.scalar(text(f'select count(*) from "{name}"'))))
                        for name, size in rows]
