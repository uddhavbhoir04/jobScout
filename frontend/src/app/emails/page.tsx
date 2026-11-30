"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { OutreachPanel } from "@/components/email/OutreachPanel";
import { buttonClass, Card, EmptyState, ErrorNote, Notice, PageHeader, Skeleton } from "@/components/ui";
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

function EmailsContent() {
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
      <PageHeader
        title="Emails"
        description="jobscout writes a short, honest email to each recruiter from your resume. Read each one, change anything you like, then send it from your Gmail."
      />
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
