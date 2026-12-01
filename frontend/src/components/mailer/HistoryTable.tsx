"use client";

import { History } from "lucide-react";
import { useEffect, useState } from "react";
import { api, timeAgo, type MailerLog } from "@/lib/api";
import { Badge, Card, EmptyState, ErrorNote, Select, Skeleton, type Tone } from "../ui";

const TONE: Record<MailerLog["status"], Tone> = { sent: "green", failed: "red", skipped: "neutral", retry: "amber", deferred: "amber" };

export function HistoryTable({ version }: { version: number }) {
  const [rows, setRows] = useState<MailerLog[] | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<MailerLog[]>(`/api/mailer/history${status ? `?status=${status}` : ""}`).then(setRows).catch((e) => setError(e.message));
  }, [status, version]);

  return (
    <div className="space-y-3">
      <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter history" className="w-auto">
        <option value="">Everything</option>
        <option value="sent">Sent</option>
        <option value="failed">Failed</option>
        <option value="skipped">Skipped</option>
        <option value="retry">Retried</option>
        <option value="deferred">Deferred</option>
      </Select>
      <ErrorNote message={error} />
      <Card className="overflow-x-auto">
        {rows === null ? <div className="p-5"><Skeleton className="h-5" /></div> : rows.length === 0 ? (
          <EmptyState icon={History} title="Nothing sent yet">Every send attempt shows up here.</EmptyState>
        ) : (
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-line bg-zinc-50 text-[13px] text-zinc-600">
              <tr><th className="px-4 py-2.5 font-medium">When</th><th className="px-2 py-2.5 font-medium">To</th><th className="px-2 py-2.5 font-medium">Subject</th><th className="px-4 py-2.5 font-medium">Result</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2.5 align-top text-zinc-600" title={r.created_at ?? ""}>{timeAgo(r.created_at)}</td>
                  <td className="px-2 py-2.5 align-top"><p className="wrap-anywhere text-ink">{r.email}</p><p className="text-[13px] text-zinc-600">{[r.title, r.company].filter(Boolean).join(" · ")}</p></td>
                  <td className="px-2 py-2.5 align-top text-zinc-700">{r.subject ?? "—"}</td>
                  <td className="px-4 py-2.5 align-top">
                    <Badge tone={TONE[r.status]}>{r.status}{r.dry_run ? " (dry run)" : ""}</Badge>
                    {r.attempt > 1 && <span className="ml-1 text-[12px] text-zinc-500">try {r.attempt}</span>}
                    {r.error && <p className="mt-1 max-w-64 text-[12px] text-red-700">{r.error}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
