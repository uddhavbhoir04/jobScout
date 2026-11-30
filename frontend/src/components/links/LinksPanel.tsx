"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Account, AccountSite } from "@/lib/api";
import { ChoiceChips, Help, Label } from "../ui";
import {
  DateField,
  DEFAULT_JOB_FILTERS,
  experienceInvalid,
  LimitField,
  MoreFilters,
  StartStop,
  Step,
  type JobFilterValues,
} from "../scrape/JobFilters";
import { TagInput } from "../scrape/TagInput";

// One "Job links" run: every matching job on the ticked sites, saved with its apply link.

export type LinksFilters = {
  sites: AccountSite[];
  keywords: string[];
  datePreset: string;
  dateFrom: string;
  dateTo: string;
  limit: number; // per site
  headless: boolean;
} & JobFilterValues;

const DEFAULTS: LinksFilters = {
  sites: ["naukri", "indeed"],
  keywords: ["python developer"],
  datePreset: "last-7d",
  dateFrom: "",
  dateTo: "",
  limit: 25,
  headless: false,
  ...DEFAULT_JOB_FILTERS,
};

export const SITE_NAME: Record<AccountSite, string> = { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed" };
const SITES: AccountSite[] = ["linkedin", "naukri", "indeed"];
const SUGGESTED = ["python developer", "react developer", "data analyst", "java developer", "devops engineer"];
const storageKey = (userId: number) => `jobscout.links.user-${userId}`;

function loadFilters(userId: number): LinksFilters {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) {
      const saved = { ...DEFAULTS, ...JSON.parse(raw) } as LinksFilters;
      return { ...saved, sites: saved.sites.filter((s) => SITES.includes(s)) };
    }
  } catch {}
  return DEFAULTS;
}

export function LinksPanel({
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
  onStart: (f: LinksFilters) => void;
  onStop: () => void;
}) {
  const [f, setF] = useState<LinksFilters>(() => loadFilters(userId));

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(f));
    } catch {}
  }, [f, userId]);

  const patch = (p: Partial<LinksFilters>) => setF((prev) => ({ ...prev, ...p }));
  const toggleSite = (s: AccountSite) =>
    patch({ sites: f.sites.includes(s) ? f.sites.filter((x) => x !== s) : SITES.filter((x) => x === s || f.sites.includes(x)) });
  const hasAccount = (s: AccountSite) => accounts.some((a) => a.platform === s && a.active);
  const missingLinkedIn = f.sites.includes("linkedin") && !hasAccount("linkedin");

  const blocker =
    f.sites.length === 0
      ? "Tick at least one site."
      : missingLinkedIn
        ? "LinkedIn's job search needs your account: connect it in Settings, or untick LinkedIn."
        : f.keywords.length === 0
          ? "Add at least one job title or skill."
          : f.datePreset === "custom" && !f.dateFrom
            ? "Pick a start date."
            : experienceInvalid(f)
              ? "Fix the experience range under More filters."
              : null;

  return (
    <div className="space-y-7">
      <Step n={1} title="Which sites?">
        <ChoiceChips<AccountSite>
          label="Sites to search"
          options={SITES.map((s) => ({ value: s, label: SITE_NAME[s] }))}
          isOn={(s) => f.sites.includes(s)}
          onPick={toggleSite}
          disabled={running}
        />
        <Help>
          {f.sites.length === 0 ? "Pick one or more." : (
            <>
              {f.sites.map((s) => `${SITE_NAME[s]}: ${hasAccount(s) ? "your account" : s === "linkedin" ? "needs your account" : "as a guest"}`).join(" · ")}
              .{" "}
              <Link href="/settings#linkedin" className="font-medium text-brand-700 hover:underline">Accounts</Link>
            </>
          )}
        </Help>
      </Step>

      <Step n={2} title="What jobs?">
        <Label htmlFor="links-keywords">Job titles or skills</Label>
        <TagInput
          id="links-keywords"
          mode="keyword"
          value={f.keywords}
          onChange={(keywords) => patch({ keywords })}
          disabled={running}
          suggestions={SUGGESTED}
          placeholder="python developer, data analyst"
          describedBy="links-keywords-help"
        />
        <Help id="links-keywords-help">One search per keyword on each site. Press Enter after each.</Help>
      </Step>

      <Step n={3} title="Posted when?">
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
              <span className="block text-[13px] leading-5 text-zinc-600">
                Recommended: Naukri blocks hidden browsers, and Indeed may ask you to tick a human check.
              </span>
            </span>
          </label>
        }
      />

      <Step n={4} title="How many jobs?">
        <LimitField
          value={f.limit}
          onChange={(limit) => patch({ limit })}
          disabled={running}
          max={100}
          label="Jobs per site"
          help="Each job's page is opened to find where to apply, so allow a few seconds per job. Jobs you've already saved are skipped."
        />
      </Step>

      <StartStop
        running={running}
        starting={starting}
        stopping={stopping}
        blocker={blocker}
        onStart={() => onStart(f)}
        onStop={onStop}
        startLabel="Find job links"
        stopLabel="Stop search"
      />
    </div>
  );
}
