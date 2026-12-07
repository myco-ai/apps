// Bringing links in (a browser's bookmarks export, a CSV, a list of
// addresses, this app's own JSON) and taking everything out (JSON, Markdown,
// CSV; highlights as Markdown).
import { t as uiText, language } from "../_lib/i18n";
/** The app's own name (not the "later" list). */
export const appName = () => (language() === "en" ? "Read later" : "稍后读");
import {
  articles, cleanUrl, highlights, highlightsOf, list, minutesOf, num, siteOf, str, textOf, titleOf,
  type Article, type ArticleRec, type Highlight, type Status,
} from "./model";

export type Incoming = { url: string; title?: string; tags?: string[]; added_at?: string; status?: Status; favorite?: boolean; note?: string; article?: Partial<Article>; text?: string; highlights?: Highlight[] };

/** Netscape bookmark files (every browser exports these): links with their
 *  folders as tags and ADD_DATE as when they were saved. */
export function parseBookmarks(html: string): Incoming[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out: Incoming[] = [];
  const folderOf = (a: Element) => {
    const tags: string[] = [];
    let dl = a.closest("dl");
    while (dl) {
      const h = dl.previousElementSibling?.tagName === "H3" ? dl.previousElementSibling : dl.parentElement?.querySelector(":scope > h3");
      const name = h?.textContent?.trim();
      if (name && !/^(bookmarks( bar| toolbar| menu)?|书签栏|书签|收藏夹栏|other bookmarks|其他书签)$/i.test(name)) tags.unshift(name);
      dl = dl.parentElement?.closest("dl") || null;
    }
    return tags;
  };
  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    const url = cleanUrl(a.getAttribute("href") || "");
    if (!url) continue;
    const added = Number(a.getAttribute("add_date") || 0);
    const tagAttr = (a.getAttribute("tags") || "").split(",").map((s) => s.trim()).filter(Boolean);
    out.push({
      url, title: a.textContent?.trim() || "", tags: [...new Set([...folderOf(a), ...tagAttr])],
      added_at: added > 0 ? new Date(added * (added > 1e11 ? 1 : 1000)).toISOString() : undefined,
      note: a.parentElement?.nextElementSibling?.tagName === "DD" ? a.parentElement.nextElementSibling.textContent?.trim() : undefined,
    });
  }
  return out;
}

/** CSV with a header: url (or link/address/href/网址/链接), title, tags
 *  (separated by , ; or |), status/folder, favorite/starred, added/time, note. */
