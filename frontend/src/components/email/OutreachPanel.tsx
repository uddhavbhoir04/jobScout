"use client";

import { ChevronDown, ExternalLink, Inbox, MailCheck, PenLine, Send, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  api,
  timeAgo,
  type EmailJobEvent,
  type EmailStats,
  type EmailStatus,
  type JobSummary,
  type LogEvent,
  type Outreach,
  type Page,
} from "@/lib/api";
import { useJobStream } from "@/lib/useJobStream";
import {
  Badge,
  Button,
  Card,
  cn,
  EMAIL_STATUS_LABEL,
  emailStatusTone,
  EmptyState,
  ErrorNote,
  Input,
  Label,
  Segmented,
  Skeleton,
  Spinner,
  Textarea,
} from "../ui";

const TABS: { key: string; label: string; statuses: EmailStatus[] }[] = [
  { key: "drafted", label: "Ready to send", statuses: ["drafted"] },
  { key: "pending", label: "Needs a draft", statuses: ["pending"] },
  { key: "sent", label: "Sent", statuses: ["sent", "replied"] },
  { key: "failed", label: "Failed", statuses: ["failed", "bounced"] },
  { key: "skipped", label: "Not sending", statuses: ["skipped"] },
  { key: "all", label: "All", statuses: [] },
];

type StartJob = (kind: "draft" | "send", body: object) => void;

/** true on screens wide enough to show the list and the open email side by side */
function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(min-width: 1024px)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => true,
  );
}

