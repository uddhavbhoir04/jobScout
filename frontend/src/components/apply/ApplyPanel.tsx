"use client";

import { useEffect, useState } from "react";
import type { Account, AccountSite } from "@/lib/api";
import { Help, Label, Notice } from "../ui";
import { AccountLine } from "../scrape/BoardPanel";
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

// One auto-apply run: a site's Easy Apply jobs matching these filters, applied to with the user's account.

export type ApplyFilters = {
  keywords: string[];
  datePreset: string;
  dateFrom: string;
  dateTo: string;
  limit: number;
  dryRun: boolean;
  headless: boolean;
} & JobFilterValues;

const DEFAULTS: ApplyFilters = {
  keywords: ["python developer"],
  datePreset: "last-7d",
  dateFrom: "",
  dateTo: "",
  limit: 5,
  dryRun: true, // the first run on a site should be a dry run
  headless: false,
  ...DEFAULT_JOB_FILTERS,
};

export const SITE_NAME: Record<AccountSite, string> = { linkedin: "LinkedIn", naukri: "Naukri", indeed: "Indeed" };
const DRY_RUN_HINT: Record<AccountSite, string> = {
  linkedin: "Fills every form step but doesn't click Submit. A screenshot of the last step is saved.",
  naukri: "Opens each job and stops before Apply (Naukri applies as soon as you click).",
  indeed: "Fills every form step but doesn't click Submit. A screenshot of the last step is saved.",
};
const SUGGESTED = ["python developer", "react developer", "data analyst", "java developer", "devops engineer"];
const storageKey = (userId: number, site: AccountSite) => `jobscout.apply.${site}.user-${userId}`;

function loadFilters(userId: number, site: AccountSite): ApplyFilters {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(storageKey(userId, site));
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
}

export function ApplyPanel({
  site,
  userId,
  accounts,
  capLeft,
  dailyCap,
  isPaid,
  running,
  starting,
  stopping,
  onStart,
  onStop,
}: {
  site: AccountSite;
  userId: number;
  accounts: Account[]; // this site's accounts; the first active one is used
  capLeft: number;
  dailyCap: number;
  isPaid: boolean;
  running: boolean;
  starting: boolean;
  stopping: boolean;
  onStart: (f: ApplyFilters) => void;
  onStop: () => void;
}) {
  const [f, setF] = useState<ApplyFilters>(() => loadFilters(userId, site));
  const account = accounts.find((a) => a.active);
  const name = SITE_NAME[site];

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId, site), JSON.stringify(f));
    } catch {}
  }, [f, userId, site]);

  const patch = (p: Partial<ApplyFilters>) => setF((prev) => ({ ...prev, ...p }));
  const maxSend = f.dryRun ? 50 : Math.max(0, Math.min(50, capLeft));
  const blocker = !account
    ? `Connect your ${name} account in Settings first: applying needs you to be logged in.`
    : f.keywords.length === 0
      ? "Add at least one job title or skill."
      : !f.dryRun && maxSend <= 0
        ? `Today's ${name} limit is used up. Raise it under Answers & limits, or try tomorrow.`
        : f.datePreset === "custom" && !f.dateFrom
          ? "Pick a start date."
          : experienceInvalid(f)
            ? "Fix the experience range under More filters."
            : null;

  return (
    <div className="space-y-7">
      <AccountLine account={account} site={name} guestNote={`Applying needs your ${name} account.`} />

      <Step n={1} title="What jobs?">
        <Label htmlFor="apply-keywords">Job titles or skills</Label>
        <TagInput
          id="apply-keywords"
          mode="keyword"
          value={f.keywords}
          onChange={(keywords) => patch({ keywords })}
          disabled={running}
          suggestions={SUGGESTED}
          placeholder="python developer, data analyst"
          describedBy="apply-keywords-help"
        />
        <Help id="apply-keywords-help">One search each, Easy Apply jobs only. Press Enter after each.</Help>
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
              <span className="block text-[13px] leading-5 text-zinc-600">Recommended: you can watch it, and enter an OTP if {name} asks.</span>
            </span>
          </label>
        }
      />

      <Step n={3} title="How many applications?">
        <LimitField
          value={Math.min(f.limit, Math.max(1, maxSend))}
          onChange={(limit) => patch({ limit })}
          disabled={running}
          max={Math.max(1, maxSend)}
          label="Applications to send"
          help={f.dryRun ? "A dry run doesn't count toward your daily limit." : `${capLeft} of today's ${dailyCap} ${name} applications left.`}
        />
        <label className="mt-4 flex cursor-pointer items-start gap-3">
          <input type="checkbox" checked={f.dryRun} disabled={running} onChange={(e) => patch({ dryRun: e.target.checked })}
            className="mt-0.5 h-4 w-4 accent-brand-700" />
          <span>
            <span className="block text-sm font-medium text-zinc-800">Dry run (don&apos;t submit)</span>
            <span className="block text-[13px] leading-5 text-zinc-600">{DRY_RUN_HINT[site]} Try this first on each site.</span>
          </span>
        </label>
      </Step>

      {!f.dryRun && (
        <Notice tone="warning">
          Applications are sent for real, with screening questions answered from your Answers
          {isPaid ? " and, where those don't cover it, by the AI from your CV" : ""}. Jobs with a question it can&apos;t answer
          are left for you. {name} doesn&apos;t allow automated applying; there&apos;s a 20–60 s gap between applications and a
          daily limit to keep your account safe.
        </Notice>
      )}
      <StartStop
        running={running}
        starting={starting}
        stopping={stopping}
        blocker={blocker}
        onStart={() => onStart({ ...f, limit: Math.min(f.limit, Math.max(1, maxSend)) })}
        onStop={onStop}
        startLabel={f.dryRun ? "Start dry run" : "Start applying"}
        stopLabel="Stop applying"
      />
    </div>
  );
}
