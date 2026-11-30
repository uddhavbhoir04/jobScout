"use client";

import { useEffect, useState } from "react";
import { api, type Account, type JobSummary } from "@/lib/api";
import { useJobStream } from "@/lib/useJobStream";
import { useAuth } from "../auth/AuthProvider";
import { Card, cn, ErrorNote, PageHeader, Skeleton } from "../ui";
import { FilterPanel, type Filters } from "./FilterPanel";
import { jobFilterParams } from "./JobFilters";
import { LiveFeed } from "./LiveFeed";
import { AllSitesPanel, type AllSitesFilters } from "./AllSitesPanel";
import { BoardPanel, type Board, type BoardFilters } from "./BoardPanel";
import { TelegramPanel, type TelegramFilters } from "./TelegramPanel";

type Source = "all" | "linkedin" | "telegram" | Board;
const BOARDS: Board[] = ["naukri", "indeed", "foundit", "instahyre", "cutshort", "wellfound"];
const SOURCE_IDS: Source[] = ["all", "telegram", "linkedin", ...BOARDS];
const isBoard = (s: Source | null): s is Board => BOARDS.includes(s as Board);
const asSource = (v: unknown): Source | null => (SOURCE_IDS.includes(v as Source) ? (v as Source) : null);
const sourceKey = (userId: number) => `jobscout.source.user-${userId}`;

function loadSource(userId: number): Source | null {
  if (typeof window === "undefined") return null;
  try {
    return asSource(localStorage.getItem(sourceKey(userId)));
  } catch {
    return null;
  }
}

const SOURCES: { value: Source; title: string; body: string; wide?: boolean }[] = [
  { value: "all", title: "All sites", body: "LinkedIn first, then Naukri, Indeed and more job sites, until your target is reached.", wide: true },
  { value: "telegram", title: "Telegram", body: "Public job channels. No account needed." },
  { value: "linkedin", title: "LinkedIn", body: "Hiring posts by hashtag. Needs a connected account." },
  { value: "naukri", title: "Naukri", body: "Listings with a recruiter email. Account optional." },
  { value: "indeed", title: "Indeed", body: "Listings with a recruiter email. Account optional." },
  { value: "cutshort", title: "Cutshort", body: "Tech jobs, with the recruiter's name. No account needed." },
  { value: "wellfound", title: "Wellfound", body: "Startup jobs. No account needed." },
  { value: "foundit", title: "foundit", body: "Monster India. Hides recruiter emails from guests." },
  { value: "instahyre", title: "Instahyre", body: "Tech jobs; public pages list mostly older ones." },
];

const dateParams = (f: { datePreset: string; dateFrom: string; dateTo: string }) => ({
  date_filter: f.datePreset === "custom" ? "today" : f.datePreset,
  date_from: f.datePreset === "custom" ? f.dateFrom || null : null,
  date_to: f.datePreset === "custom" ? f.dateTo || null : null,
});

