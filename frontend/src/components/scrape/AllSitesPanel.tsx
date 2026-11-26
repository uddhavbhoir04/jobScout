"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Account, Platform } from "@/lib/api";
import { Badge, Help, Label } from "../ui";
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

// "All sites": LinkedIn first, then the job boards, then Telegram, with the same keywords and filters,
// until the target is reached. LinkedIn gets the keywords as hashtags ("python developer" -> #pythondeveloper).

export type ChainSite = Platform;

// Same order as the backend's DEFAULT_ORDER: sites that tend to yield contacts first.
export const CHAIN: { site: ChainSite; name: string; needs: "account" | "optional" | "none" | "channels"; note?: string }[] = [
  { site: "linkedin", name: "LinkedIn", needs: "account" },
  { site: "naukri", name: "Naukri", needs: "optional" },
  { site: "indeed", name: "Indeed", needs: "optional" },
  { site: "cutshort", name: "Cutshort", needs: "none" },
  { site: "wellfound", name: "Wellfound", needs: "none" },
  { site: "foundit", name: "foundit", needs: "none", note: "Emails hidden for guests" },
  { site: "instahyre", name: "Instahyre", needs: "none", note: "Mostly older jobs" },
  { site: "telegram", name: "Telegram", needs: "channels" },
];

export type AllSitesFilters = {
  keywords: string[];
  sites: ChainSite[];
  datePreset: string;
  dateFrom: string;
  dateTo: string;
  limit: number;
  headless: boolean;
} & JobFilterValues;

const DEFAULTS: AllSitesFilters = {
  keywords: ["python developer"],
  sites: CHAIN.map((c) => c.site),
  datePreset: "last-7d",
  dateFrom: "",
  dateTo: "",
  limit: 20,
  headless: false,
  ...DEFAULT_JOB_FILTERS,
};

const SUGGESTED = ["python developer", "react developer", "node.js developer", "data analyst", "java developer"];
const storageKey = (userId: number) => `jobscout.allsites.user-${userId}`;

function loadFilters(userId: number): AllSitesFilters {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
}

const asHashtag = (k: string) => "#" + k.toLowerCase().replace(/[^a-z0-9]/g, "");

export function AllSitesPanel({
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
  onStart: (f: AllSitesFilters) => void;
  onStop: () => void;
}) {
  const [f, setF] = useState<AllSitesFilters>(() => loadFilters(userId));
  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(f));
    } catch {}
  }, [f, userId]);

  const patch = (p: Partial<AllSitesFilters>) => setF((prev) => ({ ...prev, ...p }));
  const toggleSite = (s: ChainSite) =>
    patch({ sites: f.sites.includes(s) ? f.sites.filter((x) => x !== s) : CHAIN.map((c) => c.site).filter((x) => x === s || f.sites.includes(x)) });

  const status = (c: (typeof CHAIN)[number]) => {
    const acc = accounts.find((a) => a.platform === c.site && a.active);
    if (c.needs === "account") return acc ? (acc.last_status === "ok" ? <Badge tone="green">Logged in</Badge> : <Badge tone="amber">Needs login</Badge>) : <Badge tone="amber">No account: skipped</Badge>;
    if (c.needs === "optional") return acc ? <Badge tone="green">Your account</Badge> : <Badge>Guest</Badge>;
    if (c.needs === "channels") return <Badge>Your channels</Badge>;
    return <Badge>Public</Badge>;
  };

  const blocker =
    f.keywords.length === 0
      ? "Add at least one job title or skill."
      : f.sites.length === 0
        ? "Pick at least one site."
        : f.datePreset === "custom" && !f.dateFrom
          ? "Pick a start date."
          : experienceInvalid(f)
            ? "Fix the experience range under More filters."
            : null;

  return (
    <div className="space-y-7">
      <Step n={1} title="What jobs?">
        <Label htmlFor="all-keywords">Job titles or skills</Label>
        <TagInput
          id="all-keywords"
          mode="keyword"
          value={f.keywords}
          onChange={(keywords) => patch({ keywords })}
          disabled={running}
          suggestions={SUGGESTED}
          placeholder="python developer, react"
          describedBy="all-keywords-help"
        />
        <Help id="all-keywords-help">
          Used on every site. LinkedIn searches them as hashtags
          {f.keywords.length ? <> ({f.keywords.slice(0, 3).map(asHashtag).join(", ")}{f.keywords.length > 3 ? ", …" : ""})</> : null}.
        </Help>
      </Step>

      <Step n={2} title="Which sites, in order?">
        <ul aria-label="Sites to search, in order" className="divide-y divide-line rounded-md border border-line">
          {CHAIN.map((c, i) => (
            <li key={c.site}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-zinc-50">
                <input type="checkbox" checked={f.sites.includes(c.site)} disabled={running} onChange={() => toggleSite(c.site)}
                  className="h-4 w-4 accent-brand-700" />
                <span className="w-5 text-[13px] tabular-nums text-zinc-500">{i + 1}.</span>
                <span className="text-sm font-medium text-ink">{c.name}</span>
                {c.note && <span className="hidden text-[13px] text-zinc-500 sm:inline">{c.note}</span>}
                <span className="ml-auto">{status(c)}</span>
              </label>
            </li>
          ))}
        </ul>
        <Help>
          Each site gets the number still missing; the search stops as soon as your target is reached. Sites that can&apos;t run
          (no account, blocked) are skipped. <Link href="/settings#linkedin" className="font-medium text-brand-700 hover:underline">Manage accounts</Link>
        </Help>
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
              <span className="block text-[13px] leading-5 text-zinc-600">Recommended. Naukri blocks hidden browsers, and you can pass any security check.</span>
            </span>
          </label>
        }
      />

      <Step n={4} title="How many contacts?">
        <LimitField value={f.limit} onChange={(limit) => patch({ limit })} disabled={running}
          help="Contacts with an email or phone, counted across all sites (up to 100)." />
      </Step>

      <StartStop running={running} starting={starting} stopping={stopping} blocker={blocker} onStart={() => onStart(f)} onStop={onStop} />
    </div>
  );
}
