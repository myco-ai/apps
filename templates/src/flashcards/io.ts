import { LIMITS, cleanPersonal, type Card, type CardRow, type Deck, type DeckRow, type Personal } from "./domain";

export type Incoming = { id?: string; deck: string; card: Card };
export type Mapping = { front: number; back: number; phonetic: number; example: number; tags: number; source: number; deck: number; language: number; kind: number };
export type TextImport = { headers: string[]; rows: string[][]; separator: string; html: boolean; deck: string; tags: string[]; mapping: Mapping; warnings: string[] };
export type Backup = { format: "myco-flashcards"; version: 1; decks: DeckRow[]; cards: CardRow[]; personal?: Personal };
const text = (v: unknown) => typeof v === "string" ? v.trim().replace(/\r\n?/g, "\n") : "";
export const tagsOf = (s: unknown) => {
  const tags = [...new Set((Array.isArray(s) ? s.filter(v => typeof v === "string") : text(s).split(/[,，\s]+/)).map(v => v.trim()).filter(Boolean))];
  if (tags.length > 20 || tags.some(tag => tag.length > 40)) throw Error("card_too_long");
  return tags;
};
export function cleanCard(raw: unknown, deck = ""): Card {
  if (!raw || typeof raw !== "object") throw Error("invalid_card");
  const c = raw as Record<string, unknown>;
  if (c.kind !== "word" && c.kind !== "question") throw Error("invalid_card");
  const out: Card = { deck: deck || text(c.deck), kind: c.kind === "word" ? "word" : "question", front: text(c.front), back: text(c.back), phonetic: text(c.phonetic), example: text(c.example), source: text(c.source), tags: tagsOf(c.tags), language: text(c.language) || "en-US", suspended: c.suspended === true };
  if (!out.front || !out.back) throw Error("empty_card");
  if (out.front.length > LIMITS.front || out.back.length > LIMITS.back || out.example!.length > LIMITS.example || out.source!.length > LIMITS.source || out.phonetic!.length > 400 || !/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(out.language!)) throw Error("card_too_long");
  if (new TextEncoder().encode(JSON.stringify(out)).length > 60000) throw Error("card_too_long");
  return out;
}

/** RFC-style quoted fields, including embedded separators and newlines. */
export function parseDelimited(input: string, separator: string, comments = false): string[][] {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false, closed = false;
  const s = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const put = () => { row.push(field); field = ""; closed = false; };
  const end = () => { put(); if (row.some(v => v.trim())) rows.push(row); row = []; if (rows.length > LIMITS.cards + 1) throw Error("too_many_cards"); };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (comments && !quoted && !closed && row.length === 0 && field === "" && c === "#") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else { quoted = false; closed = true; } }
      else field += c;
    } else if (c === separator) put();
    else if (c === "\n") end();
    else if (c === '"' && field === "" && !closed) quoted = true;
    else if (closed && c.trim()) throw Error("invalid_quotes");
    else if (!closed) field += c;
  }
  if (quoted) throw Error("invalid_quotes");
  if (field || row.length) end();
  return rows;
}
const aliases: Record<keyof Mapping, string[]> = {
  front: ["front", "word", "term", "question", "expression", "单词", "词", "正面", "问题"],
  back: ["back", "meaning", "definition", "answer", "释义", "含义", "背面", "答案"],
  phonetic: ["phonetic", "ipa", "音标"], example: ["example", "sentence", "例句"],
  tags: ["tags", "tag", "标签"], source: ["source", "来源"], deck: ["deck", "deckname", "卡组", "词表"],
  language: ["language", "lang", "朗读语言"], kind: ["kind", "type", "类型"],
};
export function guessMapping(headers: string[]): Mapping {
  const normalized = headers.map(h => h.trim().toLowerCase().replace(/[ _-]/g, ""));
  const out = {} as Mapping;
  for (const key of Object.keys(aliases) as (keyof Mapping)[]) out[key] = normalized.findIndex(h => aliases[key].includes(h));
  return out;
}

/** Only text content is imported. HTML, scripts and media never execute. */
export function plainField(value: string, html: boolean): string {
  let s = value.replace(/\[sound:[^\]]*\]/gi, "");
  if (html) s = s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "").replace(/<br\s*\/?>|<\/p\s*>|<\/div\s*>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[\da-f]+|\d+);/gi, v => {
      const named: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " " };
      if (named[v.toLowerCase()]) return named[v.toLowerCase()];
      const n = v.toLowerCase().startsWith("&#x") ? parseInt(v.slice(3, -1), 16) : Number(v.slice(2, -1));
      return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    });
  return s.trim();
}

