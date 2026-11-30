"use client";

import { Check, ChevronDown, Copy, ExternalLink, SearchCheck, Square } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { API_URL, linksExcelUrl, type JobEvent, type JobStatus, type LogEvent, type PostEvent, type ProgressEvent, type SummaryEvent } from "@/lib/api";
import { Badge, Button, buttonClass, Card, cn, EmptyState, Notice, Segmented, Spinner } from "../ui";
import { QAList, STATUS as APPLY_STATUS } from "../apply/ApplicationsList";
import { APPLY_TYPE } from "../links/LinksList";

const SITE: Record<string, string> = {
  linkedin: "LinkedIn", telegram: "Telegram", naukri: "Naukri", indeed: "Indeed",
  foundit: "foundit", instahyre: "Instahyre", cutshort: "Cutshort", wellfound: "Wellfound", all: "all sites",
};
/** "All sites" searches: one event when a site starts and one when it's done. */
type SiteEvent = JobEvent & { type: "site"; status: "start" | "done"; site: string; name: string; index?: number; total?: number;
  collected?: number; stop_reason?: string; skipped?: boolean; run_id?: number | null };
/** What a run collects: LinkedIn/Telegram contacts, Naukri/Indeed jobs with an email, auto-apply applications,
 *  or job links (every matching job, with where to apply). */
type Unit = "contacts" | "jobs" | "applications" | "links";

const STOP_REASON: Record<string, string> = {
  "target reached": "Found all the contacts you asked for.",
  "stopped by you": "You stopped the search.",
  "no working LinkedIn account left": "No LinkedIn account could stay logged in. Log in again in Settings.",
  "no channel could be read": "None of your Telegram channels could be read. Check them in Settings.",
};

function reasonText(summary: SummaryEvent, telegram: boolean, source: string, unit: Unit) {
  const known = STOP_REASON[summary.stop_reason];
  if (known && unit === "contacts") return known;
  if (unit === "applications") {
    if (summary.stop_reason === "target reached") return "Sent all the applications you asked for.";
    if (summary.stop_reason === "stopped by you") return "You stopped auto apply.";
    return summary.stop_reason.charAt(0).toUpperCase() + summary.stop_reason.slice(1) + ".";
  }
  if (unit === "links") {
    if (summary.stop_reason === "target reached") return "Found all the jobs you asked for.";
    if (summary.stop_reason === "stopped by you") return "You stopped the search.";
    const sites = summary.sites ?? [];
    if (sites.length > 0 && sites.every((x) => x.stop_reason === "target reached")) return "Found all the jobs you asked for on every site.";
    return "Done. How each site went is listed above.";
  }
  if (unit === "jobs") {
    if (summary.stop_reason === "target reached") return "Found all the jobs you asked for.";
    if (summary.stop_reason === "stopped by you") return "You stopped the search.";
    if (summary.stop_reason.startsWith("no more jobs with an email")) {
      return `${SITE[source]} has no more jobs with an email in the description for these keywords and dates. More keywords, more locations or a wider date range may find more.`;
    }
    return summary.stop_reason;
  }
  if (summary.stop_reason.startsWith("no more matching")) {
    return telegram
      ? "There are no more matching posts in your channels for these dates. A wider date range, more keywords or another channel may find more."
      : "LinkedIn has no more matching posts for these hashtags and dates. A wider date range or more role hashtags may find more.";
  }
  if (summary.stop_reason.startsWith("searched every site")) {
    return "Every site was searched and the total is still under your target. More keywords, more locations or a wider date range may find more.";
  }
  if (summary.stop_reason.startsWith("safety limit")) return "Stopped after checking a lot of posts without reaching your target.";
  return summary.stop_reason;
}

