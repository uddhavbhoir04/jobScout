"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type MailerPreview, type MailerSettings, type MailerSnapshot, type MailerStats } from "@/lib/api";
import { useJobStream } from "@/lib/useJobStream";
import { Button, buttonClass, Card, ErrorNote, Notice, Segmented, Skeleton, StatRow } from "../ui";
import { CampaignCard } from "./CampaignCard";
import { HistoryTable } from "./HistoryTable";
import { ImportCard } from "./ImportCard";
import { RecipientsTable } from "./RecipientsTable";
import { SettingsCard } from "./SettingsCard";
import { SuppressionList } from "./SuppressionList";
import { EmailPreview, TemplateEditor } from "./TemplateEditor";

type View = "recipients" | "template" | "history" | "unsubscribes";

/** Bulk mailer (formerly the separate job-mailer app): one template to a whole list, sent as a paced campaign. */
export function BulkMailerPanel() {
  const [settings, setSettings] = useState<MailerSettings | null>(null);
  const [stats, setStats] = useState<MailerStats | null>(null);
  const [snap, setSnap] = useState<MailerSnapshot | null>(null);
  const [view, setView] = useState<View>("recipients");
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MailerPreview | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const jobId = snap?.campaign?.job_id ?? null;
  const { events, status } = useJobStream(jobId);
  const running = status === "running";

  const refresh = useCallback(() => {
    api<MailerStats>("/api/mailer/stats").then(setStats).catch(() => {});
    api<MailerSnapshot>("/api/mailer/campaigns/current").then(setSnap).catch(() => {});
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    api<MailerSettings>("/api/mailer/settings").then(setSettings).catch((e) => setError(e.message));
    api<MailerStats>("/api/mailer/stats").then(setStats).catch(() => {});
    api<MailerSnapshot>("/api/mailer/campaigns/current").then(setSnap).catch(() => {});
  }, []);

  // live progress from the job; reload lists as each email goes out and when the job ends
  const progress = useMemo(() => {
    for (let i = events.length - 1; i >= 0; i--) if (events[i].type === "progress") return events[i].campaign as MailerSnapshot["campaign"];
    return null;
  }, [events]);
  const mailCount = events.filter((e) => e.type === "mail").length;
  useEffect(() => {
    if (mailCount || (status && status !== "running")) {
      const t = setTimeout(refresh, 300);
      return () => clearTimeout(t);
    }
  }, [mailCount, status, refresh]);

  const campaign = progress && snap?.campaign && progress.id === snap.campaign.id && running ? { ...snap.campaign, ...progress } : snap?.campaign ?? null;
  const campaignActive = !!campaign && (campaign.status === "running" || campaign.status === "paused");

  const startCampaign = async (ids: number[]) => {
    setError(null);
    try {
      const s = await api<MailerSnapshot>("/api/mailer/campaigns", { method: "POST", body: JSON.stringify({ confirm: true, recipient_ids: ids }) });
      setSnap(s);
      if (s.ineligible) setError(`${s.ineligible} selected record(s) were skipped (already sent, invalid or unsubscribed).`);
      refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const campaignAction = async (action: "pause" | "resume" | "stop") => {
    if (!campaign) return;
    if (action === "stop" && !confirm("Stop this campaign? Emails not sent yet go back to the list.")) return;
    setBusy(true);
    setError(null);
    try {
      setSnap(await api<MailerSnapshot>(`/api/mailer/campaigns/${campaign.id}/${action}`, { method: "POST" }));
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openPreview = (id: number) => {
    setPreview(null);
    setPreviewOpen(true);
    api<MailerPreview>("/api/mailer/template/preview", { method: "POST", body: JSON.stringify({ recipient_id: id }) })
      .then(setPreview).catch((e) => { setError(e.message); setPreviewOpen(false); });
  };

  if (!settings) return error ? <ErrorNote message={error} /> : <Skeleton className="h-96" />;

  return (
    <div className="space-y-5">
      {!settings.dry_run && !settings.connected && (
        <Notice tone="warning" action={<Link href="/settings#gmail" className={buttonClass("secondary", "sm")}>Connect Gmail</Link>}>
          Real sending is on but Gmail isn&apos;t connected.
        </Notice>
      )}
      {!settings.resume_filename && (
        <Notice tone="warning" action={<Link href="/settings#resume" className={buttonClass("secondary", "sm")}>Add resume</Link>}>
          Add your resume: it&apos;s attached to every bulk email, and real sending needs it.
        </Notice>
      )}

      {stats && (
        <StatRow items={[
          { label: "Recruiters", value: stats.total },
          { label: "Not sent yet", value: stats.pending },
          { label: "Sent", value: stats.sent },
          { label: "Failed", value: stats.failed },
          { label: "Invalid emails", value: stats.invalid_emails },
          { label: "Sent today", value: `${stats.sent_today}/${stats.daily_cap}`, hint: "AI outreach + bulk mailer, same Gmail" },
        ]} />
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <ImportCard onImported={refresh} ocrAvailable={settings.ocr_available} />
        <SettingsCard settings={settings} onSaved={setSettings} />
      </div>

      <CampaignCard campaign={campaign} events={events} running={running} busy={busy} onAction={campaignAction} />
      <ErrorNote message={error} />

      <Segmented label="Bulk mailer view" value={view} onChange={setView} options={[
        { value: "recipients", label: "Recruiters" },
        { value: "template", label: "Email template" },
        { value: "history", label: "History" },
        { value: "unsubscribes", label: "Unsubscribes" },
      ]} />

      {view === "recipients" && (
        <RecipientsTable version={version} campaignActive={campaignActive} dryRun={settings.dry_run} onChanged={refresh}
          onStartCampaign={startCampaign} onPreview={openPreview} />
      )}
      {view === "template" && <TemplateEditor />}
      {view === "history" && <HistoryTable version={version} />}
      {view === "unsubscribes" && <SuppressionList version={version} onChanged={refresh} />}

      {previewOpen && (
        <div role="dialog" aria-modal="true" aria-label="Email preview" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 sm:p-10"
          onClick={(e) => e.target === e.currentTarget && setPreviewOpen(false)} onKeyDown={(e) => e.key === "Escape" && setPreviewOpen(false)}>
          <Card className="w-full max-w-2xl">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <h2 className="text-[15px] font-semibold text-ink">Email preview</h2>
              <Button size="sm" variant="ghost" aria-label="Close preview" onClick={() => setPreviewOpen(false)} autoFocus><X className="h-4 w-4" aria-hidden /></Button>
            </div>
            <div className="px-5 py-4"><EmailPreview preview={preview} /></div>
          </Card>
        </div>
      )}
    </div>
  );
}
