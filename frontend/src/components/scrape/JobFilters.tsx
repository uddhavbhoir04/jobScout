"use client";

import { ChevronDown, Play, Square } from "lucide-react";
import type { ReactNode } from "react";
import { Button, ChoiceChips, cn, Help, Input, Label, Spinner } from "../ui";

// Form parts shared by the LinkedIn and Telegram search forms.
// Filter rules (the backend enforces them too): a post's experience may not go above the max; with a location set,
// the post must mention one of them, unless it's remote and you're looking for remote work (Remote selected, or no
// work type selected): hybrid / on-site jobs always have to be in one of your locations. Posts that don't mention
// experience or work type are kept.

export type WorkType = "remote" | "hybrid" | "on-site";

export type JobFilterValues = {
  expMin: string; // "" = no minimum
  expMax: string; // "" = no maximum
  location: string; // comma-separated, any one matches; "" = anywhere
  workTypes: WorkType[]; // empty = any
};

export const DEFAULT_JOB_FILTERS: JobFilterValues = { expMin: "", expMax: "", location: "", workTypes: [] };

const WORK_TYPES: { value: WorkType; label: string }[] = [
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "on-site", label: "On-site" },
];

export const PRESET_LABELS: Record<string, string> = {
  today: "Last 24 hours",
  yesterday: "Yesterday",
  "day-before-yesterday": "Day before",
  "last-3d": "Last 3 days",
  "last-7d": "Last 7 days",
  "last-30d": "Last 30 days",
  custom: "Pick dates",
};

const years = (v: string) => (v === "" ? null : Number(v));

export function experienceInvalid(f: JobFilterValues) {
  const lo = years(f.expMin);
  const hi = years(f.expMax);
  return lo !== null && hi !== null && lo > hi;
}

/** How many optional filters are switched on (shown on the collapsed "More filters" row). */
export function activeFilterCount(f: JobFilterValues) {
  return [f.expMin || f.expMax, f.location.trim(), f.workTypes.length].filter(Boolean).length;
}

/** The request-body fields the backend's ScrapeIn expects. */
export function jobFilterParams(f: JobFilterValues) {
  return {
    exp_min: years(f.expMin),
    exp_max: years(f.expMax),
    location: f.location.trim() || null,
    work_types: f.workTypes,
  };
}

/** Numbered form section: "1  What to look for". */
export function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 flex items-center gap-2.5 text-[15px] font-semibold text-ink">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-zinc-100 text-xs font-semibold tabular-nums text-zinc-700" aria-hidden>
          {n}
        </span>
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

type DateValues = { datePreset: string; dateFrom: string; dateTo: string };

