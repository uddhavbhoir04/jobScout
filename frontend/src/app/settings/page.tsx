"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { ProfileCard } from "@/components/email/ProfileCard";
import { SenderCard } from "@/components/email/SenderCard";
import { LinkedInAccounts } from "@/components/settings/LinkedInAccounts";
import { TelegramChannels } from "@/components/settings/TelegramChannels";
import { Button, Card, CardHeader, ErrorNote, PageHeader, Skeleton } from "@/components/ui";
import { api, type EmailSettings } from "@/lib/api";

const SECTIONS = [
  { id: "account", label: "Your account" },
  { id: "linkedin", label: "Site accounts" },
  { id: "telegram", label: "Telegram channels" },
  { id: "gmail", label: "Gmail sender" },
  { id: "resume", label: "Resume and notes" },
];

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const paid = !!user?.is_paid;
  const [email, setEmail] = useState<EmailSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (paid) api<EmailSettings>("/api/email/settings").then(setEmail).catch((e) => setError(e.message));
  }, [paid]);

  // sections load after the first paint, so jump to #gmail etc. once they exist
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id && (!paid || email)) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [paid, email]);

  return (
    <div>
      <PageHeader title="Settings" description="Everything jobscout needs to search and send on your behalf. Set it up once." />

      <div className="grid items-start gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden lg:sticky lg:top-8 lg:block">
          <ul className="space-y-1 text-sm">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-md px-3 py-2 text-zinc-700 hover:bg-zinc-100 hover:text-ink">{s.label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-6">
          <Card id="account" className="scroll-mt-6">
            <CardHeader title="Your account" />
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5">
              <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
                <div><dt className="text-[13px] text-zinc-600">Name</dt><dd className="font-medium text-ink">{user?.name || "Not set"}</dd></div>
                <div><dt className="text-[13px] text-zinc-600">Email</dt><dd className="wrap-anywhere font-medium text-ink">{user?.email}</dd></div>
                <div>
                  <dt className="text-[13px] text-zinc-600">Plan</dt>
                  <dd className="font-medium text-ink">{paid ? "Paid" : "Free"}</dd>
                </div>
              </dl>
              <Button variant="secondary" onClick={logout}>Log out</Button>
            </div>
            {!paid && (
              <p className="border-t border-line px-5 py-4 text-sm leading-6 text-zinc-700">
                The free plan covers searching and downloading contacts. Writing emails with AI and sending them from your
                Gmail is on the paid plan.
              </p>
            )}
          </Card>

          <LinkedInAccounts />
          <TelegramChannels />

          {paid ? (
            <>
              <ErrorNote message={error} />
              {email ? (
                <>
                  <SenderCard settings={email} onChange={setEmail} />
                  <ProfileCard settings={email} onChange={setEmail} />
                </>
              ) : (
                !error && <Skeleton className="h-64" />
              )}
            </>
          ) : (
            <Card id="gmail" className="scroll-mt-6">
              <CardHeader title="Gmail sender, resume and notes" subtitle="Available on the paid plan, for writing and sending emails." />
              <span id="resume" className="sr-only">Resume and notes are on the paid plan.</span>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
