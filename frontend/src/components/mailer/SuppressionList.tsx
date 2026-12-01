"use client";

import { ShieldOff } from "lucide-react";
import { useEffect, useState } from "react";
import { api, timeAgo, type MailerSuppression } from "@/lib/api";
import { Button, Card, EmptyState, ErrorNote, Input, Skeleton } from "../ui";

/** Do-not-contact list: these addresses are never emailed by the bulk mailer. */
export function SuppressionList({ version, onChanged }: { version: number; onChanged: () => void }) {
  const [rows, setRows] = useState<MailerSuppression[] | null>(null);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<MailerSuppression[]>("/api/mailer/suppressions").then(setRows).catch((e) => setError(e.message));
  }, [version]);

  const call = async (p: Promise<MailerSuppression[]>) => {
    setError(null);
    try {
      setRows(await p);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="space-y-3">
      <form className="flex max-w-md gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (!email.trim()) return;
        call(api("/api/mailer/suppressions", { method: "POST", body: JSON.stringify({ email, reason: "manual" }) }));
        setEmail("");
      }}>
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="someone@company.com" aria-label="Email to never contact" />
        <Button type="submit">Add</Button>
      </form>
      <ErrorNote message={error} />
      <Card>
        {rows === null ? <div className="p-5"><Skeleton className="h-5" /></div> : rows.length === 0 ? (
          <EmptyState icon={ShieldOff} title="No unsubscribes">When someone replies &quot;unsubscribe&quot;, add them here and they won&apos;t be emailed again.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="wrap-anywhere flex-1 text-ink">{r.email}</span>
                <span className="text-[13px] text-zinc-500">{r.reason} · {timeAgo(r.created_at)}</span>
                <Button size="sm" variant="ghost" onClick={() => confirm(`Allow emailing ${r.email} again?`) && call(api(`/api/mailer/suppressions/${encodeURIComponent(r.email)}`, { method: "DELETE" }))}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
