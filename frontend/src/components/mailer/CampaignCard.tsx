"use client";

import { useEffect, useState } from "react";
import type { JobEvent, MailerCampaign } from "@/lib/api";
import { Badge, Button, Card, cn, Spinner } from "../ui";

type MailEvent = JobEvent & { type: "mail"; to: string | null; name: string | null; company: string | null; outcome: string; error: string | null };

function useCountdown(until: number | null) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!until) return;
    const tick = () => setLeft(Math.max(0, Math.round(until - Date.now() / 1000)));
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [until]);
  return until ? left : 0;
}

/** Progress of the current / last campaign, with pause, resume and stop. */
export function CampaignCard({
  campaign,
  events,
  running,
  busy,
  onAction,
}: {
  campaign: MailerCampaign | null;
  events: JobEvent[];
  running: boolean;
  busy: boolean;
  onAction: (action: "pause" | "resume" | "stop") => void;
}) {
  const lastWait = [...events].reverse().find((e) => e.type === "wait") as (JobEvent & { until: number }) | undefined;
  const lastMail = [...events].reverse().find((e) => e.type === "mail");
  const waiting = running && lastWait && (!lastMail || lastWait.seq > lastMail.seq) ? lastWait.until : null;
  const left = useCountdown(waiting);
  if (!campaign) return null;

  const mails = events.filter((e) => e.type === "mail") as MailEvent[];
  const errors = events.filter((e) => e.type === "error" || (e.type === "log" && e.level === "warning")) as (JobEvent & { message: string })[];
  const pct = campaign.total ? Math.round((campaign.processed / campaign.total) * 100) : 0;
  const active = campaign.status === "running" || campaign.status === "paused";
  const label = { running: "Sending", paused: "Paused", stopped: "Stopped", completed: "Finished" }[campaign.status];

  return (
    <Card className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        {running ? <Spinner label="Sending" className="text-brand-700" /> : <span className={cn("h-2.5 w-2.5 rounded-full", campaign.status === "paused" ? "bg-amber-500" : "bg-brand-600")} aria-hidden />}
        <p className="flex-1 text-sm font-medium text-ink">
          {campaign.dry_run && <Badge tone="blue">Dry run</Badge>}{" "}
          {label}: {campaign.processed} of {campaign.total} · {campaign.sent} sent{campaign.failed ? ` · ${campaign.failed} failed` : ""}{campaign.skipped ? ` · ${campaign.skipped} skipped` : ""}
          {waiting && left > 0 && <span className="font-normal text-zinc-600"> · next in {left}s</span>}
        </p>
        {active && (
          <div className="flex gap-2">
            {campaign.status === "running" && <Button size="sm" onClick={() => onAction("pause")} disabled={busy}>Pause</Button>}
            {campaign.status === "paused" && <Button size="sm" variant="primary" onClick={() => onAction("resume")} disabled={busy}>Resume</Button>}
            <Button size="sm" variant="danger" onClick={() => onAction("stop")} disabled={busy}>Stop</Button>
          </div>
        )}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
      {campaign.note && <p className="mt-2 text-[13px] text-amber-800">{campaign.note}</p>}
      {errors.length > 0 && !campaign.note && <p className="mt-2 text-[13px] text-red-700">{errors[errors.length - 1].message}</p>}
      {mails.length > 0 && (
        <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-[13px]">
          {[...mails].reverse().map((e) => (
            <li key={e.seq} className="flex flex-wrap items-center gap-2">
              <Badge tone={e.outcome === "sent" ? "green" : e.outcome === "skipped" ? "neutral" : e.outcome === "failed" ? "red" : "amber"}>{e.outcome}</Badge>
              <span className="text-ink">{e.name || e.to}</span>
              {e.company && <span className="text-zinc-600">{e.company}</span>}
              {e.error && e.outcome !== "sent" && <span className="text-red-700">{e.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
