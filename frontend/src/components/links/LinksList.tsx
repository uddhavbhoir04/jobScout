"use client";

import { Download, ExternalLink, Link2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, linksExcelUrl, timeAgo, type AccountSite, type ApplyType, type JobLink, type Page } from "@/lib/api";
import { Badge, Button, buttonClass, Card, EmptyState, Input, Segmented, Select, type Tone } from "../ui";
import { SITE_NAME } from "./LinksPanel";

export const APPLY_TYPE: Record<ApplyType, { label: string; tone: Tone }> = {
  easy_apply: { label: "Easy Apply", tone: "green" },
  external: { label: "Company site", tone: "blue" },
  unknown: { label: "Apply link not found", tone: "neutral" },
};

type SiteFilter = "all" | AccountSite;
const PAGE = 100;

export function LinksList({ refreshKey, onError }: { refreshKey: number; onError: (m: string) => void }) {
  const [site, setSite] = useState<SiteFilter>("all");
  const [applyType, setApplyType] = useState<"" | ApplyType>("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState(""); // `search`, a moment after typing stops
  const [data, setData] = useState<Page<JobLink> | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = useCallback(
    (offset: number) => {
      const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (site !== "all") sp.set("platform", site);
      if (applyType) sp.set("apply_type", applyType);
      if (q) sp.set("q", q);
      return sp.toString();
    },
    [site, applyType, q],
  );

  const load = useCallback(() => {
    api<Page<JobLink>>(`/api/links?${params(0)}`).then(setData).catch((e) => onError(e.message));
  }, [params, onError]);

  useEffect(load, [load, refreshKey]);

  const more = async () => {
    if (!data) return;
    try {
      const next = await api<Page<JobLink>>(`/api/links?${params(data.items.length)}`);
      setData({ total: next.total, items: [...data.items, ...next.items] });
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const remove = async (link: JobLink) => {
    try {
      await api(`/api/links/${link.id}`, { method: "DELETE" });
      setData((d) => d && { total: d.total - 1, items: d.items.filter((x) => x.id !== link.id) });
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const exportUrl = linksExcelUrl({ platform: site === "all" ? undefined : site, applyType: applyType || undefined, q });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<SiteFilter>
          label="Which site"
          value={site}
          onChange={setSite}
          options={[
            { value: "all", label: "All" },
            { value: "linkedin", label: "LinkedIn" },
            { value: "naukri", label: "Naukri" },
            { value: "indeed", label: "Indeed" },
          ]}
        />
        <Select aria-label="How to apply" value={applyType} onChange={(e) => setApplyType(e.target.value as "" | ApplyType)} className="w-auto">
          <option value="">Any way to apply</option>
          <option value="external">Company site</option>
          <option value="easy_apply">Easy Apply</option>
          <option value="unknown">Apply link not found</option>
        </Select>
        <Input type="search" aria-label="Search job links" placeholder="Search title, company, place" value={search}
          onChange={(e) => setSearch(e.target.value)} className="w-full sm:w-64" />
        <a href={exportUrl} className={buttonClass("secondary", "md") + " sm:ml-auto"} aria-disabled={!data?.total}>
          <Download className="h-4 w-4" aria-hidden /> Export to Excel{data ? ` (${data.total})` : ""}
        </a>
      </div>

      <Card className="divide-y divide-line">
        {data === null && <p className="px-5 py-10 text-center text-sm text-zinc-500">Loading…</p>}
        {data && data.items.length === 0 && (
          <EmptyState icon={Link2} title={site === "all" && !applyType && !q ? "No job links yet" : "Nothing matches these filters"}>
            Jobs found by a Job links search show up here, with where to apply.
          </EmptyState>
        )}
        {data?.items.map((j) => (
          <article key={j.id} className="px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Badge dot={false}>{SITE_NAME[j.platform] ?? j.platform}</Badge>
              <Badge tone={APPLY_TYPE[j.apply_type]?.tone ?? "neutral"}>{APPLY_TYPE[j.apply_type]?.label ?? j.apply_type}</Badge>
              <span className="text-sm font-medium text-ink">{j.title || "Job"}</span>
              <span className="text-sm text-zinc-500">{[j.company, j.location, j.experience, j.work_mode].filter(Boolean).join(" · ")}</span>
              <span className="ml-auto text-xs text-zinc-500">{j.posted_at ? `posted ${timeAgo(j.posted_at)}` : `saved ${timeAgo(j.created_at)}`}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {j.apply_url && (
                <a href={j.apply_url} target="_blank" rel="noreferrer" className={buttonClass("primary", "sm")}>
                  Apply on company site <ExternalLink className="h-3.5 w-3.5" aria-label="(opens in a new tab)" />
                </a>
              )}
              {j.job_url && (
                <a href={j.job_url} target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}>
                  Open on {SITE_NAME[j.platform] ?? j.platform} <ExternalLink className="h-3.5 w-3.5" aria-label="(opens in a new tab)" />
                </a>
              )}
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => remove(j)} aria-label={`Remove ${j.title || "job"}`}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
              </Button>
            </div>
          </article>
        ))}
        {data && data.total > data.items.length && (
          <div className="flex items-center justify-between px-5 py-2.5 text-xs text-zinc-500">
            Showing {data.items.length} of {data.total}
            <Button size="sm" variant="ghost" onClick={more}>Show more</Button>
          </div>
        )}
      </Card>
    </div>
  );
}