export function OutreachPanel({ connected, stats, refreshStats }: { connected: boolean; stats: EmailStats | null; refreshStats: () => void }) {
  const [tab, setTab] = useState("drafted");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Page<Outreach> | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobKind, setJobKind] = useState<"draft" | "send" | null>(null);
  const [sendCount, setSendCount] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const { events, status } = useJobStream(jobId);
  const running = status === "running";
  const wide = useWide();

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(() => {
    const statuses = TABS.find((t) => t.key === tab)?.statuses ?? [];
    const params = new URLSearchParams();
    if (statuses.length) params.set("status", statuses.join(","));
    if (query) params.set("q", query);
    api<Page<Outreach>>(`/api/emails?${params}`).then(setData).catch((e) => setError(e.message));
  }, [tab, query]);

  useEffect(load, [load]);

  // resume a running draft/send job after a page reload
  useEffect(() => {
    api<JobSummary | null>("/api/jobs/current?kind=draft,send")
      .then((j) => {
        if (j) {
          setJobId(j.id);
          setJobKind(j.kind as "draft" | "send");
        }
      })
      .catch(() => {});
  }, []);

  // refresh the list + counters as emails get drafted/sent, and when the job ends
  const emailEvents = useMemo(() => events.filter((e) => e.type === "email") as EmailJobEvent[], [events]);
  useEffect(() => {
    if (emailEvents.length || (status && status !== "running")) {
      load();
      refreshStats();
    }
  }, [emailEvents.length, status, load, refreshStats]);

  const startJob: StartJob = async (kind, body) => {
    setError(null);
    try {
      const j = await api<JobSummary>(kind === "draft" ? "/api/emails/draft" : "/api/emails/send", { method: "POST", body: JSON.stringify(body) });
      setJobKind(kind);
      setJobId(j.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const stop = () => jobId && api(`/api/jobs/${jobId}/stop`, { method: "POST" }).catch(() => {});

  const pending = stats?.pending ?? 0;
  const drafted = stats?.drafted ?? 0;
  const leftToday = stats ? Math.max(0, stats.daily_cap - stats.sent_today) : 0;
  const maxSend = Math.min(drafted, leftToday);
  const count = Math.min(sendCount, Math.max(1, maxSend));
  const writeIsMain = pending > 0 && drafted === 0;
  const selected = data?.items.find((o) => o.id === open) ?? null;

  const sendBlocker = !connected ? "Connect Gmail in Settings first." : drafted === 0 ? "Nothing is ready yet." : leftToday === 0 ? "Daily limit reached. More tomorrow." : null;

  return (
    <div className="space-y-5">
      {/* the three steps */}
      <Card className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <StepBox n={1} icon={Sparkles} title="Write drafts" text={pending ? `${pending} contact${pending === 1 ? "" : "s"} with an email still need${pending === 1 ? "s" : ""} a draft.` : "Every contact with an email has a draft."}>
          <Button variant={writeIsMain ? "primary" : "secondary"} onClick={() => startJob("draft", {})} disabled={running || pending === 0} className="w-full">
            {running && jobKind === "draft" ? <Spinner label="Writing" /> : <PenLine className="h-4 w-4" aria-hidden />}
            {pending ? `Write ${pending} draft${pending === 1 ? "" : "s"}` : "Nothing to write"}
          </Button>
        </StepBox>
        <StepBox n={2} icon={MailCheck} title="Review" text={drafted ? `${drafted} email${drafted === 1 ? " is" : "s are"} ready. Open each one below to read or change it.` : "Drafts appear below for you to read before anything is sent."}>
          {drafted > 0 && tab !== "drafted" && <Button variant="ghost" className="w-full" onClick={() => setTab("drafted")}>Show ready emails</Button>}
        </StepBox>
        <StepBox n={3} icon={Send} title="Send" text={stats ? `${leftToday} of ${stats.daily_cap} left today. They go out 30 to 90 seconds apart.` : ""}>
          <div className="flex gap-2">
            <Input type="number" inputMode="numeric" min={1} max={Math.max(1, maxSend)} value={count} aria-label="How many emails to send"
              onChange={(e) => setSendCount(Math.max(1, Number(e.target.value) || 1))} disabled={running || maxSend === 0} className="w-20 text-center tabular-nums" />
            <Button variant={writeIsMain ? "secondary" : "primary"} className="flex-1" onClick={() => startJob("send", { limit: Math.min(count, maxSend) })}
              disabled={running || !!sendBlocker} aria-describedby={sendBlocker ? "send-blocker" : undefined}>
              {running && jobKind === "send" ? <Spinner label="Sending" /> : <Send className="h-4 w-4" aria-hidden />}
              Send {maxSend ? count : ""}
            </Button>
          </div>
          {sendBlocker && <p id="send-blocker" className="mt-2 text-[13px] text-zinc-600">{sendBlocker}</p>}
        </StepBox>
      </Card>

      <JobActivity events={events} status={status} kind={jobKind} onStop={stop} />
      <ErrorNote message={error} />

      {/* list + open email */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Which emails to show"
          value={tab}
          onChange={(v) => {
            setTab(v);
            setOpen(null);
          }}
          options={TABS.map((t) => {
            const n = stats ? t.statuses.reduce((sum, s) => sum + (stats[s] ?? 0), 0) : 0;
            return { value: t.key, label: <>{t.label}{t.statuses.length > 0 && <span className="ml-1.5 tabular-nums text-zinc-500">{n}</span>}</> };
          })}
        />
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or role" aria-label="Search emails" className="sm:w-72" />
      </div>

      <div className={cn("grid items-start gap-5", wide && selected && "grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]")}>
        <Card className="overflow-hidden">
          {data === null ? (
            <div className="space-y-3 p-5"><Skeleton className="h-5" /><Skeleton className="h-5" /></div>
          ) : data.items.length === 0 ? (
            <EmptyState icon={Inbox} title={query ? "No emails match your search" : "Nothing here"}>
              {query ? "Try a different name or role." : tab === "drafted" && pending > 0 ? "Press Write drafts above, then come back here to read them." : tab === "drafted" ? "Find leads with an email address and they show up here to be drafted." : "No emails in this list yet."}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {data.items.map((o) => (
                <li key={o.id}>
                  <OutreachRow o={o} open={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} showChevron={!wide} />
                  {!wide && open === o.id && (
                    <EmailEditor key={o.id + o.updated_at} o={o} busy={running} connected={connected} onChanged={() => { load(); refreshStats(); }} onStartJob={startJob} />
                  )}
                </li>
              ))}
            </ul>
          )}
          {data && data.total > data.items.length && (
            <p className="border-t border-line px-5 py-3 text-[13px] text-zinc-600">Showing {data.items.length} of {data.total}</p>
          )}
        </Card>

        {wide && selected && (
          <Card className="sticky top-6 overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
              <h2 className="wrap-anywhere text-[15px] font-semibold text-ink">{selected.contact.name || selected.contact.email}</h2>
              <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Close</Button>
            </div>
            <EmailEditor key={selected.id + selected.updated_at} o={selected} busy={running} connected={connected} onChanged={() => { load(); refreshStats(); }} onStartJob={startJob} />
          </Card>
        )}
      </div>
    </div>
  );
}

function StepBox({ n, icon: Icon, title, text, children }: { n: number; icon: typeof Send; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 p-5">
      <div>
        <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          <Icon className="h-[18px] w-[18px] text-brand-700" strokeWidth={1.75} aria-hidden />
          <span><span className="sr-only">Step {n}: </span>{title}</span>
        </p>
        <p className="mt-1 text-sm leading-6 text-zinc-600">{text}</p>
      </div>
      {children && <div className="mt-auto">{children}</div>}
    </div>
  );
}

function JobActivity({ events, status, kind, onStop }: { events: ReturnType<typeof useJobStream>["events"]; status: string | null; kind: string | null; onStop: () => void }) {
  if (!status) return null;
  const items = events.filter((e) => e.type === "email") as EmailJobEvent[];
  const logs = events.filter((e) => e.type === "log" || e.type === "error") as LogEvent[];
  const summary = events.find((e) => e.type === "summary") as Record<string, number> | undefined;
  const lastLog = logs[logs.length - 1];
  const running = status === "running";

  const headline = running
    ? kind === "draft"
      ? `Writing drafts: ${items.length} done so far`
      : `Sending: ${items.length} done so far. There's a short pause between emails.`
    : summary
      ? kind === "draft"
        ? `Wrote ${summary.drafted ?? 0} draft${summary.drafted === 1 ? "" : "s"}. Read them in Ready to send.`
        : `Sent ${summary.sent ?? 0}${summary.failed ? `, ${summary.failed} failed` : ""}${summary.retry_later ? `, ${summary.retry_later} will be retried later` : ""}.`
      : status === "error" ? "Stopped because of an error." : "Finished.";

  return (
    <Card className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        {running ? <Spinner label="Working" className="text-brand-700" /> : <span className={cn("h-2.5 w-2.5 rounded-full", status === "error" ? "bg-red-600" : "bg-brand-600")} aria-hidden />}
        <p className="flex-1 text-sm font-medium text-ink">{headline}</p>
        {running && <Button size="sm" variant="danger" onClick={onStop}>Stop</Button>}
      </div>
      {lastLog && (lastLog.type === "error" || lastLog.level !== "info") && (
        <p className={cn("mt-2 text-[13px]", lastLog.type === "error" ? "text-red-700" : "text-amber-800")}>{lastLog.message}</p>
      )}
      {items.length > 0 && (
        <details className="group mt-2">
          <summary className="inline-flex h-8 list-none items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-ink">
            Show each email <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="mt-1 max-h-40 space-y-1.5 overflow-y-auto text-[13px]">
            {[...items].reverse().map((e) => (
              <li key={e.seq} className="flex flex-wrap items-center gap-2">
                <Badge tone={e.outcome === "sent" || e.outcome === "drafted" ? "green" : e.outcome === "retry" ? "amber" : "red"}>
                  {e.outcome === "retry" ? "Will retry" : e.outcome[0].toUpperCase() + e.outcome.slice(1)}
                </Badge>
                <span className="text-ink">{e.name || e.to}</span>
                <span className="wrap-anywhere text-zinc-600">{e.to}</span>
                {e.error && e.outcome !== "sent" && <span className="text-red-700">{e.error}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

function OutreachRow({ o, open, onToggle, showChevron }: { o: Outreach; open: boolean; onToggle: () => void; showChevron: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={cn("flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-zinc-50", open && "bg-brand-50/60 hover:bg-brand-50/60")}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium text-ink">{o.contact.name || o.contact.email}</span>
          <Badge tone={emailStatusTone(o.status)}>{EMAIL_STATUS_LABEL[o.status] ?? o.status}</Badge>
        </div>
        <p className="mt-0.5 truncate text-[13px] text-zinc-600">{o.subject || o.post?.hiring_for || o.contact.email}</p>
        {o.last_error && o.status !== "sent" && <p className="mt-0.5 truncate text-[13px] text-red-700" title={o.last_error}>{o.last_error}</p>}
      </div>
      <span className="shrink-0 pt-0.5 text-[13px] text-zinc-500">{timeAgo(o.sent_at ?? o.updated_at)}</span>
      {showChevron && <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-zinc-500 transition-transform", open && "rotate-180")} aria-hidden />}
    </button>
  );
}

function EmailEditor({ o, busy, connected, onChanged, onStartJob }: { o: Outreach; busy: boolean; connected: boolean; onChanged: () => void; onStartJob: StartJob }) {
  const [subject, setSubject] = useState(o.subject ?? "");
  const [body, setBody] = useState(o.body ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPost, setShowPost] = useState(false);
  const readOnly = o.status === "sent" || o.status === "sending" || o.status === "replied";
  const dirty = subject !== (o.subject ?? "") || body !== (o.body ?? "");

  const patch = async (payload: object): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/emails/${o.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      onChanged();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 px-5 py-4">
      <dl className="grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-[auto_1fr]">
        <dt className="text-zinc-600">To</dt>
        <dd className="wrap-anywhere text-ink">{o.contact.email}</dd>
        {o.post?.hiring_for && (<><dt className="text-zinc-600">Role</dt><dd className="text-ink">{o.post.hiring_for}</dd></>)}
        {o.contact.phone && (<><dt className="text-zinc-600">Phone</dt><dd className="tabular-nums text-ink">{o.contact.phone}</dd></>)}
        {o.sent_at && (<><dt className="text-zinc-600">Sent</dt><dd className="text-ink">{new Date(o.sent_at).toLocaleString()}</dd></>)}
      </dl>
      {o.post && (
        <div>
          <div className="flex flex-wrap gap-x-4">
            <button type="button" onClick={() => setShowPost(!showPost)} aria-expanded={showPost}
              className="inline-flex h-8 items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-ink">
              {showPost ? "Hide their job post" : "Read their job post"}
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showPost && "rotate-180")} aria-hidden />
            </button>
            {o.post.author_url && (
              <a href={o.post.author_url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-ink">
                Their profile <ExternalLink className="h-3.5 w-3.5" aria-label="(opens in a new tab)" />
              </a>
            )}
          </div>
          {showPost && <p className="wrap-anywhere mt-1 max-h-56 overflow-y-auto whitespace-pre-line rounded-md bg-zinc-50 p-3 text-[13px] leading-6 text-zinc-800">{o.post.text}</p>}
        </div>
      )}

      {o.status === "pending" && !o.subject ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-zinc-300 px-4 py-3 text-sm text-zinc-700">
          This contact doesn&apos;t have a draft yet.
          <Button size="sm" variant="primary" onClick={() => onStartJob("draft", { ids: [o.id] })} disabled={busy}>
            <Sparkles className="h-4 w-4" aria-hidden /> Write this one
          </Button>
        </div>
      ) : (
        <>
          <div>
            <Label htmlFor={`subject-${o.id}`}>Subject</Label>
            <Input id={`subject-${o.id}`} value={subject} onChange={(e) => setSubject(e.target.value)} readOnly={readOnly} className="font-medium" />
          </div>
          <div>
            <Label htmlFor={`body-${o.id}`}>Message</Label>
            <Textarea id={`body-${o.id}`} value={body} onChange={(e) => setBody(e.target.value)} readOnly={readOnly}
              rows={Math.min(20, Math.max(10, body.split("\n").length + 2))} />
          </div>
        </>
      )}
      <ErrorNote message={error} />

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          {(o.status === "drafted" || o.status === "failed") && (
            <Button
              variant="primary"
              disabled={busy || !connected || saving}
              title={!connected ? "Connect Gmail in Settings first" : undefined}
              onClick={async () => {
                // save edits first so the email that goes out is the one on screen
                if (dirty && !(await patch({ subject, body }))) return;
                if (o.status === "failed" && !(await patch({ status: "drafted" }))) return;
                onStartJob("send", { ids: [o.id], limit: 1 });
              }}
            >
              <Send className="h-4 w-4" aria-hidden /> {dirty ? "Save and send" : "Send now"}
            </Button>
          )}
          {dirty && (
            <Button onClick={() => patch({ subject, body })} disabled={saving}>
              {saving && <Spinner label="Saving" />} Save changes
            </Button>
          )}
          {o.subject && !dirty && (
            <Button variant="ghost" onClick={() => onStartJob("draft", { ids: [o.id] })} disabled={busy}>
              <Sparkles className="h-4 w-4" aria-hidden /> Write it again
            </Button>
          )}
          <span className="ml-auto">
            {o.status !== "skipped" ? (
              <Button variant="ghost" onClick={() => patch({ status: "skipped" })} disabled={saving}>Don&apos;t send</Button>
            ) : (
              <Button variant="ghost" onClick={() => patch({ status: o.subject ? "drafted" : "pending" })} disabled={saving}>Put back</Button>
            )}
          </span>
        </div>
      )}
      {o.status === "sent" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-zinc-600">Did they answer?</span>
          <Button size="sm" onClick={() => patch({ status: "replied" })}>They replied</Button>
          <Button size="sm" variant="ghost" onClick={() => patch({ status: "bounced" })}>It bounced</Button>
        </div>
      )}
    </div>
  );
}
