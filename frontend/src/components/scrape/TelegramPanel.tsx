"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type TelegramChannel } from "@/lib/api";
import { cn, ErrorNote, Help, Label, Skeleton } from "../ui";
import {
  DateField,
  DEFAULT_JOB_FILTERS,
  experienceInvalid,
  LimitField,
  MoreFilters,
  StartStop,
  Step,
  type JobFilterValues,
} from "./JobFilters";
import { TagInput } from "./TagInput";

export type TelegramFilters = {
  keywords: string[]; // a post must mention at least one (empty = any job post with a contact)
  datePreset: string;
  dateFrom: string;
  dateTo: string;
  limit: number;
} & JobFilterValues;

const DEFAULTS: TelegramFilters = {
  keywords: ["python"],
  datePreset: "last-3d",
  dateFrom: "",
  dateTo: "",
  limit: 20,
  ...DEFAULT_JOB_FILTERS,
};

const SUGGESTED = ["python", "react", "node.js", "java", "devops", "data analyst"];
const storageKey = (userId: number) => `jobscout.telegram.user-${userId}`;

function loadFilters(userId: number): TelegramFilters {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
}

/** "42% have a contact" in a tone that says whether the channel is worth searching. */
export function ChannelQuality({ c }: { c: TelegramChannel }) {
  if (c.contact_pct === null) return <span className="text-zinc-600">Not checked yet</span>;
  const tone = c.contact_pct >= 40 ? "text-brand-800" : c.contact_pct >= 15 ? "text-amber-800" : "text-red-700";
  return (
    <span className="text-zinc-600">
      <span className={cn("font-medium", tone)}>{c.contact_pct}% of posts have a contact</span>
      {c.posts_per_day ? ` · ${c.posts_per_day} posts a day` : ""}
    </span>
  );
}

export function TelegramPanel({
  userId,
  running,
  starting,
  stopping,
  onStart,
  onStop,
}: {
  userId: number;
  running: boolean;
  starting: boolean;
  stopping: boolean;
  onStart: (f: TelegramFilters) => void;
  onStop: () => void;
}) {
  const [f, setF] = useState<TelegramFilters>(() => loadFilters(userId));
  const [channels, setChannels] = useState<TelegramChannel[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(f));
    } catch {}
  }, [f, userId]);

  // Load on open, and again when a search ends: the search refreshes each channel's numbers.
  useEffect(() => {
    if (running) return;
    api<TelegramChannel[]>("/api/telegram/channels").then(setChannels).catch((e) => setError(e.message));
  }, [running]);

  const patch = (p: Partial<TelegramFilters>) => setF((prev) => ({ ...prev, ...p }));

  const toggle = async (c: TelegramChannel) => {
    setError(null);
    try {
      const updated = await api<TelegramChannel>(`/api/telegram/channels/${c.id}?active=${!c.active}`, { method: "PATCH" });
      setChannels((list) => (list ?? []).map((x) => (x.id === c.id ? updated : x)));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const activeCount = channels?.filter((c) => c.active).length ?? 0;
  const blocker =
    channels !== null && activeCount === 0
      ? "Tick at least one channel."
      : f.datePreset === "custom" && !f.dateFrom
        ? "Pick a start date."
        : experienceInvalid(f)
          ? "Fix the experience range under More filters."
          : null;

  return (
    <div className="space-y-7">
      <Step n={1} title="What jobs?">
        <Label htmlFor="keywords" hint="Optional">Keywords</Label>
        <TagInput
          id="keywords"
          mode="keyword"
          value={f.keywords}
          onChange={(keywords) => patch({ keywords })}
          disabled={running}
          suggestions={SUGGESTED}
          placeholder="python, react, data analyst"
          describedBy="keywords-help"
        />
        <Help id="keywords-help">
          {f.keywords.length
            ? "A post must mention at least one. Press Enter after each."
            : "No keywords: every job post with a recruiter contact is collected."}
        </Help>

        <div className="mt-5">
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <span id="channels-label" className="text-sm font-medium text-zinc-800">Channels to search</span>
            <Link href="/settings#telegram" className="text-[13px] font-medium text-brand-700 hover:underline">Add or remove</Link>
          </div>
          {channels === null ? (
            <Skeleton className="h-24" />
          ) : channels.length === 0 ? (
            <p className="rounded-md border border-dashed border-zinc-300 px-3 py-3 text-sm text-zinc-700">
              No channels yet. <Link href="/settings#telegram" className="font-medium text-brand-700 hover:underline">Add one in Settings</Link>.
            </p>
          ) : (
            <ul aria-labelledby="channels-label" className="divide-y divide-line rounded-md border border-line">
              {channels.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-zinc-50">
                    <input type="checkbox" checked={c.active} disabled={running} onChange={() => toggle(c)} className="mt-0.5 h-4 w-4 accent-brand-700" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{c.title || `@${c.name}`}</span>
                      <span className="block text-[13px] leading-5"><ChannelQuality c={c} /></span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Step>

      <Step n={2} title="Posted when?">
        <DateField value={f} onChange={patch} disabled={running} />
      </Step>

      <MoreFilters value={f} onChange={patch} disabled={running} />

      <Step n={3} title="How many contacts?">
        <LimitField value={f.limit} onChange={(limit) => patch({ limit })} disabled={running} />
      </Step>

      <ErrorNote message={error} />
      <StartStop running={running} starting={starting} stopping={stopping} blocker={blocker} onStart={() => onStart(f)} onStop={onStop} />
    </div>
  );
}
