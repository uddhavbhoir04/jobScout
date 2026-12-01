"use client";

import { Inbox, Pencil, Send, Trash2, UserX } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, timeAgo, type MailerRecipient, type MailerStatus, type Page } from "@/lib/api";
import { Badge, Button, Card, cn, EmptyState, ErrorNote, Input, Select, Skeleton, Spinner, type Tone } from "../ui";

export const RECIPIENT_STATUS: Record<MailerStatus, { label: string; tone: Tone }> = {
  pending: { label: "Not sent", tone: "amber" },
  queued: { label: "Queued", tone: "blue" },
  sending: { label: "Sending", tone: "blue" },
  sent: { label: "Sent", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  unsubscribed: { label: "Unsubscribed", tone: "neutral" },
};

const SENDABLE = (r: MailerRecipient) => r.is_valid_email && (r.status === "pending" || r.status === "failed");

type Props = {
  version: number;
  campaignActive: boolean;
  dryRun: boolean;
  onChanged: () => void;
  onStartCampaign: (ids: number[]) => Promise<boolean>;
  onPreview: (id: number) => void;
};

export function RecipientsTable({ version, campaignActive, dryRun, onChanged, onStartCampaign, onPreview }: Props) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [data, setData] = useState<Page<MailerRecipient> | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(() => {
    const p = new URLSearchParams();
    if (query) p.set("search", query);
    if (status === "invalid") p.set("valid", "false");
    else if (status) p.set("status", status);
    api<Page<MailerRecipient>>(`/api/mailer/recipients?${p}`).then(setData).catch((e) => setError(e.message));
  }, [query, status]);

  useEffect(load, [load, version]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const sendable = items.filter(SENDABLE);
  const chosen = items.filter((r) => selected.has(r.id) && SENDABLE(r));
  const allOn = sendable.length > 0 && sendable.every((r) => selected.has(r.id));

  const toggle = (id: number) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const start = async () => {
    const ids = chosen.map((r) => r.id);
    const what = dryRun ? "a dry run (nothing is really sent)" : "REAL emails from your Gmail";
    if (!confirm(`Start a campaign to ${ids.length} recruiter${ids.length === 1 ? "" : "s"}? This sends ${what}.`)) return;
    setBusy("start");
    if (await onStartCampaign(ids)) setSelected(new Set());
    setBusy(null);
    load();
  };

  const sendOne = (r: MailerRecipient) => {
    const force = r.status === "sent";
    const msg = force ? `${r.email} was already sent this email. Send it again?` : `Send to ${r.email} now${dryRun ? " (dry run)" : ""}?`;
    if (!confirm(msg)) return;
    act(`send-${r.id}`, () => api(`/api/mailer/send-one/${r.id}`, { method: "POST", body: JSON.stringify({ confirm: true, force }) }));
  };

  const deleteSelected = () => {
    const ids = [...selected];
    if (!ids.length || !confirm(`Delete ${ids.length} record${ids.length === 1 ? "" : "s"}?`)) return;
    act("bulk-delete", async () => {
      await api("/api/mailer/recipients/bulk-delete", { method: "POST", body: JSON.stringify({ ids }) });
      setSelected(new Set());
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, title or company" aria-label="Search recruiters" className="sm:w-72" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className="w-auto">
          <option value="">All</option>
          <option value="pending,failed">Not sent / failed</option>
          <option value="sent">Sent</option>
          <option value="queued,sending">In a campaign</option>
          <option value="unsubscribed">Unsubscribed</option>
          <option value="invalid">Invalid email</option>
        </Select>
        <div className="ml-auto flex flex-wrap gap-2">
          {selected.size > 0 && (
            <Button variant="danger" size="sm" onClick={deleteSelected} disabled={!!busy}><Trash2 className="h-4 w-4" aria-hidden /> Delete {selected.size}</Button>
          )}
          <Button variant="primary" onClick={start} disabled={!!busy || campaignActive || chosen.length === 0}
            title={campaignActive ? "A campaign is already active" : chosen.length === 0 ? "Tick the recruiters to email" : undefined}>
            {busy === "start" ? <Spinner label="Starting" /> : <Send className="h-4 w-4" aria-hidden />}
            {dryRun ? "Dry run" : "Send"} to {chosen.length || "selected"}
          </Button>
        </div>
      </div>
      <ErrorNote message={error} />

      <Card className="overflow-x-auto">
        {data === null ? (
          <div className="space-y-3 p-5"><Skeleton className="h-5" /><Skeleton className="h-5" /></div>
        ) : items.length === 0 ? (
          <EmptyState icon={Inbox} title={query || status ? "No recruiters match" : "No recruiters yet"}>
            {query || status ? "Try another search or filter." : "Upload a list, import your scraped contacts or paste some above."}
          </EmptyState>
        ) : (
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-line bg-zinc-50 text-[13px] text-zinc-600">
              <tr>
                <th className="w-10 px-4 py-2.5">
                  <input type="checkbox" aria-label="Select every sendable recruiter" checked={allOn} disabled={!sendable.length}
                    onChange={() => setSelected(allOn ? new Set() : new Set(sendable.map((r) => r.id)))} />
                </th>
                <th className="px-2 py-2.5 font-medium">Recruiter</th>
                <th className="px-2 py-2.5 font-medium">Role · Company</th>
                <th className="px-2 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((r) => editing === r.id ? (
                <EditRow key={r.id} r={r} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load(); onChanged(); }} />
              ) : (
                <tr key={r.id} className={cn(selected.has(r.id) && "bg-brand-50/50")}>
                  <td className="px-4 py-2.5 align-top">
                    <input type="checkbox" aria-label={`Select ${r.email}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  </td>
                  <td className="px-2 py-2.5 align-top">
                    <p className="font-medium text-ink">{r.sno ? <span className="mr-1 text-zinc-400">{r.sno}.</span> : null}{r.name || "—"}</p>
                    <p className={cn("wrap-anywhere text-[13px]", r.is_valid_email ? "text-zinc-600" : "text-red-700")}>{r.email}</p>
                    {!r.is_valid_email && <p className="text-[12px] text-red-700">{r.validation_error}</p>}
                  </td>
                  <td className="px-2 py-2.5 align-top">
                    <p className="text-ink">{r.title || "—"}</p>
                    <p className="text-[13px] text-zinc-600">{r.company || "—"}</p>
                  </td>
                  <td className="px-2 py-2.5 align-top">
                    <Badge tone={RECIPIENT_STATUS[r.status].tone}>{RECIPIENT_STATUS[r.status].label}</Badge>
                    {r.sent_at && <p className="mt-1 text-[12px] text-zinc-500">{timeAgo(r.sent_at)}</p>}
                    {r.dry_run_sent && r.status !== "sent" && <p className="mt-1 text-[12px] text-zinc-500">dry-run tested</p>}
                    {r.last_error && r.status !== "sent" && <p className="mt-1 max-w-56 text-[12px] text-red-700">{r.last_error}</p>}
                  </td>
                  <td className="px-4 py-2.5 align-top">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => onPreview(r.id)}>Preview</Button>
                      <Button size="sm" variant="ghost" aria-label={`Send to ${r.email}`} title="Send now"
                        disabled={!!busy || campaignActive || !r.is_valid_email || ["queued", "sending", "unsubscribed"].includes(r.status)} onClick={() => sendOne(r)}>
                        {busy === `send-${r.id}` ? <Spinner label="Sending" /> : <Send className="h-4 w-4" aria-hidden />}
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Edit ${r.email}`} title="Edit" disabled={["sent", "queued", "sending"].includes(r.status)} onClick={() => setEditing(r.id)}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Unsubscribe ${r.email}`} title="Do not contact" disabled={!!busy || r.status === "unsubscribed"}
                        onClick={() => confirm(`Never email ${r.email} again?`) && act(`unsub-${r.id}`, () => api(`/api/mailer/recipients/${r.id}/unsubscribe`, { method: "POST", body: "{}" }))}>
                        <UserX className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Delete ${r.email}`} title="Delete" disabled={!!busy || ["queued", "sending"].includes(r.status)}
                        onClick={() => confirm(`Delete ${r.email}?`) && act(`del-${r.id}`, () => api(`/api/mailer/recipients/${r.id}`, { method: "DELETE" }))}>
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && data.total > items.length && <p className="border-t border-line px-5 py-3 text-[13px] text-zinc-600">Showing {items.length} of {data.total}</p>}
      </Card>
    </div>
  );
}

function EditRow({ r, onCancel, onSaved }: { r: MailerRecipient; onCancel: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ sno: r.sno ?? "", name: r.name, email: r.email, title: r.title, company: r.company });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/mailer/recipients/${r.id}`, { method: "PATCH", body: JSON.stringify(f) });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <tr className="bg-zinc-50">
      <td colSpan={5} className="px-4 py-3">
        <div className="grid gap-2 sm:grid-cols-[70px_1fr_1.4fr_1fr_1fr]">
          <Input aria-label="Serial number" value={f.sno} onChange={set("sno")} placeholder="#" />
          <Input aria-label="Name" value={f.name} onChange={set("name")} placeholder="Name" />
          <Input aria-label="Email" value={f.email} onChange={set("email")} placeholder="Email" />
          <Input aria-label="Title" value={f.title} onChange={set("title")} placeholder="Title" />
          <Input aria-label="Company" value={f.company} onChange={set("company")} placeholder="Company" />
        </div>
        <ErrorNote message={error} />
        <div className="mt-2 flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button size="sm" variant="primary" onClick={save} disabled={busy}>{busy && <Spinner label="Saving" />} Save</Button>
        </div>
      </td>
    </tr>
  );
}
