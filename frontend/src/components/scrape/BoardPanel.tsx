"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Account } from "@/lib/api";
import { Badge, Help, Label, Notice } from "../ui";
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

// Naukri and Indeed: searched with your account for the site (Settings) or as a guest.
// Only jobs whose description has an email are saved; the email goes to your contacts.

export type Board = "naukri" | "indeed" | "foundit" | "instahyre" | "cutshort" | "wellfound";

export type BoardFilters = {
  keywords: string[]; // job titles or skills; one search each
  datePreset: string;
  dateFrom: string;
  dateTo: string;
  limit: number;
  headless: boolean;
} & JobFilterValues;

const DEFAULTS: BoardFilters = {
  keywords: ["python developer"],
  datePreset: "last-3d",
  dateFrom: "",
  dateTo: "",
  limit: 20,
  headless: false,
  ...DEFAULT_JOB_FILTERS,
};

export const BOARD: Record<Board, { name: string; browserHint: string; accounts?: boolean }> = {
  naukri: { name: "Naukri", browserHint: "Required. Naukri blocks hidden browsers.", accounts: true },
  indeed: { name: "Indeed", browserHint: "Recommended. Lets you pass Indeed's human check if one appears.", accounts: true },
  foundit: { name: "foundit", browserHint: "Recommended." },
  instahyre: { name: "Instahyre", browserHint: "Recommended." },
  cutshort: { name: "Cutshort", browserHint: "Recommended." },
  wellfound: { name: "Wellfound", browserHint: "Recommended. Lets you pass Wellfound's human check if one appears." },
};

const SUGGESTED = ["python developer", "react developer", "data analyst", "java developer", "devops engineer"];
const storageKey = (userId: number, board: Board) => `jobscout.${board}.user-${userId}`;

function loadFilters(userId: number, board: Board): BoardFilters {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(storageKey(userId, board));
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
}

/** "Using you@x.com · Logged in", or a nudge to connect the site's account. */
export function AccountLine({ account, site, guestNote }: { account?: Account; site: string; guestNote?: string }) {
  return account ? (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-zinc-50 px-3 py-2.5 text-sm">
      <span className="text-zinc-600">Using</span>
      <span className="wrap-anywhere font-medium text-ink">{account.email}</span>
      {account.last_status === "ok" ? <Badge tone="green">Logged in</Badge> : <Badge tone="amber">Needs login</Badge>}
      <Link href="/settings#linkedin" className="ml-auto text-[13px] font-medium text-brand-700 hover:underline">Manage</Link>
    </div>
  ) : (
    <p className="rounded-md border border-dashed border-zinc-300 px-3 py-2.5 text-sm text-zinc-700">
      {guestNote ?? "Searching as a guest."}{" "}
      <Link href="/settings#linkedin" className="font-medium text-brand-700 hover:underline">Connect {site} in Settings</Link>.
    </p>
  );
}

export function BoardPanel({
  board,
  userId,
  accounts,
  running,
  starting,
  stopping,
  onStart,
  onStop,
}: {
  board: Board;
  userId: number;
  accounts: Account[]; // this site's accounts; the first active one is used
  running: boolean;
  starting: boolean;
  stopping: boolean;
  onStart: (f: BoardFilters) => void;
  onStop: () => void;
}) {
  const [f, setF] = useState<BoardFilters>(() => loadFilters(userId, board));
  const site = BOARD[board];
  const account = accounts.find((a) => a.active);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId, board), JSON.stringify(f));
    } catch {}
  }, [f, userId, board]);

  const patch = (p: Partial<BoardFilters>) => setF((prev) => ({ ...prev, ...p }));
  const blocker =
    f.keywords.length === 0
      ? "Add at least one job title or skill."
      : f.datePreset === "custom" && !f.dateFrom
        ? "Pick a start date."
        : experienceInvalid(f)
          ? "Fix the experience range under More filters."
          : null;

  return (
    <div className="space-y-7">
      {site.accounts ? (
        <AccountLine
          account={account}
          site={site.name}
          guestNote={board === "indeed" ? "Searching as a guest: Indeed shows about 15 jobs per search." : undefined}
        />
      ) : (
        <p className="rounded-md border border-line bg-zinc-50 px-3 py-2.5 text-sm text-zinc-700">Public job listings. No account needed.</p>
      )}

      <Step n={1} title="What jobs?">
        <Label htmlFor="board-keywords">Job titles or skills</Label>
        <TagInput
          id="board-keywords"
          mode="keyword"
          value={f.keywords}
          onChange={(keywords) => patch({ keywords })}
          disabled={running}
          suggestions={SUGGESTED}
          placeholder="python developer, data analyst"
          describedBy="board-keywords-help"
        />
        <Help id="board-keywords-help">One search each. Press Enter after each.</Help>
      </Step>

      <Step n={2} title="Posted when?">
        <DateField value={f} onChange={patch} disabled={running} />
      </Step>

      <MoreFilters
        value={f}
        onChange={patch}
        disabled={running}
        extra={
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={!f.headless} disabled={running} onChange={(e) => patch({ headless: !e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-brand-700" />
            <span>
              <span className="block text-sm font-medium text-zinc-800">Show the browser window</span>
              <span className="block text-[13px] leading-5 text-zinc-600">{site.browserHint}</span>
            </span>
          </label>
        }
      />

      <Step n={3} title="How many jobs?">
        <LimitField
          value={f.limit}
          onChange={(limit) => patch({ limit })}
          disabled={running}
          label="Jobs to collect"
          help="Only jobs whose description has an email are saved, and most don't, so this can take a while."
        />
      </Step>

      {board === "naukri" && f.headless && (
        <Notice tone="warning">Naukri blocks hidden browsers: turn on &ldquo;Show the browser window&rdquo; under More filters.</Notice>
      )}
      <StartStop running={running} starting={starting} stopping={stopping} blocker={blocker} onStart={() => onStart(f)} onStop={onStop} />
    </div>
  );
}
