// Turning typed or pasted text into hashtags / keywords for the tag inputs.
//
// Pasting is the common case: a row of hashtags copied from a LinkedIn post ("#hiring #python"), the
// whole post ("We're #hiring a #python developer…"), LinkedIn's copied text ("hashtag#hiring"), a
// comma or line separated list, or chips copied from this app (with their "×").

export type TagMode = "hashtag" | "keyword";

const CHIP_X = /[×✕✖✗]/g;
// "#python", "hashtag#python" (LinkedIn's copied text), "＃python" (full-width), "#नौकरी" (\p{M}: vowel signs)
const HASHTAG = /(?:hashtag)?[#＃]([\p{L}\p{N}_][\p{L}\p{M}\p{N}_.+-]*)/giu;

/** "#Node.js," -> "#nodejs": LinkedIn hashtags are letters, digits and underscores only. */
export function cleanHashtag(raw: string): string {
  const body = raw.replace(CHIP_X, "").replace(/^(?:hashtag)?[#＃]+/i, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}_]/gu, "");
  return body ? `#${body}` : "";
}

/** "  Machine   Learning, " -> "machine learning" */
export function cleanKeyword(raw: string): string {
  return raw.replace(CHIP_X, " ").replace(/^(?:hashtag)?[#＃]+/i, "").replace(/\s+/g, " ").trim().replace(/^[,;.]+|[,;.]+$/g, "").toLowerCase();
}

// Compound words like "FullStackDeveloper", "NodeJS", "MySQL", "APIIntegration" (uppercase after char 0).
const COMPOUND_TAG = /^.[\p{L}\p{N}_]*\p{Lu}/u;

function shouldSplitSpacesInKeywordMode(text: string): boolean {
  const words = text.trim().split(/\s+/);
  if (words.length < 2) return false;
  const compounds = words.filter((w) => COMPOUND_TAG.test(w)).length;
  // "FullStackDeveloper MERNStackDeveloper" or a long list of space-separated tags
  if (compounds === words.length) return true;
  if (words.length >= 3 && compounds >= Math.ceil(words.length * 0.6)) return true;
  if (words.length >= 6) return true;
  return false;
}

/**
 * The tags in `text`, deduplicated, in order.
 * - Text that contains hashtags (a pasted post): only the hashtags are taken, the other words are ignored.
 * - Otherwise hashtag mode splits on spaces, commas and new lines; keyword mode on commas, new lines and tabs,
 *   so "machine learning" stays one keyword (unless the pasted text is a space-separated list of compound/many tags).
 */
export function parseTags(text: string, mode: TagMode): string[] {
  const tagged = [...text.replace(CHIP_X, " ").matchAll(HASHTAG)].map((m) => m[1]);
  let parts: string[];
  if (tagged.length) {
    parts = tagged;
  } else if (mode === "hashtag") {
    parts = text.split(/[\s,;|]+/);
  } else if (!/[,;\n\t|]/.test(text) && shouldSplitSpacesInKeywordMode(text)) {
    parts = text.trim().split(/\s+/);
  } else {
    parts = text.split(/[,;\n\t|]+/); // \t: a row of cells copied from Excel / Sheets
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
