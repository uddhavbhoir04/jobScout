// Turning typed or pasted text into hashtags / keywords for the tag inputs.
//
// Pasting is the common case: a row of hashtags copied from a LinkedIn post ("#hiring #python"), the
// whole post ("We're #hiring a #python developer…"), LinkedIn's copied text ("hashtag#hiring"), a
// comma or line separated list, or chips copied from this app (with their "×").

export type TagMode = "hashtag" | "keyword";

const CHIP_X = /[×✕✖✗]/g;
// "#python", "hashtag#python" (LinkedIn's copied text), "＃python" (full-width)
const HASHTAG = /(?:hashtag)?[#＃]([\p{L}\p{N}_][\p{L}\p{N}_.+-]*)/giu;

/** "#Node.js," -> "#nodejs": LinkedIn hashtags are letters, digits and underscores only. */
export function cleanHashtag(raw: string): string {
  const body = raw.replace(CHIP_X, "").replace(/^(?:hashtag)?[#＃]+/i, "").toLowerCase().replace(/[^\p{L}\p{N}_]/gu, "");
  return body ? `#${body}` : "";
}

/** "  Machine   Learning, " -> "machine learning" */
export function cleanKeyword(raw: string): string {
  return raw.replace(CHIP_X, " ").replace(/^(?:hashtag)?[#＃]+/i, "").replace(/\s+/g, " ").trim().replace(/^[,;.]+|[,;.]+$/g, "").toLowerCase();
}

/**
 * The tags in `text`, deduplicated, in order.
 * - Text that contains hashtags (a pasted post): only the hashtags are taken, the other words are ignored.
 * - Otherwise hashtag mode splits on spaces, commas and new lines; keyword mode on commas and new lines,
 *   so "machine learning" stays one keyword.
 */
export function parseTags(text: string, mode: TagMode): string[] {
  const tagged = [...text.replace(CHIP_X, " ").matchAll(HASHTAG)].map((m) => m[1]);
  let parts: string[];
  if (tagged.length) {
    parts = tagged;
  } else {
    parts = mode === "hashtag" ? text.split(/[\s,;|]+/) : text.split(/[,;\n|]+/);
  }
  const out: string[] = [];
  for (const p of parts) {
    const t = mode === "hashtag" ? cleanHashtag(p) : cleanKeyword(p);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Tags as text to copy: "#python #react" or "python developer, react". */
export function formatTags(tags: string[], mode: TagMode): string {
  return mode === "hashtag" ? tags.join(" ") : tags.join(", ");
}
