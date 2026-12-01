"use client";

import { Check, Copy, Plus, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { formatTags, parseTags } from "@/lib/tags";
import { cn } from "../ui";

/** Searches take at most 30 keywords (the backend's limit). */
export const MAX_KEYWORDS = 30;

export function TagInput({
  id,
  value,
  onChange,
  disabled,
  suggestions = [],
  placeholder,
  mode = "hashtag",
  describedBy,
  max = mode === "keyword" ? MAX_KEYWORDS : undefined,
  exclude = [],
  excludeNote,
}: {
  id: string;
  value: string[];
  onChange: (tags: string[]) => void;
  disabled?: boolean;
  suggestions?: string[];
  placeholder: string;
  mode?: "hashtag" | "keyword";
  describedBy?: string;
  /** At most this many tags (the API's limit). */
  max?: number;
  /** Tags that can't be added (e.g. #hiring, which a search adds itself); `excludeNote` says why. */
  exclude?: string[];
  excludeNote?: string;
}) {
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noun = mode === "hashtag" ? "hashtag" : "keyword";

  const say = (text: string) => {
    setNote(text);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 4000);
  };

  /** Add the tags found in `raw` and say what happened (always when pasting; typing only when something was left out). */
  const add = (raw: string, pasted = false) => {
    const next = [...value];
    let added = 0;
    let dupes = 0;
    let over = 0;
    let excluded = 0;
    for (const t of parseTags(raw, mode)) {
      if (exclude.includes(t)) excluded++;
      else if (next.includes(t)) dupes++;
      else if (max !== undefined && next.length >= max) over++;
      else {
        next.push(t);
        added++;
      }
    }
    if (added) onChange(next);
    setDraft("");
    const parts = [
      added ? `Added ${added} ${noun}${added === 1 ? "" : "s"}` : "",
      dupes ? `${dupes} already there` : "",
      over ? `${over} left out: the limit is ${max} ${noun}s` : "",
      excluded ? excludeNote ?? `${excluded} not allowed here` : "",
    ].filter(Boolean);
    if (pasted && parts.length === 0) say(`No ${noun}s found in what you pasted.`);
    else if (pasted || over || excluded) say(parts.join(", ") + ".");
  };

  const paste = (text: string) => add(`${draft} ${text}`, true);

  const copyAll = () => {
    navigator.clipboard?.writeText(formatTags(value, mode)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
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
            const text = e.clipboardData.getData("text");
            // a single word typed by paste stays in the box like typing; anything bigger becomes tags now
            if (!/[#＃,;\n|×]|\s\S/.test(text.trim())) return;
            e.preventDefault();
            paste(text);
          }}
          placeholder={value.length ? "Add another, or paste a list" : placeholder}
          aria-describedby={describedBy}
          enterKeyHint="done"
          className="h-7 min-w-28 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-zinc-400"
        />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-[13px] text-zinc-600">{note}</p>
        {value.length > 1 && (
          <button
            type="button"
            onClick={copyAll}
            className="inline-flex h-7 items-center gap-1 rounded px-1.5 text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-ink"
            aria-label={copied ? `${noun}s copied` : `Copy all ${noun}s`}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-brand-700" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            {copied ? "Copied" : "Copy all"}
          </button>
        )}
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
