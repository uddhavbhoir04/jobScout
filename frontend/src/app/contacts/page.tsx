"use client";

import { ChevronDown, ExternalLink, FileText, History, Search, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { RunRow } from "@/components/home/HomeView";
import { api, API_URL, PLATFORM_LABEL, timeAgo, type Contact, type Page, type Post, type Run } from "@/lib/api";
import {
  Badge,
  buttonClass,
  Card,
  cn,
  EMAIL_STATUS_LABEL,
  emailStatusTone,
  EmptyState,
  ErrorNote,
  Input,
  PageHeader,
  Segmented,
  Skeleton,
} from "@/components/ui";

type View = "contacts" | "posts" | "history";

function initialView(): View {
  if (typeof window === "undefined") return "contacts";
  const v = new URLSearchParams(window.location.search).get("view");
  return v === "posts" || v === "history" ? v : "contacts";
}

export default function ContactsPage() {
  const [view, setViewState] = useState<View>(initialView);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const setView = (v: View) => {
    setViewState(v);
    setError(null);
    // keep the view in the URL so back/refresh/bookmarks land on the same tab
    window.history.replaceState(null, "", v === "contacts" ? "/contacts" : `/contacts?view=${v}`);
  };

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div>
      <PageHeader
        title="Contacts"
        description="Every recruiter you've found, the posts they came from, and your past searches. Each email and phone number appears only once."
        actions={
          <>
            <a href={`${API_URL}/api/contacts.xlsx`} className={buttonClass("secondary")}>Download Excel</a>
            <a href={`${API_URL}/api/contacts.csv`} className={buttonClass("ghost")}>CSV</a>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented<View>
          label="What to show"
          value={view}
          onChange={setView}
          options={[
            { value: "contacts", label: "People" },
            { value: "posts", label: "Posts" },
            { value: "history", label: "Past searches" },
          ]}
        />
        {view !== "history" && (
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={view === "contacts" ? "Search name, email, phone or role" : "Search poster, role or text"}
              aria-label={view === "contacts" ? "Search contacts" : "Search posts"}
              className="pl-9"
            />
          </div>
        )}
      </div>

      {error && <div className="mb-4"><ErrorNote message={error} /></div>}

      {view === "contacts" && <ContactsList query={query} onError={setError} />}
      {view === "posts" && <PostsList query={query} onError={setError} />}
      {view === "history" && <RunsList onError={setError} />}
    </div>
  );
}

const NoSearchesYet = () => (
  <Link href="/search" className={buttonClass("primary", "sm")}>Find leads</Link>
);

function None() {
  return <span className="text-zinc-400">None</span>;
}

function ContactsList({ query, onError }: { query: string; onError: (m: string) => void }) {
  const [data, setData] = useState<Page<Contact> | null>(null);
  useEffect(() => {
    api<Page<Contact>>(`/api/contacts?q=${encodeURIComponent(query)}`).then(setData).catch((e) => onError(e.message));
  }, [query, onError]);

  if (data === null) return <Card className="space-y-3 p-5"><Skeleton className="h-5" /><Skeleton className="h-5" /><Skeleton className="h-5" /></Card>;
  if (data.total === 0) {
    return (
      <Card>
        <EmptyState icon={Users} title={query ? "No one matches your search" : "No contacts yet"} action={query ? undefined : <NoSearchesYet />}>
          {query ? "Try a different name, email or role." : "Run a search and recruiters with an email or phone number show up here."}
        </EmptyState>
      </Card>
    );
  }

  const status = (c: Contact) =>
    c.email_status ? <Badge tone={emailStatusTone(c.email_status)}>{EMAIL_STATUS_LABEL[c.email_status] ?? c.email_status}</Badge> : <None />;
  const label = (c: Contact) => (c.name ? c.name : <span className="font-normal text-zinc-500">No name</span>);
  const name = (c: Contact) =>
    c.author_url ? (
      <a href={c.author_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
        {label(c)} <ExternalLink className="h-3.5 w-3.5 text-zinc-500" aria-label="(opens the post in a new tab)" />
      </a>
    ) : (
      <span className="font-medium text-ink">{label(c)}</span>
    );

  return (
    <Card className="overflow-hidden">
      {/* phones: one card per person */}
      <ul className="divide-y divide-line md:hidden">
        {data.items.map((c) => (
          <li key={c.id} className="space-y-1.5 px-4 py-4 text-sm">
            <div className="flex items-start justify-between gap-3">{name(c)}{status(c)}</div>
            {c.hiring_for && <p className="text-zinc-700">{c.hiring_for}</p>}
            {c.email && <p className="wrap-anywhere text-ink">{c.email}</p>}
            {c.phone && <p className="text-ink tabular-nums">{c.phone}</p>}
            <p className="text-[13px] text-zinc-600">Added {timeAgo(c.created_at)}</p>
          </li>
        ))}
      </ul>

      {/* tablet and up: table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-zinc-50 text-[13px] text-zinc-600">
            <tr>
              <Th>Name</Th>
              <Th>Email</Th>
              <Th>Phone</Th>
              <Th>Hiring for</Th>
              <Th>Email status</Th>
              <Th>Added</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.items.map((c) => (
              <tr key={c.id} className="hover:bg-zinc-50">
                <Td className="whitespace-nowrap">{name(c)}</Td>
                <Td className="whitespace-nowrap text-ink">{c.email || <None />}</Td>
                <Td className="whitespace-nowrap tabular-nums text-ink">{c.phone || <None />}</Td>
                <Td className="text-zinc-700"><div className="max-w-[20rem] truncate" title={c.hiring_for ?? undefined}>{c.hiring_for || <None />}</div></Td>
                <Td>{status(c)}</Td>
                <Td className="whitespace-nowrap text-[13px] text-zinc-600">{timeAgo(c.created_at)}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Footer shown={data.items.length} total={data.total} noun="contacts" />
    </Card>
  );
}

function PostsList({ query, onError }: { query: string; onError: (m: string) => void }) {
  const [data, setData] = useState<Page<Post> | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    api<Page<Post>>(`/api/posts?q=${encodeURIComponent(query)}`).then(setData).catch((e) => onError(e.message));
  }, [query, onError]);

  if (data === null) return <Card className="space-y-3 p-5"><Skeleton className="h-5" /><Skeleton className="h-5" /></Card>;
  if (data.items.length === 0) {
    return (
      <Card>
        <EmptyState icon={FileText} title={query ? "No posts match your search" : "No saved posts yet"} action={query ? undefined : <NoSearchesYet />}>
          {query ? "Try a different word or role." : "Posts you save while searching appear here with their full text."}
        </EmptyState>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden">
      <div className="divide-y divide-line">
        {data.items.map((p) => (
          <article key={p.id} className="px-5 py-4">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {p.author_url ? (
                <a href={p.author_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[15px] font-medium text-ink hover:underline">
                  {p.author || "Unknown poster"} <ExternalLink className="h-3.5 w-3.5 text-zinc-500" aria-label="(opens in a new tab)" />
                </a>
              ) : (
                <span className="text-[15px] font-medium text-ink">{p.author || "Unknown poster"}</span>
              )}
              <span className="text-[13px] text-zinc-600">posted {timeAgo(p.posted_at)}</span>
              {p.platform && <Badge dot={false}>{PLATFORM_LABEL[p.platform] ?? p.platform}</Badge>}
            </div>
            {p.job_title ? (
              <p className="mt-1 text-sm text-zinc-800">
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noreferrer" className="font-medium text-ink hover:underline">{p.job_title}</a>
                ) : (
                  <span className="font-medium text-ink">{p.job_title}</span>
                )}
                {[p.location, p.experience, p.salary, p.work_mode].filter(Boolean).map((x) => <span key={x} className="text-zinc-600"> · {x}</span>)}
              </p>
            ) : (
              p.hiring_for && <p className="mt-1 text-sm text-zinc-800">{p.hiring_for}</p>
            )}
            {(p.emails.length > 0 || p.phones.length > 0) && (
              <p className="wrap-anywhere mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
                {p.emails.map((e) => <span key={e}>{e}</span>)}
                {p.phones.map((ph) => <span key={ph} className="tabular-nums">{ph}</span>)}
              </p>
            )}
            {p.hashtags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">{p.hashtags.map((h) => <Badge key={h} dot={false}>{h}</Badge>)}</div>
            )}
            <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}
              className="mt-2 inline-flex h-8 items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-ink">
              {open === p.id ? "Hide the post" : "Read the post"}
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open === p.id && "rotate-180")} aria-hidden />
            </button>
            {open === p.id && <p className="wrap-anywhere mt-1 whitespace-pre-line rounded-md bg-zinc-50 p-3 text-[13px] leading-6 text-zinc-800">{p.text}</p>}
          </article>
        ))}
      </div>
      <Footer shown={data.items.length} total={data.total} noun="posts" />
    </Card>
  );
}

function RunsList({ onError }: { onError: (m: string) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  useEffect(() => {
    api<Run[]>("/api/runs?limit=50").then(setRuns).catch((e) => onError(e.message));
  }, [onError]);

  if (runs === null) return <Card className="space-y-3 p-5"><Skeleton className="h-5" /><Skeleton className="h-5" /></Card>;
  return (
    <Card className="overflow-hidden">
      {runs.length === 0 ? (
        <EmptyState icon={History} title="No searches yet" action={<NoSearchesYet />}>
          Each search you run is listed here, with a download of the contacts it found.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line">{runs.map((r) => <RunRow key={r.id} r={r} />)}</ul>
      )}
    </Card>
  );
}

function Th({ children }: { children: ReactNode }) {
  return <th scope="col" className="px-4 py-3 font-medium">{children}</th>;
}

function Td({ children, className }: { children: ReactNode; className?: string }) {
  return <td className={cn("px-4 py-3 align-middle", className)}>{children}</td>;
}

function Footer({ shown, total, noun }: { shown: number; total: number; noun: string }) {
  return (
    <div className="border-t border-line px-4 py-3 text-[13px] text-zinc-600">
      {shown < total ? `Showing the newest ${shown} of ${total} ${noun}. Download Excel for all of them.` : `${total} ${noun}`}
    </div>
  );
}