export function LiveFeed({
  events,
  status,
  onStop,
  stopping,
}: {
  events: JobEvent[];
  status: JobStatus | null;
  onStop: () => void;
  stopping: boolean;
}) {
  const [view, setView] = useState<"saved" | "skipped">("saved");

  const { posts, logs, progress, summary, start, siteEvents } = useMemo(() => {
    const siteEvents: SiteEvent[] = [];
    const posts: PostEvent[] = [];
    const logs: LogEvent[] = [];
    let progress: ProgressEvent | null = null;
    let summary: SummaryEvent | null = null;
    let start: JobEvent | null = null;
    for (const e of events) {
      if (e.type === "post") posts.push(e as PostEvent);
      else if (e.type === "log" || e.type === "error") logs.push(e as LogEvent);
      else if (e.type === "progress") progress = e as ProgressEvent;
      else if (e.type === "summary") summary = e as SummaryEvent;
      else if (e.type === "start") start = e;
      else if (e.type === "site") siteEvents.push(e as SiteEvent);
    }
    return { posts: posts.reverse(), logs, progress, summary, start, siteEvents };
  }, [events]);

  if (!status) {
    return (
      <Card>
        <EmptyState icon={SearchCheck} title="Your results will appear here">
          Set up a search on the left and press Start. Every post with a recruiter&apos;s email or phone is shown here
          the moment it&apos;s found, and added to your contacts.
        </EmptyState>
      </Card>
    );
  }

  const startUnit = ((start?.unit as Unit | undefined) ?? "contacts") as Unit;
  const unit: Unit = start?.source === "links" ? "links" : startUnit;
  const linkSites = ((start?.sources as string[] | undefined) ?? []).map((s) => SITE[s] ?? s);
  const source = (start?.source as string | undefined) ?? "linkedin";
  // auto apply: jobs left for you ("needs you") and failures belong with the results, not the skipped list
  const isResult = (p: PostEvent) => p.status === "saved" || p.apply_status === "needs_you" || p.apply_status === "failed";
  const saved = posts.filter(isResult);
  const skipped = posts.filter((p) => !isResult(p));
  const collected = summary?.collected ?? progress?.collected ?? posts.filter((p) => p.status === "saved" && p.counted !== false).length;
  const scanned = summary?.scanned ?? progress?.scanned ?? 0;
  const limit = (start?.limit as number | undefined) ?? progress?.limit ?? 0;
  const telegram = start?.source === "telegram";
  const pct = limit ? Math.min(100, Math.round((collected / limit) * 100)) : 0;
  const running = status === "running";
  const currentSite = [...siteEvents].reverse().find((e) => e.status === "start");
  const finishedSites = siteEvents.filter((e) => e.status === "done");
  const visible = view === "saved" ? saved : skipped;
  const lastLog = logs[logs.length - 1];

  return (
    <Card className="overflow-hidden">
      {/* status + progress */}
      <div className="border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {running ? <Spinner label="Searching" className="text-brand-700" /> : (
            <span className={cn("h-2.5 w-2.5 rounded-full", status === "done" ? "bg-brand-600" : status === "error" ? "bg-red-600" : "bg-zinc-400")} aria-hidden />
          )}
          <h2 className="text-[15px] font-semibold text-ink" aria-live="polite">
            {unit === "applications"
              ? running ? `Applying on ${SITE[source]}${start?.dry_run ? " (dry run)" : ""}` : status === "done" ? "Auto apply finished" : status === "stopped" ? "Auto apply stopped" : "Auto apply failed"
              : running
                ? unit === "links" ? `Finding job links on ${linkSites.join(", ")}`
                : source === "all" && currentSite
                  ? `Searching ${currentSite.name} (${currentSite.index} of ${currentSite.total})`
                  : `Searching ${SITE[source] ?? "LinkedIn"}`
                : status === "done" ? "Search finished" : status === "stopped" ? "Search stopped" : "Search failed"}
          </h2>
          {running && (
            <Button size="sm" variant="danger" className="ml-auto" onClick={onStop} disabled={stopping}>
              {stopping ? <Spinner label="Stopping" /> : <Square className="h-3.5 w-3.5" aria-hidden />}
              {stopping ? "Stopping" : "Stop"}
            </Button>
          )}
        </div>

        <p className="mt-3 text-sm text-zinc-700">
          <span className="text-2xl font-semibold tabular-nums text-ink">{collected}</span>
          {limit > 0 && <span className="tabular-nums"> of {limit}</span>}{" "}
          {unit === "applications" ? (start?.dry_run ? "applications filled (not sent)" : "applications sent")
            : unit === "jobs" ? "jobs with an email saved" : unit === "links" ? "job links saved" : "new contacts found"}
          <span className="text-zinc-600"> · {scanned} {unit === "contacts" ? "posts" : "jobs"} checked</span>
        </p>
        {limit > 0 && (
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-zinc-100" role="progressbar" aria-label="Progress"
            aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-brand-600 transition-[width] duration-500" style={{ width: `${pct}%` }} />
          </div>
        )}
        {running && lastLog && <p className="mt-2 truncate text-[13px] text-zinc-600">{lastLog.message}</p>}
        {unit === "links" && (summary?.sites?.length ?? 0) > 0 && (
          <ul className="mt-3 space-y-1 text-[13px] text-zinc-700">
            {summary!.sites!.map((x) => (
              <li key={x.site}>
                <span className="font-medium text-ink">{x.name}:</span> {x.collected} saved
                {x.stop_reason && x.stop_reason !== "target reached" ? ` · ${x.stop_reason}` : ""}
              </li>
            ))}
          </ul>
        )}
        {source === "all" && finishedSites.length > 0 && (
          <ul className="mt-3 space-y-1 text-[13px] text-zinc-700">
            {finishedSites.map((e) => (
              <li key={e.seq}>
                <span className="font-medium text-ink">{e.name}:</span>{" "}
                {e.skipped ? <span className="text-amber-800">skipped ({e.stop_reason})</span> : <>{e.collected} found{e.stop_reason ? ` · ${e.stop_reason}` : ""}</>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {summary && <SummaryBox summary={summary} telegram={telegram} source={source} unit={unit} />}

      {logs.some((l) => l.type === "error" || l.level === "error" || l.level === "warning") && !running && (
        <div className="border-b border-line px-5 py-3">
          {logs.filter((l) => l.type === "error" || l.level === "error").slice(-1).map((l) => (
            <Notice key={l.seq} tone="error">{l.message}</Notice>
          ))}
        </div>
      )}

      {/* list */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <Segmented
          label="Which posts to show"
          value={view}
          onChange={setView}
          options={[
            { value: "saved", label: <>Found <span className="ml-1.5 tabular-nums text-zinc-500">{saved.length}</span></> },
            { value: "skipped", label: <>Skipped <span className="ml-1.5 tabular-nums text-zinc-500">{skipped.length}</span></> },
          ]}
        />
      </div>
      <div className="mt-3 max-h-[70vh] divide-y divide-line overflow-y-auto border-t border-line">
        {visible.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-zinc-600">
            {view === "saved"
              ? running
                ? unit === "applications" ? "Looking for Easy Apply jobs. Each application shows up here as it's sent."
                  : unit === "jobs" ? "Checking jobs. Jobs with an email show up here as soon as they're found."
                  : unit === "links" ? "Checking jobs. Each matching job shows up here with its apply link."
                  : "Checking posts. Contacts show up here as soon as they're found."
                : unit === "applications" ? "Nothing was applied to in this run." : unit === "jobs" ? "No jobs with an email were found."
                : unit === "links" ? "No new matching jobs were found." : "No contacts were found in this search."
              : "No posts skipped."}
          </p>
        )}
        {visible.map((p) =>
          p.kind === "application" && p.apply_status !== "skipped" ? <ApplicationEvent key={p.seq} p={p} />
            : p.kind === "link" && p.status === "saved" ? <LinkEvent key={p.seq} p={p} />
            : p.status === "saved" ? <SavedPost key={p.seq} p={p} /> : <SkippedPost key={p.seq} p={p} />,
        )}
      </div>

      {logs.length > 0 && (
        <details className="group border-t border-line">
          <summary className="flex h-11 list-none items-center justify-between px-5 text-[13px] font-medium text-zinc-600 hover:text-ink">
            Activity log
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="max-h-48 overflow-y-auto bg-zinc-50 px-5 py-2 font-mono text-xs leading-5">
            {logs.slice(-60).map((l) => (
              <div key={l.seq} className={cn(l.type === "error" || l.level === "error" ? "text-red-700" : l.level === "warning" ? "text-amber-800" : "text-zinc-600")}>
                <span className="text-zinc-500">{new Date(l.ts * 1000).toLocaleTimeString()}</span>&nbsp; {l.message}
              </div>
            ))}
          </div>
        </details>
      )}
    </Card>
  );
}

function SummaryBox({ summary, telegram, source, unit }: { summary: SummaryEvent; telegram: boolean; source: string; unit: Unit }) {
  const reasons = Object.entries(summary.skipped).sort((a, b) => b[1] - a[1]);
  const reached = summary.stop_reason === "target reached";
  return (
    <div className="space-y-3 border-b border-line px-5 py-4">
      <Notice tone={reached ? "success" : "info"}>{reasonText(summary, telegram, source, unit)}</Notice>
      {summary.failed_accounts.length > 0 && (
        <Notice tone="warning">
          {telegram ? "Couldn't read: " : "These accounts need to log in again (Settings): "}
          {summary.failed_accounts.join(", ")}
        </Notice>
      )}
      {unit === "applications" && (
        <div className="flex flex-wrap gap-2">
          <Link href="/apply?tab=applications" className={buttonClass("secondary", "sm")}>See all applications</Link>
        </div>
      )}
      {unit === "links" && (
        <div className="flex flex-wrap gap-2">
          {summary.saved > 0 && (
            <a href={linksExcelUrl({ runIds: summary.run_ids ?? [summary.run_id] })} className={buttonClass("secondary", "sm")}>
              Download these job links (Excel)
            </a>
          )}
          <Link href="/links?tab=saved" className={buttonClass("ghost", "sm")}>See all saved links</Link>
        </div>
      )}
      {unit !== "applications" && unit !== "links" && (summary.run_ids?.length ?? 0) > 1 && (
        <div className="flex flex-wrap gap-2">
          {(summary.sites ?? []).filter((x) => x.run_id && x.collected > 0).map((x) => (
            <a key={x.run_id} href={`${API_URL}/api/contacts.xlsx?run_id=${x.run_id}`} className={buttonClass("secondary", "sm")}>
              {x.name} contacts (Excel)
            </a>
          ))}
          <Link href="/contacts" className={buttonClass("ghost", "sm")}>Open Contacts</Link>
        </div>
      )}
      {summary.saved > 0 && unit !== "applications" && unit !== "links" && (summary.run_ids?.length ?? 0) <= 1 && (
        <div className="flex flex-wrap gap-2">
          <a href={`${API_URL}/api/contacts.xlsx?run_id=${summary.run_id}`} className={buttonClass("secondary", "sm")}>
            Download these contacts (Excel)
          </a>
          <Link href="/contacts" className={buttonClass("ghost", "sm")}>Open Contacts</Link>
        </div>
      )}
      {reasons.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-zinc-600">
          <span>Skipped because:</span>
          {reasons.map(([r, n]) => <Badge key={r} dot={false}>{r} ({n})</Badge>)}
        </div>
      )}
    </div>
  );
}

function SavedPost({ p }: { p: PostEvent }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="feed-in px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {p.author_url ? (
          <a href={p.author_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[15px] font-medium text-ink hover:underline">
            {p.author || "Unknown poster"} <ExternalLink className="h-3.5 w-3.5 text-zinc-500" aria-label="(opens in a new tab)" />
          </a>
        ) : (
          <span className="text-[15px] font-medium text-ink">{p.author || "Unknown poster"}</span>
        )}
        {p.posted && <span className="text-[13px] text-zinc-600">{p.posted.split("•")[0].trim()} ago</span>}
        {p.site && <Badge dot={false}>{SITE[p.site] ?? p.site}</Badge>}
        {p.counted === false ? (
          <span title={p.note ?? undefined}><Badge>Already in your contacts</Badge></span>
        ) : (
          <Badge tone="green">New contact</Badge>
        )}
      </div>
      {p.kind === "job" ? (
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
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {p.contact_name && <Field label="Contact" value={p.contact_name} />}
        {(p.emails ?? []).map((e) => <Field key={e} label="Email" value={e} copy />)}
        {(p.phones ?? []).map((ph) => <Field key={ph} label="Phone" value={ph} copy />)}
      </dl>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="mt-2 inline-flex h-8 items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-ink">
        {open ? "Hide the post" : "Read the post"}
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && <p className="wrap-anywhere mt-1 whitespace-pre-line rounded-md bg-zinc-50 p-3 text-[13px] leading-6 text-zinc-800">{p.text}</p>}
    </article>
  );
}

function ApplicationEvent({ p }: { p: PostEvent }) {
  const [open, setOpen] = useState(false);
  const st = APPLY_STATUS[p.apply_status ?? "failed"];
  return (
    <article className="feed-in px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <Badge tone={st.tone}>{st.label}</Badge>
        {p.url ? (
          <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[15px] font-medium text-ink hover:underline">
            {p.job_title} <ExternalLink className="h-3.5 w-3.5 text-zinc-500" aria-label="(opens in a new tab)" />
          </a>
        ) : (
          <span className="text-[15px] font-medium text-ink">{p.job_title}</span>
        )}
        <span className="text-sm text-zinc-600">{[p.company, p.location].filter(Boolean).join(" · ")}</span>
      </div>
      {p.reason && <p className="mt-1 text-sm text-zinc-700">{p.reason}</p>}
      {(p.questions?.length ?? 0) > 0 && (
        <>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
            className="mt-2 inline-flex h-8 items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-ink">
            {open ? "Hide the answers" : `Answers given (${p.questions!.length})`}
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
          {open && <QAList questions={p.questions!} />}
        </>
      )}
    </article>
  );
}

function LinkEvent({ p }: { p: PostEvent }) {
  const type = APPLY_TYPE[p.apply_type ?? "unknown"];
  return (
    <article className="feed-in px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {p.site && <Badge dot={false}>{SITE[p.site] ?? p.site}</Badge>}
        <Badge tone={type.tone}>{type.label}</Badge>
        <span className="text-[15px] font-medium text-ink">{p.job_title}</span>
        <span className="text-sm text-zinc-600">{[p.company, p.location, p.experience, p.salary, p.work_mode].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {p.apply_url && (
          <a href={p.apply_url} target="_blank" rel="noreferrer" className={buttonClass("primary", "sm")}>
            Apply on company site <ExternalLink className="h-3.5 w-3.5" aria-label="(opens in a new tab)" />
          </a>
        )}
        {p.url && (
          <a href={p.url} target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}>
            Open on {SITE[p.site ?? ""] ?? "the site"} <ExternalLink className="h-3.5 w-3.5" aria-label="(opens in a new tab)" />
          </a>
        )}
      </div>
    </article>
  );
}

function SkippedPost({ p }: { p: PostEvent }) {
  return (
    <div className="feed-in flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13px]">
      <span className="min-w-0 flex-1 basis-48">
        <span className="font-medium text-zinc-800">{p.author || "Unknown poster"}</span>
        <span className="block truncate text-zinc-600">{p.text.replace(/\s+/g, " ").slice(0, 120)}</span>
      </span>
      <Badge dot={false}>{p.reason}</Badge>
    </div>
  );
}

function Field({ label, value, copy }: { label: string; value: string; copy?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="text-[13px] text-zinc-600">{label}</dt>
      <dd className="wrap-anywhere font-medium text-ink">{value}</dd>
      {copy && (
        <button
          type="button"
          onClick={() =>
            navigator.clipboard?.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
          className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-ink"
          aria-label={copied ? `${label} copied` : `Copy ${label.toLowerCase()}`}
          title={copied ? "Copied" : "Copy"}
        >
          {copied ? <Check className="h-4 w-4 text-brand-700" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        </button>
      )}
    </div>
  );
}