export function ScrapeView() {
  const { user } = useAuth();
  const userId = user?.id ?? 0;
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const [source, setSourceState] = useState<Source | null>(() => loadSource(userId));
  const { events, status } = useJobStream(jobId);
  const running = status === "running";
  const stopping = stopRequested && running;

  const setSource = (s: Source) => {
    setSourceState(s);
    try {
      localStorage.setItem(sourceKey(userId), s);
    } catch {}
  };

  useEffect(() => {
    api<Account[]>("/api/accounts")
      .then((list) => {
        setAccounts(list);
        // first visit: default to whatever works right away
        setSourceState((s) => s ?? (list.some((a) => a.active && a.platform === "linkedin") ? "linkedin" : "telegram"));
      })
      .catch((e) => {
        setAccounts([]);
        setSourceState((s) => s ?? "telegram");
        setError(e.message);
      });
    api<JobSummary | null>("/api/jobs/current?kind=scrape")
      .then((j) => {
        if (!j) return;
        setJobId(j.id);
        if (j.status === "running") setSourceState(asSource(j.params.source) ?? "linkedin");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status && status !== "running") api<Account[]>("/api/accounts").then(setAccounts).catch(() => {});
  }, [status]);

  const launch = async (body: object) => {
    setError(null);
    setStopRequested(false);
    setStarting(true);
    try {
      const job = await api<JobSummary>("/api/scrape", { method: "POST", body: JSON.stringify(body) });
      setJobId(job.id);
      // on phones the results sit under the form: bring them into view
      if (window.matchMedia("(max-width: 1023px)").matches) {
        document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const startLinkedIn = (f: Filters) =>
    launch({
      tags: f.tags,
      ...dateParams(f),
      limit: f.limit,
      account_ids: f.accountIds === "all" ? null : f.accountIds,
      headless: f.headless,
      ...jobFilterParams(f),
    });

  const startTelegram = (f: TelegramFilters) =>
    launch({ source: "telegram", keywords: f.keywords, ...dateParams(f), limit: f.limit, ...jobFilterParams(f) });

  const startAll = (f: AllSitesFilters) =>
    launch({ source: "all", keywords: f.keywords, sites: f.sites, ...dateParams(f), limit: f.limit, headless: f.headless, ...jobFilterParams(f) });

  const startBoard = (board: Board, f: BoardFilters) =>
    launch({ source: board, keywords: f.keywords, ...dateParams(f), limit: f.limit, headless: f.headless, ...jobFilterParams(f) });

  const stop = async () => {
    if (!jobId) return;
    setStopRequested(true);
    try {
      await api(`/api/jobs/${jobId}/stop`, { method: "POST" });
    } catch (e) {
      setError((e as Error).message);
      setStopRequested(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Find leads"
        description="Search job posts and keep only the ones that include a recruiter's email or phone number. They are added to your contacts as they're found."
      />

      {error && <div className="mb-4"><ErrorNote message={error} /></div>}

      <div className="grid items-start gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
        <Card className="p-5">
          <fieldset className="mb-7">
            <legend className="mb-3 text-[15px] font-semibold text-ink">Where to search</legend>
            <div className="grid grid-cols-2 gap-2">
              {SOURCES.map((s) => {
                const on = source === s.value;
                return (
                  <label
                    key={s.value}
                    className={cn(
                      "cursor-pointer rounded-md border p-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600",
                      on ? "border-brand-700 bg-brand-50" : "border-zinc-300 hover:bg-zinc-50",
                      running && "cursor-not-allowed opacity-60",
                      s.wide && "col-span-2",
                    )}
                  >
                    <input type="radio" name="source" value={s.value} checked={on} disabled={running}
                      onChange={() => setSource(s.value)} className="sr-only" />
                    <span className={cn("block text-sm font-semibold", on ? "text-brand-900" : "text-ink")}>{s.title}</span>
                    <span className="mt-0.5 block text-[13px] leading-5 text-zinc-600">{s.body}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {source === null || ((source === "linkedin" || source === "all") && accounts === null) ? (
            <Skeleton className="h-[480px]" />
          ) : source === "all" ? (
            <AllSitesPanel key={userId} userId={userId} accounts={accounts ?? []} running={running} starting={starting}
              stopping={stopping} onStart={startAll} onStop={stop} />
          ) : isBoard(source) ? (
            <BoardPanel key={`${source}-${userId}`} board={source} userId={userId} accounts={(accounts ?? []).filter((a) => a.platform === source)}
              running={running} starting={starting} stopping={stopping} onStart={(f) => startBoard(source, f)} onStop={stop} />
          ) : source === "telegram" ? (
            <TelegramPanel key={userId} userId={userId} running={running} starting={starting} stopping={stopping} onStart={startTelegram} onStop={stop} />
          ) : (
            <FilterPanel key={userId} userId={userId} accounts={(accounts ?? []).filter((a) => a.platform === "linkedin")} running={running} starting={starting} stopping={stopping} onStart={startLinkedIn} onStop={stop} />
          )}
        </Card>

        <div id="results" className="scroll-mt-20">
          <LiveFeed events={events} status={status} onStop={stop} stopping={stopping} />
        </div>
      </div>
    </div>
  );
}
