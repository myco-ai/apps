// 稍后读's data. Four collections:
//   articles    one saved link each (what the library lists)
//   texts       the clean saved copy of an article, in parts (kept apart
//               so the library stays light and an agent writing the text
//               never collides with someone's reading progress)
//   highlights  passages people marked, with a colour and a note
//   digests     an agent's "tonight" picks and weekly nudges
// The record id of an article comes from its normalized address, so the
// same link saved twice (from the app, a phone's share sheet, an agent) is
// one entry. See public/agent.md for the schema agents follow.
import { Store, myco, type MycoRecord } from "../_lib/myco";
import { Kit } from "../_lib/appkit";
import { cleanUrl, articleId, splitText } from "./url";
export { cleanUrl, normalizeUrl, articleId, countWords, readingMinutes, splitText, PART_CHARS } from "./url";

export type Status = "inbox" | "later" | "archive";
export type Process = "" | "queued" | "working" | "done" | "failed";
export type Article = {
  url?: string; title?: string; site?: string; author?: string; published?: string; lang?: string; excerpt?: string;
  cover?: string; thumb?: string; icon?: string;
  status?: Status; favorite?: boolean; tags?: string[]; note?: string;
  progress?: number; opened_at?: string | null; read_at?: string | null;
  words?: number; minutes?: number;
  summary?: string; why?: string; suggested_tags?: string[];
  process?: Process; process_note?: string; processed_by?: string; processed_at?: string | null;
  source?: string; added_by?: string; added_at?: string;
};
export type Text = { article?: string; part?: number; content?: string };
export type HighlightColor = "yellow" | "green" | "blue" | "pink" | "purple";
export type Highlight = {
  article?: string; text?: string; color?: HighlightColor; note?: string;
  start?: number; end?: number; prefix?: string; suffix?: string; by?: string; created?: string;
};
export type Digest = { kind?: "daily" | "weekly"; date?: string; items?: { article: string; reason?: string }[]; note?: string; by?: string; created?: string };

type R<T> = T & Record<string, unknown>;
export type ArticleRec = MycoRecord<R<Article>>;
export type HighlightRec = MycoRecord<R<Highlight>>;
export type DigestRec = MycoRecord<R<Digest>>;

/** Texts are big: the library does not wait for them. They load after the
 *  first screen, for full-text search; the reader fetches the one it needs. */
class LazyStore<T extends Record<string, unknown>> extends Store<T> {
  loaded = false;
  onLoaded: (() => void) | null = null;
  async load() {
    void super.load().then(() => { this.loaded = true; this.onLoaded?.(); }, () => undefined);
    return this.rows;
  }
}

export const articles = new Store<R<Article>>("articles");
export const texts = new LazyStore<R<Text>>("texts");
export const highlights = new Store<R<Highlight>>("highlights");
export const digests = new Store<R<Digest>>("digests");
export const kit = new Kit([articles, texts, highlights, digests], { quiet: true });
texts.onLoaded = () => kit.emit();

export const STATUSES: Status[] = ["inbox", "later", "archive"];
export const COLORS: HighlightColor[] = ["yellow", "green", "blue", "pink", "purple"];

export const nowIso = () => new Date().toISOString();
export const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : []);

export function domainOf(url: unknown) {
  try { return new URL(str(url)).hostname.replace(/^www\./, ""); } catch { return ""; }
}
export const siteOf = (a: Article) => str(a.site).trim() || domainOf(a.url);
export const titleOf = (a: Article) => str(a.title).trim() || domainOf(a.url) || str(a.url);

// ---- reading time ----
export const minutesOf = (a: Article) => num(a.minutes) > 0 ? Math.round(num(a.minutes)) : 0;
export type Length = "short" | "medium" | "long";
export const lengthOf = (a: Article): Length | null => {
  const m = minutesOf(a);
  return !m ? null : m < 5 ? "short" : m <= 15 ? "medium" : "long";
};
export type ReadState = "unread" | "reading" | "finished";
export const readStateOf = (a: Article): ReadState => a.read_at || num(a.progress) >= 0.97 ? "finished" : num(a.progress) > 0.02 ? "reading" : "unread";
export const DAY = 86400000;
export const ageDays = (a: Article, now = Date.now()) => {
  const t = Date.parse(str(a.added_at));
  return Number.isFinite(t) ? Math.floor((now - t) / DAY) : 0;
};
/** Waited a month in the inbox or later, never opened past the start. */
export const isStale = (a: Article, now = Date.now()) => a.status !== "archive" && ageDays(a, now) >= 30 && readStateOf(a) === "unread";

