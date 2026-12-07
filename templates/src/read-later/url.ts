// Pure helpers shared by the page, its tests and the agent tools: what
// makes two saved addresses the same entry, reading time, and splitting a
// long text into records.
/** At most this much markdown in one texts record (a record holds 64 KB). */
export const PART_CHARS = 24000;

// ---- addresses ----
const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|spm|_hsenc|_hsmktg|ref_src)$/i;
/** The address as given, made absolute (https:// when it has no scheme); null when it is not a web address. */
export function cleanUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (/^(mailto|javascript|data|tel|sms|file|about|blob|ftp|chrome|edge|vbscript):/i.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.href;
  } catch { return null; }
}
/** The address's identity: what makes two saves the same entry.
 *  "https://www.Example.com/a/b/?utm_source=x&b=2&a=1#top" → "example.com/a/b?a=1&b=2" */
export function normalizeUrl(raw: string): string {
  const href = cleanUrl(raw);
  if (!href) return raw.trim();
  const u = new URL(href);
  const host = u.hostname.toLowerCase().replace(/^www\./, "") + (u.port && !["80", "443"].includes(u.port) ? ":" + u.port : "");
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  let path = u.pathname || "/";
  if (path.length > 1) path = path.replace(/\/+$/, "") || "/";
  const q = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return host + (path === "/" ? "" : path) + (q ? "?" + q : "");
}
/** "rl-" and the first 10 hex characters of SHA-1 of the normalized address. */
export async function articleId(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizeUrl(raw));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return "rl-" + [...hash.slice(0, 5)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** Words in a text: Latin words, plus each CJK character counted as one. */
export function countWords(text: string) {
  const cjk = (text.match(/[㐀-鿿豈-﫿぀-ヿ가-힯]/g) || []).length;
  const latin = (text.replace(/[㐀-鿿豈-﫿぀-ヿ가-힯]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  return { cjk, latin, words: latin + cjk };
}
/** Minutes to read: 230 English words or 400 CJK characters a minute. */
export function readingMinutes(text: string) {
  const { cjk, latin } = countWords(text);
  return Math.max(1, Math.round(latin / 230 + cjk / 400));
}
/** Split markdown into parts at paragraph breaks, each at most PART_CHARS. */
export function splitText(md: string, max = PART_CHARS): string[] {
  const out: string[] = [];
  let cur = "";
  for (const para of md.split(/\n{2,}/)) {
    const add = (cur ? "\n\n" : "") + para;
    if (cur && cur.length + add.length > max) { out.push(cur); cur = para; } else cur += add;
    while (cur.length > max) { out.push(cur.slice(0, max)); cur = cur.slice(max); }
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

// ---- highlights ----
const WORD = /[A-Za-z0-9\u00C0-\u024F'’_-]/;
/** A selection that starts or ends inside a word takes the whole word
 *  (Latin scripts; CJK characters are words of their own). */
export function snapToWords(full: string, s: number, e: number): [number, number] {
  if (e <= s) return [s, e];
  if (WORD.test(full[s] || "") ) while (s > 0 && WORD.test(full[s - 1])) s--;
  if (WORD.test(full[e - 1] || "")) while (e < full.length && WORD.test(full[e])) e++;
  while (e > s && /['’_-]/.test(full[e - 1])) e--;
  return [s, e];
}

