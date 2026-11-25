"use client";

import { Plus, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { cn } from "../ui";

function normalise(raw: string, mode: "hashtag" | "keyword"): string[] {
  // hashtags: split on spaces/commas and add "#"; keywords: split on commas only, so "machine learning" stays one
  const parts = mode === "hashtag" ? raw.split(/[\s,]+/) : raw.split(/[,\n]+/);
  return parts
    // "×" / "✕": the remove buttons of chips copied from elsewhere (or from this box) come along when pasted
    .map((t) => t.replace(/[×✕✖✗]/g, " ").trim().replace(/^#+/, "").replace(/\s+/g, " ").toLowerCase())
    .filter(Boolean)
    .map((t) => (mode === "hashtag" ? `#${t}` : t));
}

export function TagInput({
  id,
  value,
  onChange,
  disabled,
  suggestions = [],
  placeholder,
  mode = "hashtag",
  describedBy,
}: {
  id: string;
  value: string[];
  onChange: (tags: string[]) => void;
  disabled?: boolean;
  suggestions?: string[];
  placeholder: string;
  mode?: "hashtag" | "keyword";
  describedBy?: string;
}) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const next = [...value];
    for (const t of normalise(raw, mode)) if (!next.includes(t)) next.push(t);
    onChange(next);
    setDraft("");
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || (e.key === " " && mode === "hashtag")) {
      e.preventDefault();
      if (draft.trim()) add(draft);
    } else if (e.key === "Backspace" && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const unused = suggestions.filter((s) => !value.includes(s));

  return (
    <div>
      <div
        className={cn(
          "flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-zinc-300 bg-surface px-2 py-1.5 transition-colors hover:border-zinc-400",
          "focus-within:border-brand-600 focus-within:ring-3 focus-within:ring-brand-100",
          disabled && "bg-zinc-50",
        )}
      >
        {value.map((tag) => (
          <span key={tag} className="inline-flex h-7 items-center gap-1 rounded bg-zinc-100 pl-2.5 pr-1 text-[13px] text-zinc-800 ring-1 ring-inset ring-zinc-200">
            {tag}
            {!disabled && (
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                onClick={() => onChange(value.filter((t) => t !== tag))}
                className="grid h-6 w-6 place-items-center rounded text-zinc-500 hover:bg-zinc-200 hover:text-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </span>
        ))}
        <input
          id={id}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => draft.trim() && add(draft)}
          onPaste={(e) => {
            e.preventDefault();
            add(e.clipboardData.getData("text"));
          }}
          placeholder={value.length ? "Add another" : placeholder}
          aria-describedby={describedBy}
          enterKeyHint="done"
          className="h-7 min-w-28 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-zinc-400"
        />
      </div>
      {!disabled && unused.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[13px] text-zinc-600">Try:</span>
          {unused.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => add(s)}
              aria-label={`Add ${s}`}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-zinc-300 px-2.5 text-[13px] text-zinc-700 hover:border-brand-600 hover:text-brand-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