export function DateField({ value, onChange, disabled }: { value: DateValues; onChange: (p: Partial<DateValues>) => void; disabled?: boolean }) {
  const missingFrom = value.datePreset === "custom" && !value.dateFrom;
  return (
    <div>
      <ChoiceChips
        label="Date posted"
        options={Object.entries(PRESET_LABELS).map(([v, l]) => ({ value: v, label: l }))}
        isOn={(v) => value.datePreset === v}
        onPick={(v) => onChange({ datePreset: v })}
        disabled={disabled}
      />
      {value.datePreset === "custom" && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="date-from">From</Label>
            <Input id="date-from" type="date" value={value.dateFrom} disabled={disabled} aria-invalid={missingFrom}
              onChange={(e) => onChange({ dateFrom: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="date-to" hint="Optional">To</Label>
            <Input id="date-to" type="date" value={value.dateTo} disabled={disabled} onChange={(e) => onChange({ dateTo: e.target.value })} />
          </div>
          {missingFrom && <div className="col-span-2 -mt-1"><Help error>Pick a start date.</Help></div>}
        </div>
      )}
    </div>
  );
}

/** Optional filters, folded away until needed. `extra` adds source-specific options. */
export function MoreFilters({
  value,
  onChange,
  disabled,
  extra,
}: {
  value: JobFilterValues;
  onChange: (patch: Partial<JobFilterValues>) => void;
  disabled?: boolean;
  extra?: ReactNode;
}) {
  const count = activeFilterCount(value);
  const toggleType = (t: WorkType) =>
    onChange({ workTypes: value.workTypes.includes(t) ? value.workTypes.filter((x) => x !== t) : [...value.workTypes, t] });

  return (
    <details className="group rounded-md border border-line" open={count > 0 || undefined}>
      <summary className="flex h-11 list-none items-center justify-between gap-3 px-3.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50">
        <span>
          More filters
          <span className="ml-2 font-normal text-zinc-500">{count ? `${count} on` : "experience, location, work type"}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-zinc-500 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-5 border-t border-line px-3.5 py-4">
        <div>
          <Label id="exp-label">Years of experience</Label>
          <div className="flex items-center gap-2" role="group" aria-labelledby="exp-label">
            <Input type="number" inputMode="numeric" min={0} max={50} placeholder="Min" aria-label="Minimum years" value={value.expMin}
              disabled={disabled} aria-invalid={experienceInvalid(value)} onChange={(e) => onChange({ expMin: e.target.value })} className="w-24" />
            <span className="text-sm text-zinc-600">to</span>
            <Input type="number" inputMode="numeric" min={0} max={50} placeholder="Max" aria-label="Maximum years" value={value.expMax}
              disabled={disabled} aria-invalid={experienceInvalid(value)} onChange={(e) => onChange({ expMax: e.target.value })} className="w-24" />
          </div>
          {experienceInvalid(value) ? (
            <Help error>The minimum can&apos;t be more than the maximum.</Help>
          ) : (
            <Help>Skips posts asking for more years than your max. Posts that don&apos;t say are kept.</Help>
          )}
        </div>

        <div>
          <Label htmlFor="location">Location</Label>
          <Input id="location" value={value.location} disabled={disabled} maxLength={200} placeholder="Pune, Bangalore"
            aria-describedby="location-help" onChange={(e) => onChange({ location: e.target.value })} />
          <Help id="location-help">Separate cities with commas. Hybrid and on-site jobs must be in one of these; remote jobs can be anywhere.</Help>
        </div>

        <div>
          <Label id="worktype-label" hint={value.workTypes.length ? undefined : "Any"}>Work type</Label>
          <ChoiceChips label="Work type" options={WORK_TYPES} isOn={(t) => value.workTypes.includes(t)} onPick={toggleType} disabled={disabled} />
          <Help>Pick any. Posts that don&apos;t say are kept.</Help>
        </div>

        {extra}
      </div>
    </details>
  );
}

export function LimitField({
  value,
  onChange,
  disabled,
  max = 100,
  label = "Contacts to collect",
  help = "The search keeps going until it finds this many new contacts (up to 100).",
}: {
  value: number;
  onChange: (n: number) => void;
  disabled?: boolean;
  max?: number;
  label?: string;
  help?: ReactNode;
}) {
  const top = Math.max(1, max);
  const clamp = (n: number) => Math.max(1, Math.min(top, Math.round(n) || 1));
  return (
    <div>
      <div className="flex items-center gap-3">
        <input type="range" min={1} max={top} value={Math.min(value, top)} disabled={disabled} aria-label={label}
          onChange={(e) => onChange(clamp(Number(e.target.value)))} className="h-10 flex-1 accent-brand-700" />
        <Input type="number" inputMode="numeric" min={1} max={top} value={value} disabled={disabled} aria-label={`${label} (number)`}
          onChange={(e) => onChange(clamp(Number(e.target.value)))} className="w-20 text-center tabular-nums" />
      </div>
      <Help>{help}</Help>
    </div>
  );
}

/** The one primary action of the form. When it can't start, say why right under it. */
export function StartStop({
  running,
  starting,
  stopping,
  blocker,
  onStart,
  onStop,
  startLabel = "Start search",
  stopLabel = "Stop search",
}: {
  running: boolean;
  starting: boolean;
  stopping: boolean;
  blocker: string | null;
  onStart: () => void;
  onStop: () => void;
  startLabel?: string;
  stopLabel?: string;
}) {
  return (
    <div className="sticky bottom-0 -mx-5 -mb-5 border-t border-line bg-surface px-5 py-4 sm:static sm:mx-0 sm:mb-0 sm:border-0 sm:p-0">
      {running ? (
        <Button variant="danger" className="w-full" onClick={onStop} disabled={stopping}>
          {stopping ? <Spinner label="Stopping" /> : <Square className="h-4 w-4" aria-hidden />}
          {stopping ? "Stopping after this one" : stopLabel}
        </Button>
      ) : (
        <Button variant="primary" className="w-full" disabled={!!blocker || starting} onClick={onStart} aria-describedby={blocker ? "start-blocker" : undefined}>
          {starting ? <Spinner label="Starting" /> : <Play className="h-4 w-4" aria-hidden />}
          {starting ? "Starting" : startLabel}
        </Button>
      )}
      {!running && blocker && <p id="start-blocker" className={cn("mt-2 text-center text-[13px] text-zinc-600")}>{blocker}</p>}
    </div>
  );
}