// ---- texts ----
export const textIds = (id: string, parts: number) => Array.from({ length: Math.max(1, parts) }, (_, i) => (i ? `${id}.${i + 1}` : id));
/** An article's saved text: from the loaded texts, or asked for part by part. */
export async function loadText(id: string): Promise<string | null> {
  const local = texts.rows.filter((r) => str(r.data.article) === id || r.id === id || r.id.startsWith(id + "."));
  if (texts.loaded) return local.length ? joinParts(local) : null;
  const got: MycoRecord<R<Text>>[] = [];
  for (let i = 1; i < 200; i++) {
    const rid = i === 1 ? id : `${id}.${i}`;
    try { got.push(await myco!.data.get("texts", rid) as MycoRecord<R<Text>>); } catch { break; }
  }
  return got.length ? joinParts(got) : local.length ? joinParts(local) : null;
}
function joinParts(rows: MycoRecord<R<Text>>[]) {
  return rows.slice().sort((a, b) => num(a.data.part, 1) - num(b.data.part, 1)).map((r) => str(r.data.content)).join("\n\n");
}
/** Writes an article's text (replacing what was there), parts and all. */
export async function writeText(id: string, md: string) {
  const parts = splitText(md);
  const old = texts.rows.filter((r) => r.id === id || r.id.startsWith(id + "."));
  await Promise.all(parts.map((content, i) => kit.track(texts.put({ article: id, part: i + 1, content }, textIds(id, parts.length)[i]))));
  const keep = new Set(textIds(id, parts.length));
  for (const r of old) if (!keep.has(r.id)) void kit.track(texts.remove(r.id));
}
export function textOf(id: string) {
  const rows = texts.rows.filter((r) => r.id === id || r.id.startsWith(id + "."));
  return rows.length ? joinParts(rows) : "";
}
/** Markdown to plain words (for search, counting and exports). */
export function plain(md: string) {
  return md.replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ").replace(/[#>*_`~|-]+/g, " ").replace(/\s+/g, " ").trim();
}

// ---- writes ----
export function patch(id: string, p: Partial<Article>) {
  const cur = articles.get(id);
  if (!cur) return;
  void kit.track(articles.put({ ...cur.data, ...p }, id));
}
/** Saves a link: a new entry, or the existing one brought back to the inbox. */
export async function saveLink(raw: string, me: string, extra: Partial<Article> = {}): Promise<{ id: string; existed: boolean } | null> {
  const url = cleanUrl(raw);
  if (!url) return null;
  const id = await articleId(url);
  const cur = articles.get(id);
  if (cur) {
    const next: Partial<Article> = {};
    if (cur.data.status === "archive") next.status = extra.status || "inbox";
    for (const t of list(extra.tags)) if (!list(cur.data.tags).includes(t)) next.tags = [...list(next.tags ?? cur.data.tags), t];
    if (Object.keys(next).length) patch(id, next);
    return { id, existed: true };
  }
  const data: R<Article> = {
    url, title: "", site: "", status: "inbox", favorite: false, tags: [], progress: 0,
    process: "queued", source: "app", added_by: me, added_at: nowIso(), ...extra,
  };
  await kit.track(articles.put(data, id));
  return { id, existed: false };
}
export async function removeArticle(id: string) {
  const a = articles.get(id);
  const hs = highlights.rows.filter((h) => h.data.article === id);
  const ts = texts.rows.filter((r) => r.id === id || r.id.startsWith(id + "."));
  for (const h of hs) void kit.track(highlights.remove(h.id));
  for (const t of ts) void kit.track(texts.remove(t.id));
  await kit.track(articles.remove(id));
  return { article: a, highlights: hs, texts: ts };
}
export function restoreArticle(saved: Awaited<ReturnType<typeof removeArticle>>) {
  if (!saved.article) return;
  void kit.track(articles.put(saved.article.data, saved.article.id));
  for (const t of saved.texts) void kit.track(texts.put(t.data, t.id));
  for (const h of saved.highlights) void kit.track(highlights.put(h.data, h.id));
}
export const allTags = () => {
  const n = new Map<string, number>();
  for (const a of articles.rows) for (const t of list(a.data.tags)) n.set(t, (n.get(t) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
export const highlightsOf = (id: string) => highlights.rows.filter((h) => h.data.article === id).sort((a, b) => num(a.data.start) - num(b.data.start));

// ---- tonight's picks ----
/** The agent's latest daily digest when it is from today (or yesterday
 *  evening), else three picked here: unread, not archived, a mix of a short
 *  one, the oldest waiting, and a favourite or a long read. */
export function tonight(now = new Date()): { ids: string[]; reasons: Record<string, string>; from: DigestRec | null } {
  const live = (id: string) => { const a = articles.get(id); return a && a.data.status !== "archive" && readStateOf(a.data) !== "finished"; };
  const today = now.toISOString().slice(0, 10), yday = new Date(now.getTime() - DAY).toISOString().slice(0, 10);
  const d = digests.rows.filter((r) => r.data.kind === "daily" && [today, yday].includes(str(r.data.date).slice(0, 10)))
    .sort((a, b) => str(b.data.date).localeCompare(str(a.data.date)) || str(b.data.created).localeCompare(str(a.data.created)))[0];
  if (d) {
    const items = (Array.isArray(d.data.items) ? d.data.items : []).filter((x) => x && live(String(x.article)));
    if (items.length) return { ids: items.slice(0, 3).map((x) => String(x.article)), reasons: Object.fromEntries(items.map((x) => [String(x.article), str(x.reason)])), from: d };
  }
  const pool = articles.rows.filter((a) => a.data.status !== "archive" && readStateOf(a.data) !== "finished" && minutesOf(a.data) > 0);
  const picked: string[] = [];
  const take = (xs: ArticleRec[]) => { const x = xs.find((a) => !picked.includes(a.id)); if (x) picked.push(x.id); };
  const byAge = pool.slice().sort((a, b) => str(a.data.added_at).localeCompare(str(b.data.added_at)));
  take(byAge.filter((a) => readStateOf(a.data) === "reading"));
  take(byAge.filter((a) => lengthOf(a.data) === "short"));
  take(byAge);
  take(byAge.filter((a) => a.data.favorite || lengthOf(a.data) !== "short"));
  take(byAge);
  return { ids: picked.slice(0, 3), reasons: {}, from: null };
}
