"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { OutreachPanel } from "@/components/email/OutreachPanel";
import { BulkMailerPanel } from "@/components/mailer/BulkMailerPanel";
import { buttonClass, Card, EmptyState, ErrorNote, Notice, PageHeader, Segmented, Skeleton } from "@/components/ui";
import { api, type EmailSettings, type EmailStats } from "@/lib/api";

export default function EmailsPage() {
  const { user } = useAuth();
  // RBAC: email outreach uses paid APIs (LLM + Gmail). The backend also refuses free users (403).
  return user?.is_paid ? <EmailsContent /> : <PaidOnly />;
}

function PaidOnly() {
  return (
    <div>
      <PageHeader title="Emails" />
      <Card>
        <EmptyState
          icon={Lock}
          title="Emails are on the paid plan"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/contacts" className={buttonClass("secondary")}>See your contacts</Link>
              <Link href="/search" className={buttonClass("primary")}>Find leads</Link>
            </div>
          }
        >
          Writing a personal email for every recruiter uses paid AI and email services. Searching and downloading contacts
          stay free, so you can still email them yourself.
        </EmptyState>
      </Card>
    </div>
  );
}

type Tab = "outreach" | "bulk";

function EmailsContent() {
  const [tab, setTab] = useState<Tab>("outreach");

  // ?tab=bulk deep link (read from the URL directly so no Suspense boundary is needed)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "bulk") setTimeout(() => setTab("bulk"), 0);
  }, []);

  const pick = (t: Tab) => {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "bulk") url.searchParams.set("tab", "bulk");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Emails"
        description={tab === "outreach"
          ? "jobscout writes a short, honest email to each recruiter from your resume. Read each one, change anything you like, then send it from your Gmail."
          : "Send one template to a whole list of recruiters (uploaded, pasted or scraped) as a paced campaign from your Gmail."}
        actions={
          <Segmented label="Email mode" value={tab} onChange={pick} options={[
            { value: "outreach", label: "AI outreach" },
            { value: "bulk", label: "Bulk mailer" },
          ]} />
        }
      />
      {tab === "outreach" ? <OutreachContent /> : <BulkMailerPanel />}
    </div>
  );
}

function OutreachContent() {
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [stats, setStats] = useState<EmailStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshStats = useCallback(() => {
    api<EmailStats>("/api/email/stats").then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    api<EmailSettings>("/api/email/settings").then(setSettings).catch((e) => setError(e.message));
    refreshStats();
  }, [refreshStats]);

  const noProfile = settings && !settings.resume_filename && !settings.profile_text.trim();

  return (
    <div className="space-y-5">
      <ErrorNote message={error} />

      {settings && !settings.connected && (
        <Notice tone="warning" action={<Link href="/settings#gmail" className={buttonClass("secondary", "sm")}>Connect Gmail</Link>}>
          Connect your Gmail to send. You can already write and edit drafts.
        </Notice>
      )}
      {noProfile && (
        <Notice tone="warning" action={<Link href="/settings#resume" className={buttonClass("secondary", "sm")}>Add resume</Link>}>
          Add your resume first, so each email is about your real experience instead of a generic template.
        </Notice>
      )}

      {settings ? <OutreachPanel connected={settings.connected} stats={stats} refreshStats={refreshStats} /> : !error && <Skeleton className="h-96" />}
    </div>
  );
}