export function parseText(input: string, forcedSeparator = ""): TextImport {
  if (new TextEncoder().encode(input).length > LIMITS.bytes) throw Error("file_too_large");
  const lines = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const meta: Record<string, string> = {}; let start = 0;
  while (start < lines.length && (!lines[start].trim() || lines[start].startsWith("#"))) {
    const match = /^#([^:]+):(.*)$/.exec(lines[start]);
    if (match) meta[match[1].trim().toLowerCase()] = match[2].trim();
    start++;
  }
  const separators: Record<string, string> = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", colon: ":", space: " " };
  const headerSeparator = separators[(meta.separator || "").toLowerCase()] || (meta.separator?.length === 1 ? meta.separator : "");
  const body = lines.slice(start).join("\n");
  const sample = lines[start] || "";
  const separator = forcedSeparator || headerSeparator || ["\t", ",", ";"].sort((a, b) => sample.split(b).length - sample.split(a).length)[0];
  const rows = parseDelimited(body, separator, start > 0);
  let headers = meta.columns ? parseDelimited(meta.columns, separator)[0] || [] : [];
  if (!headers.length && rows.length) {
    const guessed = guessMapping(rows[0]);
    if (guessed.front >= 0 && guessed.back >= 0) headers = rows.shift()!;
  }
  if (rows.length > LIMITS.cards) throw Error("too_many_cards");
  const columnCount = Math.max(headers.length, ...rows.map(r => r.length), 0);
  if (!columnCount || columnCount > 40) throw Error("invalid_columns");
  while (headers.length < columnCount) headers.push(String(headers.length + 1));
  const mapping = guessMapping(headers);
  const special = new Set<number>();
  for (const key of ["guid column", "notetype column", "deck column", "tags column"]) {
    if (meta[key]) { const n = Number(meta[key]) - 1; if (!Number.isInteger(n) || n < 0 || n >= columnCount) throw Error("invalid_columns"); special.add(n); if (key === "deck column") mapping.deck = n; if (key === "tags column") mapping.tags = n; }
  }
  // Anki's notetype (e.g. Basic) is metadata, not this app's card kind.
  for (const key of ["front", "back", "phonetic", "example", "source", "language", "kind"] as const) if (special.has(mapping[key])) mapping[key] = -1;
  const regular = headers.map((_, i) => i).filter(i => !special.has(i));
  if (mapping.front < 0) mapping.front = regular[0] ?? -1;
  if (mapping.back < 0) mapping.back = regular[1] ?? -1;
  return { headers, rows, separator, html: meta.html?.toLowerCase() === "true", deck: meta.deck || "", tags: tagsOf(meta.tags), mapping, warnings: ["text_only", ...(Object.keys(meta).some(k => !["separator", "html", "deck", "tags", "columns", "guid column", "notetype column", "deck column", "tags column"].includes(k)) ? ["extra_headers"] : [])] };
}

export function mapRows(table: TextImport, mapping: Mapping, defaultDeck: string, kind: Card["kind"]): { items: Incoming[]; invalid: number[] } {
  if (mapping.front < 0 || mapping.back < 0 || mapping.front === mapping.back) throw Error("invalid_mapping");
  const items: Incoming[] = [], invalid: number[] = [];
  table.rows.forEach((row, i) => {
    const read = (key: keyof Mapping) => mapping[key] >= 0 ? plainField(row[mapping[key]] || "", table.html) : "";
    const deck = read("deck") || table.deck || defaultDeck;
    try { if (!deck.trim() || deck.trim().length > 120) throw Error("invalid_card"); items.push({ deck, card: cleanCard({ kind: read("kind") || kind, front: read("front"), back: read("back"), phonetic: read("phonetic"), example: read("example"), source: read("source"), language: read("language") || "en-US", tags: [...table.tags, ...tagsOf(read("tags"))] }, deck) }); }
    catch { invalid.push(i + 1); }
  });
  return { items, invalid };
}

export function parseBackup(input: string): { items: Incoming[]; decks: Deck[]; personal?: Personal } {
  if (new TextEncoder().encode(input).length > LIMITS.bytes) throw Error("file_too_large");
  const value = JSON.parse(input) as Partial<Backup>;
  if (!value || value.format !== "myco-flashcards" || value.version !== 1 || !Array.isArray(value.decks) || !Array.isArray(value.cards) || value.cards.length > LIMITS.cards || value.decks.length > 1000) throw Error("invalid_backup");
  const decks = new Map<string, string>();
  const groups: Deck[] = [];
  for (const r of value.decks) {
    if (!r || typeof r.id !== "string" || decks.has(r.id) || !text(r.data?.title) || text(r.data.title).length > 120 || text(r.data.description).length > 2000) throw Error("invalid_backup");
    decks.set(r.id, text(r.data.title)); groups.push({ title: text(r.data.title), description: text(r.data.description), archived: r.data.archived === true });
  }
  const ids = new Set<string>();
  const items = value.cards.map(r => {
    if (!r || !/^[a-zA-Z0-9_-]{1,64}$/.test(r.id) || ids.has(r.id) || !decks.has(r.data?.deck)) throw Error("invalid_backup");
    ids.add(r.id); return { id: r.id, deck: decks.get(r.data.deck)!, card: cleanCard(r.data) };
  });
  if (value.personal && (typeof value.personal !== "object" || value.personal.version !== 1)) throw Error("invalid_backup");
  return { items, decks: groups, personal: value.personal ? cleanPersonal(value.personal) : undefined };
}

export function exportBackup(decks: DeckRow[], cards: CardRow[], personal?: Personal) {
  return JSON.stringify({ format: "myco-flashcards", version: 1, decks: decks.map(r => ({ id: r.id, data: { title: text(r.data.title), description: text(r.data.description), archived: r.data.archived === true } })), cards: cards.map(r => ({ id: r.id, data: cleanCard(r.data) })), ...(personal ? { personal: cleanPersonal(personal) } : {}) } satisfies Backup, null, 2);
}
/** CSV is spreadsheet-safe; JSON is the lossless round-trip format. */
export function exportCsv(decks: DeckRow[], cards: CardRow[]) {
  const titles = new Map(decks.map(r => [r.id, r.data.title]));
  const cell = (s: string) => '"' + (/^[\s]*[=+@\-\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
  return "\uFEFF" + [["deck", "kind", "front", "back", "phonetic", "example", "tags", "source", "language"], ...cards.map(r => [titles.get(r.data.deck) || "", r.data.kind, r.data.front, r.data.back, r.data.phonetic || "", r.data.example || "", (r.data.tags || []).join(" "), r.data.source || "", r.data.language || "en-US"])].map(row => row.map(cell).join(",")).join("\r\n");
}
