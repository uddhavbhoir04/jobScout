"use client";

import { ArrowRight, Check, History } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, PLATFORM_LABEL, API_URL, timeAgo, type Account, type EmailSettings, type Run, type Stats } from "@/lib/api";
import { useAuth } from "../auth/AuthProvider";
import { Badge, buttonClass, Card, CardHeader, cn, EmptyState, PageHeader, Skeleton, StatRow } from "../ui";

type Step = { title: string; body: string; done: boolean; href: string; cta: string; optional?: boolean };

export function HomeView() {
  const { user } = useAuth();
  const paid = !!user?.is_paid;
  const [stats, setStats] = useState<Stats | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [email, setEmail] = useState<EmailSettings | null>(null);

  useEffect(() => {
    api<Stats>("/api/stats").then(setStats).catch(() => {});
    api<Run[]>("/api/runs?limit=5").then(setRuns).catch(() => setRuns([]));
    api<Account[]>("/api/accounts").then(setAccounts).catch(() => setAccounts([]));
    if (paid) api<EmailSettings>("/api/email/settings").then(setEmail).catch(() => {});
  }, [paid]);

  const loaded = stats && runs && accounts && (!paid || email);
  const steps: Step[] = loaded
    ? [
        {
          title: "Connect a LinkedIn account",
          body: "Only needed for LinkedIn searches. Telegram channels work without any account.",
          done: accounts.length > 0,
          href: "/settings#linkedin",
          cta: "Connect LinkedIn",
          optional: true,
        },
        {
          title: "Run your first search",
          body: "Pick LinkedIn or Telegram, say what roles you want, and jobscout collects recruiter contacts.",
          done: runs.length > 0,
          href: "/search",
          cta: "Find leads",
        },
        ...(paid
          ? [
              {
                title: "Connect your Gmail",
                body: "Emails go out from your own address, using a Gmail App Password.",
                done: !!email?.connected,
                href: "/settings#gmail",
                cta: "Connect Gmail",
              },
              {
                title: "Add your resume",
                body: "Each email is written from your resume and notes, and the resume is attached.",
                done: !!(email?.resume_filename || email?.profile_text.trim()),
                href: "/settings#resume",
                cta: "Add resume",
              },
              {
                title: "Send your first email",
                body: "Write drafts with AI, read each one, then send.",
                done: (stats.emails.sent ?? 0) + (stats.emails.replied ?? 0) > 0,
                href: "/emails",
                cta: "Go to Emails",
              },
            ]
          : []),
      ]
    : [];
  const required = steps.filter((s) => !s.optional);
  const next = required.find((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;
  const ready = stats?.emails.drafted ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Hi ${user?.name?.split(" ")[0] || "there"}`}
        description="Find recruiters who posted a job with their email or phone, then reach out to them."
        actions={
          <Link href="/search" className={buttonClass("primary")}>
            New search
          </Link>
        }
      />

      {!loaded ? (
        <Skeleton className="h-56" />
      ) : next ? (
        <Card>
          <CardHeader
            title="Get set up"
            subtitle={`${doneCount} of ${steps.length} done. Work through these in order.`}
          />
          <ol className="divide-y divide-line">
            {steps.map((s, i) => {
              const isNext = s === next;
              return (
                <li key={s.title} className={cn("flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4", isNext && "bg-brand-50/50")}>
                  <span
                    className={cn(
                      "grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold tabular-nums",
                      s.done ? "bg-brand-700 text-white" : isNext ? "border-2 border-brand-700 text-brand-800" : "border border-zinc-300 text-zinc-600",
                    )}
                  >
                    {s.done ? <Check className="h-4 w-4" strokeWidth={2.5} aria-label="Done" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1 basis-60">
                    <p className={cn("text-[15px] font-medium", s.done ? "text-zinc-600" : "text-ink")}>
                      {s.title}
                      {s.optional && <span className="ml-2 text-[13px] font-normal text-zinc-500">Optional</span>}
                    </p>
                    {!s.done && <p className="mt-0.5 text-sm leading-6 text-zinc-600">{s.body}</p>}
                  </div>
                  {!s.done && (
                    <Link href={s.href} className={cn(buttonClass(isNext ? "primary" : "secondary", "sm"), "ml-11 sm:ml-0")}>
                      {s.cta}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </Card>
      ) : paid && ready > 0 ? (
        <NextUp text={`${ready} email${ready === 1 ? " is" : "s are"} drafted and waiting for you to read and send.`} href="/emails" cta="Review emails" />
      ) : null}

      {!paid && loaded && (
        <p className="text-sm leading-6 text-zinc-600">
          You&apos;re on the free plan: searching and exporting contacts is free. Writing and sending emails from your
          Gmail is on the paid plan.
        </p>
      )}

      {stats ? (
        <StatRow
          items={[
            { label: "Contacts", value: stats.contacts },
            { label: "With email", value: stats.with_email },
            { label: "With phone", value: stats.with_phone },
            paid ? { label: "Emails sent", value: (stats.emails.sent ?? 0) + (stats.emails.replied ?? 0) } : { label: "Saved posts", value: stats.posts },
          ]}
        />
      ) : (
        <Skeleton className="h-[74px]" />
      )}

      <Card>
        <CardHeader
          title="Recent searches"
          action={<Link href="/contacts?view=history" className="text-sm font-medium text-brand-700 hover:underline">See all</Link>}
        />
        {runs === null ? (
          <div className="space-y-3 p-5"><Skeleton className="h-5" /><Skeleton className="h-5" /></div>
        ) : runs.length === 0 ? (
          <EmptyState icon={History} title="No searches yet" action={<Link href="/search" className={buttonClass("primary", "sm")}>Start your first search</Link>}>
            Each search you run shows up here with how many contacts it found.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {runs.map((r) => <RunRow key={r.id} r={r} />)}
          </ul>
        )}
      </Card>
    </div>
  );
}

function NextUp({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-200 bg-brand-50 px-5 py-4">
      <p className="text-[15px] text-brand-900">{text}</p>
      <Link href={href} className={buttonClass("primary", "sm")}>
        {cta} <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </div>
  );
}

export function RunRow({ r }: { r: Run }) {
  const applying = r.kind === "apply";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="min-w-0 flex-1 basis-56">
        <p className="wrap-anywhere text-sm font-medium text-ink">{r.hashtags.length ? r.hashtags.join(", ") : "Any job post"}</p>
        <p className="mt-0.5 text-[13px] text-zinc-600">
          {PLATFORM_LABEL[r.platform] ?? r.platform}{applying ? " auto apply" : ""} · posted {r.date_filter.replace(/-/g, " ")} · started {timeAgo(r.started_at)}
        </p>
      </div>
      <span className="text-sm tabular-nums text-zinc-700">
        <b className="font-semibold text-ink">{r.saved}</b> of {r.limit} {applying ? "applications" : "contacts"}
      </span>
      {r.status === "failed" ? <Badge tone="red">Failed</Badge> : r.status === "running" ? <Badge tone="blue">Running</Badge> : null}
      {r.status !== "running" && r.saved > 0 && !applying && (
        <a href={`${API_URL}/api/contacts.xlsx?run_id=${r.id}`} className={buttonClass("secondary", "sm")}>
          Download Excel
        </a>
      )}
    </li>
  );
}
