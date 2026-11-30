"use client";

import { Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Account, type JobSummary } from "@/lib/api";
import { useJobStream } from "@/lib/useJobStream";
import { useAuth } from "@/components/auth/AuthProvider";
import { Card, EmptyState, ErrorNote, PageHeader, Segmented } from "@/components/ui";
import { LinksList } from "@/components/links/LinksList";
import { LinksPanel, type LinksFilters } from "@/components/links/LinksPanel";
import { jobFilterParams } from "@/components/scrape/JobFilters";
import { LiveFeed } from "@/components/scrape/LiveFeed";

type Tab = "run" | "saved";

export default function LinksPage() {
  const { user } = useAuth();
  // the live feed links here with ?tab=saved
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window === "undefined") return "run";
    return new URLSearchParams(window.location.search).get("tab") === "saved" ? "saved" : "run";
  });
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const { events, status } = useJobStream(jobId);
  const running = status === "running";

  useEffect(() => {
    api<Account[]>("/api/accounts").then(setAccounts).catch((e) => setError(e.message));
    api<JobSummary | null>("/api/jobs/current?kind=links")
      .then((j) => j && setJobId(j.id))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status && status !== "running") api<Account[]>("/api/accounts").then(setAccounts).catch(() => {});
  }, [status]);

  const start = async (f: LinksFilters) => {
    setError(null);
    setStopRequested(false);
    setStarting(true);
    try {
      const job = await api<JobSummary>("/api/links", {
        method: "POST",
        body: JSON.stringify({
          sources: f.sites,
          keywords: f.keywords,
          date_filter: f.datePreset === "custom" ? "today" : f.datePreset,
          date_from: f.datePreset === "custom" ? f.dateFrom || null : null,
          date_to: f.datePreset === "custom" ? f.dateTo || null : null,
          limit: f.limit,
          headless: f.headless,
          ...jobFilterParams(f),
        }),
      });
      setJobId(job.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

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

  const found = events.filter((e) => e.type === "post" && e.status === "saved").length;

  return (
    <div>
      <PageHeader
        title="Job links"
        description="Finds jobs matching your filters on LinkedIn, Naukri and Indeed and saves each with its link, plus the company's apply page when the job is applied to off-site. Nothing is applied to. Export them to Excel."
      />
      {error && <div className="mb-4"><ErrorNote message={error} /></div>}

      <div className="mb-5">
        <Segmented<Tab>
          label="Job links section"
          value={tab}
          onChange={setTab}
          options={[
            { value: "run", label: "Search" },
            { value: "saved", label: "Saved links" },
          ]}
        />
      </div>

      {tab === "run" && (
        <div className="grid items-start gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
          <Card className="space-y-5 p-5">
            <LinksPanel
              key={user?.id}
              userId={user?.id ?? 0}
              accounts={accounts}
              running={running}
              starting={starting}
              stopping={stopRequested && running}
              onStart={start}
              onStop={stop}
            />
          </Card>
          {status ? (
            <LiveFeed events={events} status={status} onStop={stop} stopping={stopRequested && running} />
          ) : (
            <Card>
              <EmptyState icon={Link2} title="Your job links will appear here">
                Pick the sites and set up a search on the left, then press Find job links. Every matching job shows up
                here as it&apos;s found, with where to apply, and you can download them as an Excel sheet at the end.
              </EmptyState>
            </Card>
          )}
        </div>
      )}

      {tab === "saved" && <LinksList refreshKey={found + (running ? 0 : 1)} onError={setError} />}
    </div>
  );
}
