"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Account } from "@/lib/api";
import { buttonClass, Help, Label, Notice } from "../ui";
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

export type Filters = {
  tags: string[]; // role hashtags: post must contain #hiring AND at least one of these
  datePreset: string; // a preset or "custom"
  dateFrom: string;
  dateTo: string;
  limit: number;
  accountIds: number[] | "all";
  headless: boolean;
} & JobFilterValues;

export const HIRING_TAG = "#hiring"; // always required (the backend enforces it too)

export const DEFAULT_FILTERS: Filters = {
  tags: ["#pythondeveloper"],
  datePreset: "last-7d",
  dateFrom: "",
  dateTo: "",
  limit: 20,
  accountIds: "all",
  headless: false,
  ...DEFAULT_JOB_FILTERS,
};

const SUGGESTED_ROLES = ["#pythondeveloper", "#backenddeveloper", "#reactdeveloper", "#dataanalyst", "#devops"];
// Saved per jobscout user, so people sharing a browser don't see each other's last search.
const storageKey = (userId: number) => `jobscout.filters.user-${userId}`;
const LEGACY_KEY = "jobscout.filters"; // old browser-wide key: unknown owner, so it's dropped

function loadFilters(userId: number): Filters {
  if (typeof window === "undefined") return DEFAULT_FILTERS;
  try {
    localStorage.removeItem(LEGACY_KEY);
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) {
      const saved = JSON.parse(raw);
      const tags = Array.isArray(saved.tags) ? saved.tags.filter((t: string) => t !== HIRING_TAG) : DEFAULT_FILTERS.tags;
      return { ...DEFAULT_FILTERS, ...saved, tags };
    }
  } catch {}
  return DEFAULT_FILTERS;
}

export function FilterPanel({
  userId,
  accounts,
  running,
  starting,
  stopping,
  onStart,
  onStop,
}: {
  userId: number;
  accounts: Account[];
  running: boolean;
  starting: boolean;
  stopping: boolean;
  onStart: (f: Filters) => void;
  onStop: () => void;
}) {
  // Rendered only in the browser and re-mounted per user (key={userId}), so reading saved filters here is safe.
  const [f, setF] = useState<Filters>(() => loadFilters(userId));

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(f));
    } catch {}
  }, [f, userId]);

  const patch = (p: Partial<Filters>) => setF((prev) => ({ ...prev, ...p }));
  const active = accounts.filter((a) => a.active);
  const selected = f.accountIds === "all" ? active.map((a) => a.id) : f.accountIds.filter((id) => active.some((a) => a.id === id));
  const toggleAccount = (id: number) => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    patch({ accountIds: next.length === active.length ? "all" : next });
  };

  const blocker =
    active.length === 0
      ? "Connect a LinkedIn account first."
      : selected.length === 0
        ? "Pick at least one LinkedIn account under More filters."
        : f.tags.length === 0
          ? "Add at least one role hashtag."
          : f.datePreset === "custom" && !f.dateFrom
            ? "Pick a start date."
            : experienceInvalid(f)
              ? "Fix the experience range under More filters."
              : null;

  return (
    <div className="space-y-7">
      {active.length === 0 && (
        <Notice
          tone="warning"
          action={<Link href="/settings#linkedin" className={buttonClass("secondary", "sm")}>Connect LinkedIn</Link>}
        >
          LinkedIn searches need a connected LinkedIn account. Or switch to Telegram, which needs none.
        </Notice>
      )}

      <Step n={1} title="What roles?">
        <Label htmlFor="roles">Role hashtags</Label>
        <TagInput
          id="roles"
          value={f.tags}
          onChange={(v) => patch({ tags: v.filter((t) => t !== HIRING_TAG) })}
          exclude={[HIRING_TAG]}
          excludeNote={`${HIRING_TAG} is added for you`}
          disabled={running}
          suggestions={SUGGESTED_ROLES}
          placeholder="#pythondeveloper"
          describedBy="roles-help"
        />
        <Help id="roles-help">Press Enter after each one. Posts must also have {HIRING_TAG}, which is added for you.</Help>
      </Step>

      <Step n={2} title="Posted when?">
        <DateField value={f} onChange={patch} disabled={running} />
      </Step>

      <MoreFilters
        value={f}
        onChange={patch}
        disabled={running}
        extra={
          <>
            {active.length > 1 && (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-zinc-800">LinkedIn accounts to use</legend>
                <div className="space-y-1">
                  {active.map((a) => (
                    <label key={a.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-1 hover:bg-zinc-50">
                      <input type="checkbox" checked={selected.includes(a.id)} disabled={running} onChange={() => toggleAccount(a.id)}
                        className="h-4 w-4 accent-brand-700" />
                      <span className="wrap-anywhere text-sm text-zinc-800">{a.email}</span>
                      {a.last_status && a.last_status !== "ok" && <span className="ml-auto text-[13px] text-amber-700">Needs login</span>}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" checked={!f.headless} disabled={running} onChange={(e) => patch({ headless: !e.target.checked })}
                className="mt-0.5 h-4 w-4 accent-brand-700" />
              <span>
                <span className="block text-sm font-medium text-zinc-800">Show the browser window</span>
                <span className="block text-[13px] leading-5 text-zinc-600">Recommended. Lets you finish a LinkedIn security check if one appears.</span>
              </span>
            </label>
          </>
        }
      />

      <Step n={3} title="How many contacts?">
        <LimitField value={f.limit} onChange={(limit) => patch({ limit })} disabled={running} />
      </Step>

      <StartStop running={running} starting={starting} stopping={stopping} blocker={blocker} onStart={() => onStart(f)} onStop={onStop} />
    </div>
  );
}