export function parseCsv(text: string): Incoming[] {
  const rows = csvRows(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iu = col("url", "link", "address", "href", "网址", "链接", "地址");
  if (iu < 0) return parseUrls(text);
  const it = col("title", "name", "标题"), itag = col("tags", "tag", "labels", "标签"), is = col("status", "folder", "state", "状态", "文件夹");
  const ifav = col("favorite", "favourite", "starred", "star", "收藏"), ia = col("added", "added_at", "time_added", "created", "date", "time", "添加时间"), inote = col("note", "notes", "备注");
  const out: Incoming[] = [];
  for (const r of rows.slice(1)) {
    const url = cleanUrl(r[iu] || "");
    if (!url) continue;
    const st = (r[is] || "").trim().toLowerCase();
    const t = (r[ia] || "").trim();
    const time = /^\d{9,13}$/.test(t) ? new Date(Number(t) * (t.length > 11 ? 1 : 1000)) : new Date(t);
    out.push({
      url, title: (r[it] || "").trim(),
      tags: (r[itag] || "").split(/[,;|]/).map((s) => s.trim()).filter(Boolean),
      status: /archiv|read|归档|已读/.test(st) ? "archive" : /later|稍后/.test(st) ? "later" : undefined,
      favorite: /^(1|true|yes|y|★|是)$/i.test((r[ifav] || "").trim()) || undefined,
      added_at: t && Number.isFinite(time.getTime()) ? time.toISOString() : undefined,
      note: (r[inote] || "").trim() || undefined,
    });
  }
  return out;
}
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
/** Any text: every web address in it. */
export function parseUrls(text: string): Incoming[] {
  const seen = new Set<string>();
  const out: Incoming[] = [];
  for (const m of text.match(/(?:https?:\/\/|www\.)[^\s<>"'，。、）)]+/gi) || []) {
    const url = cleanUrl(m.replace(/[.,;:!?]+$/, ""));
    if (url && !seen.has(url)) { seen.add(url); out.push({ url }); }
  }
  return out;
}
/** This app's own export. */
export function parseJson(text: string): Incoming[] {
  const v = JSON.parse(text) as { articles?: unknown[] } | unknown[];
  const items = Array.isArray(v) ? v : Array.isArray(v.articles) ? v.articles : [];
  const out: Incoming[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const url = cleanUrl(str(r.url));
    if (!url) continue;
    const { text: body, highlights: hs, id: _id, ...rest } = r;
    out.push({ url, article: rest as Partial<Article>, text: str(body) || undefined, highlights: Array.isArray(hs) ? hs as Highlight[] : undefined });
  }
  return out;
}
export function parseImport(name: string, text: string): Incoming[] {
  const n = name.toLowerCase();
  if (n.endsWith(".json")) return parseJson(text);
  if (n.endsWith(".csv")) return parseCsv(text);
  if (n.endsWith(".html") || n.endsWith(".htm") || /<!DOCTYPE NETSCAPE-Bookmark/i.test(text)) return parseBookmarks(text);
  return parseUrls(text);
}

// ---- exports ----
const date = (s: unknown) => str(s).slice(0, 10);
export function exportJson(rows: ArticleRec[]) {
  return JSON.stringify({
    app: "myco/read-later", exported_at: new Date().toISOString(),
    articles: rows.map((a) => ({ id: a.id, ...a.data, text: textOf(a.id) || undefined, highlights: highlightsOf(a.id).map((h) => h.data) })),
  }, null, 2);
}
const csvCell = (v: unknown) => { const s = Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function exportCsv(rows: ArticleRec[]) {
  const head = ["url", "title", "site", "author", "status", "favorite", "tags", "minutes", "progress", "added_at", "read_at", "summary", "note", "highlights"];
  const lines = [head.join(",")];
  for (const a of rows) {
    const d = a.data;
    lines.push([d.url, titleOf(d), siteOf(d), d.author, d.status, d.favorite ? "true" : "false", list(d.tags), minutesOf(d) || "", Math.round(num(d.progress) * 100) + "%", d.added_at, d.read_at || "", d.summary, d.note, highlightsOf(a.id).length].map(csvCell).join(","));
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}
const STATUS_TEXT = (s: unknown) => s === "archive" ? uiText("归档") : s === "later" ? uiText("稍后读") : uiText("收件箱");
/** Markdown: one section an article, its summary and highlights; full text when asked. */
export function exportMarkdown(rows: ArticleRec[], withText = false) {
  const out: string[] = [`# ${appName()}`, "", `${uiText("导出于 {0}，共 {1} 篇", new Date().toISOString().slice(0, 10), rows.length)}`, ""];
  for (const a of rows) {
    const d = a.data;
    out.push(`## [${titleOf(d).replace(/[[\]]/g, "")}](${str(d.url)})`, "");
    const facts = [siteOf(d), str(d.author), minutesOf(d) ? uiText("{0} 分钟", minutesOf(d)) : "", STATUS_TEXT(d.status), d.favorite ? "★" : "", date(d.added_at)].filter(Boolean);
    out.push(facts.join(" · "), "");
    if (list(d.tags).length) out.push(list(d.tags).map((t) => `#${t.replace(/\s+/g, "-")}`).join(" "), "");
    if (str(d.summary)) out.push(str(d.summary), "");
    if (str(d.why)) out.push(`> ${str(d.why)}`, "");
    if (str(d.note)) out.push(`${uiText("备注")}: ${str(d.note)}`, "");
    const hs = highlightsOf(a.id);
    if (hs.length) out.push(...highlightLines(hs.map((h) => h.data)), "");
    if (withText && textOf(a.id)) out.push("---", "", textOf(a.id), "");
  }
  return out.join("\n");
}
function highlightLines(hs: Highlight[]) {
  const out: string[] = [];
  for (const h of hs) {
    out.push(`> ${str(h.text).replace(/\n+/g, " ")}`);
    if (str(h.note)) out.push("", `${str(h.note)}`);
    out.push("");
  }
  return out;
}
/** One article's highlights and notes, ready to paste anywhere. */
export function highlightsMarkdown(id: string) {
  const a = articles.get(id);
  if (!a) return "";
  const d = a.data;
  return [`# ${titleOf(d)}`, "", `${siteOf(d)}${str(d.author) ? " · " + str(d.author) : ""} · ${str(d.url)}`, "", ...highlightLines(highlightsOf(id).map((h) => h.data))].join("\n").trim() + "\n";
}
/** Every highlight, grouped by article. */
export function allHighlightsMarkdown() {
  const ids = [...new Set(highlights.rows.map((h) => str(h.data.article)))].filter((id) => articles.get(id));
  return [`# ${uiText("划线与笔记")}`, "", ...ids.map((id) => highlightsMarkdown(id).replace(/^# /, "## "))].join("\n");
}
export const stamp = () => new Date().toISOString().slice(0, 10);
