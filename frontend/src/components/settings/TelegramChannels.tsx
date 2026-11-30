"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { api, timeAgo, type TelegramChannel } from "@/lib/api";
import { ChannelQuality } from "../scrape/TelegramPanel";
import { Button, Card, CardHeader, ErrorNote, Help, Input, Label, Skeleton, Spinner } from "../ui";

export function TelegramChannels() {
  const [channels, setChannels] = useState<TelegramChannel[] | null>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<TelegramChannel[]>("/api/telegram/channels").then(setChannels).catch((e) => setError(e.message));
  }, []);

  const replace = (c: TelegramChannel) => setChannels((list) => (list ?? []).map((x) => (x.id === c.id ? c : x)));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    setAdding(true);
    try {
      const c = await api<TelegramChannel>("/api/telegram/channels", { method: "POST", body: JSON.stringify({ name }) });
      setChannels((list) => [...(list ?? []), c]);
      setName("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const recheck = async (c: TelegramChannel) => {
    setError(null);
    setChecking(c.id);
    try {
      replace(await api<TelegramChannel>(`/api/telegram/channels/${c.id}/check`, { method: "POST" }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setChecking(null);
    }
  };

  const remove = async (c: TelegramChannel) => {
    if (!confirm(`Remove @${c.name}? Contacts you already found from it are kept.`)) return;
    try {
      await api(`/api/telegram/channels/${c.id}`, { method: "DELETE" });
      setChannels((list) => (list ?? []).filter((x) => x.id !== c.id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Card id="telegram" className="scroll-mt-6">
      <CardHeader
        title="Telegram channels"
        subtitle="Public job channels to search. jobscout reads their public web page, so no Telegram account is needed."
      />
      <div className="space-y-4 px-5 py-5">
        <ErrorNote message={error} />
        {channels === null ? (
          <Skeleton className="h-24" />
        ) : channels.length === 0 ? (
          <p className="text-sm text-zinc-700">No channels yet. Add one below.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line">
            {channels.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                <div className="min-w-0 flex-1 basis-56">
                  <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-ink hover:underline">
                    {c.title || `@${c.name}`} <ExternalLink className="h-3.5 w-3.5 text-zinc-500" aria-label="(opens in a new tab)" />
                  </a>
                  <p className="mt-0.5 text-[13px] leading-5">
                    <span className="text-zinc-600">@{c.name}{c.subscribers ? ` · ${c.subscribers}` : ""} · </span>
                    <ChannelQuality c={c} />
                    {c.checked_at && <span className="text-zinc-600"> · checked {timeAgo(c.checked_at)}</span>}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => recheck(c)} disabled={checking !== null}>
                    {checking === c.id && <Spinner label="Checking" />} Check again
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove(c)} className="text-red-700 hover:bg-red-50 hover:text-red-800"
                    aria-label={`Remove @${c.name}`}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={add}>
          <Label htmlFor="tg-channel">Add a channel</Label>
          <div className="flex gap-2">
            <Input id="tg-channel" value={name} onChange={(e) => setName(e.target.value)} placeholder="@channelname or t.me link"
              disabled={adding} aria-describedby="tg-channel-help" />
            <Button type="submit" variant="primary" disabled={adding || !name.trim()}>
              {adding && <Spinner label="Checking channel" />} {adding ? "Checking" : "Add"}
            </Button>
          </div>
          <Help id="tg-channel-help">
            jobscout reads its last ~60 posts and shows how many include a recruiter email or phone, so you can tell if it&apos;s worth searching.
          </Help>
        </form>
      </div>
    </Card>
  );
}
