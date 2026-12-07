// The clean copy of a web page: its metadata (title, site, author, date,
// cover, icon) and its main text as Markdown. Pure DOM, no dependencies, so
// the same code runs in three places:
//   - this app, on a page it fetched itself (DOMParser);
//   - an agent's own (logged-in) browser: the build also writes it as
//     tools/extract.js, which defines window.readLaterExtract(document);
//   - tools/readlater.mjs, which loads that file into Playwright.
// The scoring is our own: text-dense blocks with few links win, page chrome
// (navigation, comments, share bars, ads) is dropped first.

export type Extracted = {
  url: string; title: string; site: string; author: string; published: string; lang: string;
  excerpt: string; cover: string; icon: string; markdown: string; words: number; minutes: number;
};

const DROP = "script,style,noscript,template,iframe,object,embed,form,button,input,select,textarea,svg,canvas,nav,footer,aside,dialog,[hidden],[aria-hidden=true],[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[role=dialog]";
const NOISE = /(^|[\s_-])(comment|comments|share|sharing|social|related|recommend|sidebar|footer|foot|nav|navbar|menu|promo|sponsor|advert|ad|ads|banner|subscribe|newsletter|cookie|popup|modal|breadcrumbs?|pagination|pager|toolbar|masthead|byline-tools|tags?-list|author-bio|outbrain|taboola)([\s_-]|$)/i;
const KEEP = /(^|[\s_-])(article|content|main|post|entry|story|body|text|prose|markdown)([\s_-]|$)/i;
const BLOCKS = "p,pre,blockquote,li,h2,h3,h4,td,dd,figcaption";

const meta = (doc: Document, ...names: string[]) => {
  for (const n of names) {
    const el = doc.querySelector(`meta[property="${n}"],meta[name="${n}"],meta[itemprop="${n}"]`);
    const v = el?.getAttribute("content")?.trim();
    if (v) return v;
  }
  return "";
};
const abs = (href: string | null | undefined, base: string) => {
  if (!href) return "";
  try { const u = new URL(href.trim(), base); return /^https?:$|^data:$/.test(u.protocol) ? u.href : ""; } catch { return ""; }
};
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

function jsonLd(doc: Document): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const v = JSON.parse(s.textContent || "");
      const walk = (x: unknown) => {
        if (Array.isArray(x)) x.forEach(walk);
        else if (x && typeof x === "object") { out.push(x as Record<string, unknown>); if ((x as { "@graph"?: unknown })["@graph"]) walk((x as { "@graph": unknown })["@graph"]); }
      };
      walk(v);
    } catch { /* (not JSON) */ }
  }
  return out;
}
const nameOf = (v: unknown): string => {
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(nameOf).filter(Boolean).join(", ");
  if (v && typeof v === "object" && typeof (v as { name?: unknown }).name === "string") return (v as { name: string }).name;
  return "";
};

function cleanTitle(raw: string, site: string) {
  let t = squash(raw);
  if (site) {
    for (const sep of [" | ", " - ", " — ", " – ", " · ", " :: ", "_"]) {
      const parts = t.split(sep);
      if (parts.length > 1 && squash(parts[parts.length - 1]).toLowerCase() === site.toLowerCase()) { t = parts.slice(0, -1).join(sep); break; }
      if (parts.length > 1 && squash(parts[0]).toLowerCase() === site.toLowerCase()) { t = parts.slice(1).join(sep); break; }
    }
  }
  return t;
}

/** How much a block is worth: its text, its commas, minus its links. */
function linkDensity(el: Element) {
  const all = squash(el.textContent || "").length || 1;
  let links = 0;
  for (const a of Array.from(el.querySelectorAll("a"))) links += squash(a.textContent || "").length;
  return links / all;
}

function pickMain(doc: Document): Element {
  const body = doc.body || doc.documentElement;
  for (const el of Array.from(body.querySelectorAll(DROP))) el.remove();
  for (const el of Array.from(body.querySelectorAll("[class],[id]"))) {
    const sig = `${el.getAttribute("class") || ""} ${el.getAttribute("id") || ""}`;
    if (NOISE.test(sig) && !KEEP.test(sig) && el.tagName !== "BODY" && el.tagName !== "ARTICLE" && el.tagName !== "MAIN") el.remove();
  }
  const direct = [
    ...Array.from(body.querySelectorAll('[itemprop="articleBody"]')),
    ...Array.from(body.querySelectorAll("article")),
  ].filter((el) => squash(el.textContent || "").length > 400);
  if (direct.length === 1) return direct[0];
  const scores = new Map<Element, number>();
  for (const b of Array.from(body.querySelectorAll(BLOCKS))) {
    const text = squash(b.textContent || "");
    if (text.length < 25) continue;
    const s = 1 + (text.match(/[,，、。.;；]/g) || []).length * 0.5 + Math.min(text.length / 100, 3);
    let p: Element | null = b.parentElement, level = 0;
    while (p && level < 3) { scores.set(p, (scores.get(p) || 0) + s / (level === 0 ? 1 : level * 2)); p = p.parentElement; level++; }
  }
  let best: Element | null = null, top = 0;
  for (const [el, s] of scores) {
    const sig = `${el.getAttribute("class") || ""} ${el.getAttribute("id") || ""}`;
    const v = s * (1 - linkDensity(el)) * (KEEP.test(sig) || /^(ARTICLE|MAIN)$/.test(el.tagName) ? 1.25 : 1);
    if (v > top) { top = v; best = el; }
  }
  if (!best || squash(best.textContent || "").length < 200) return body.querySelector("main") || body;
  // A main block split in siblings (a figure here, a text there) keeps them.
  const parent = best.parentElement;
  if (parent && parent !== body && (scores.get(parent) || 0) > top * 1.6 && linkDensity(parent) < 0.3) return parent;
  return best;
}

// ---- HTML to Markdown ----
function toMarkdown(root: Element, base: string): string {
  const out: string[] = [];
  const inline = (n: Node): string => {
    if (n.nodeType === 3) return (n.textContent || "").replace(/\s+/g, " ");
    if (n.nodeType !== 1) return "";
    const el = n as Element, tag = el.tagName;
    const kids = () => Array.from(el.childNodes).map(inline).join("");
    switch (tag) {
      case "BR": return "  \n";
      case "STRONG": case "B": { const k = kids().trim(); return k ? `**${k}**` : ""; }
      case "EM": case "I": case "CITE": { const k = kids().trim(); return k ? `*${k}*` : ""; }
      case "DEL": case "S": { const k = kids().trim(); return k ? `~~${k}~~` : ""; }
      case "CODE": case "KBD": case "SAMP": { const k = (el.textContent || "").replace(/`/g, "ˋ"); return k ? "`" + k + "`" : ""; }
      case "A": {
        const k = kids().trim(), href = abs(el.getAttribute("href"), base);
        return !k ? "" : href && !href.startsWith("data:") ? `[${k}](${href})` : k;
      }
      case "IMG": return image(el);
      case "SUP": case "SUB": return kids();
      default: return kids();
    }
  };
  const image = (el: Element) => {
    const src = abs(el.getAttribute("src") || el.getAttribute("data-src") || el.getAttribute("data-original") || (el.getAttribute("srcset") || "").split(/\s+/)[0], base);
    const w = Number(el.getAttribute("width") || 0), h = Number(el.getAttribute("height") || 0);
    if (!src || (w && w < 48) || (h && h < 48) || /pixel|tracker|spacer|1x1/i.test(src)) return "";
    return `![${squash(el.getAttribute("alt") || "").replace(/[[\]]/g, "")}](${src})`;
  };
  const para = (s: string) => { const t = s.replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim(); if (t) out.push(t); };
  const block = (el: Element, quote = ""): void => {
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) { const t = squash(n.textContent || ""); if (t) para(quote + t); continue; }
      if (n.nodeType !== 1) continue;
      const c = n as Element, tag = c.tagName;
      if (/^H[1-6]$/.test(tag)) { const t = squash(inline(c)); if (t) para(quote + "#".repeat(Math.max(2, Number(tag[1]))) + " " + t); }
      else if (tag === "P") para(quote + inline(c));
      else if (tag === "PRE") { const code = (c.textContent || "").replace(/\n+$/, ""); if (code.trim()) out.push("```\n" + code + "\n```"); }
      else if (tag === "BLOCKQUOTE") { const sub = toMarkdown(c, base); if (sub) out.push(sub.split("\n").map((l) => "> " + l).join("\n")); }
      else if (tag === "UL" || tag === "OL") {
        const items = Array.from(c.children).filter((li) => li.tagName === "LI");
        const lines = items.map((li, i) => (tag === "OL" ? `${i + 1}. ` : "- ") + squash(inline(li))).filter((l) => l.replace(/^(- |\d+\. )/, "").trim());
        if (lines.length) out.push(lines.map((l) => quote + l).join("\n"));
      } else if (tag === "FIGURE") {
        const img = c.querySelector("img"), cap = c.querySelector("figcaption");
        const md = img ? image(img) : "";
        if (md) para(md);
        if (cap) para("*" + squash(inline(cap)) + "*");
        if (!img && !cap) block(c, quote);
      } else if (tag === "IMG") { const md = image(c); if (md) para(md); }
      else if (tag === "HR") out.push("---");
      else if (tag === "TABLE") {
        const rows = Array.from(c.querySelectorAll("tr")).map((tr) => Array.from(tr.children).map((td) => squash(inline(td)).replace(/\|/g, "\\|")));
        if (rows.length && rows[0].length > 1) {
          const n = Math.max(...rows.map((r) => r.length));
          const line = (r: string[]) => "| " + Array.from({ length: n }, (_, i) => r[i] || "").join(" | ") + " |";
          out.push([line(rows[0]), "|" + " --- |".repeat(n), ...rows.slice(1).map(line)].join("\n"));
        } else for (const r of rows) para(r.join(" "));
      } else if (/^(DIV|SECTION|ARTICLE|MAIN|HEADER|SPAN|DL|DT|DD|CENTER|FONT|DETAILS|SUMMARY|TBODY)$/.test(tag)) {
        // Inline-only containers are one paragraph; others hold blocks.
        if (!c.querySelector("p,div,section,h1,h2,h3,h4,h5,h6,ul,ol,pre,blockquote,figure,table,img,hr")) para(quote + inline(c));
        else block(c, quote);
      } else para(quote + inline(c));
    }
  };
  block(root);
  return out.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Reads a parsed page. url: where it came from (for relative links). */
export function extract(doc: Document, url = ""): Extracted {
  const base = url || doc.baseURI || doc.URL || "";
  const ld = jsonLd(doc);
  const art = ld.find((x) => /Article|Posting|Report|BlogPosting/i.test(String(x["@type"] || ""))) || {};
  let host = "";
  try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { /* (no address) */ }
  const site = squash(meta(doc, "og:site_name", "application-name", "twitter:site").replace(/^@/, "") || nameOf((art as { publisher?: unknown }).publisher) || host);
  const h1 = squash(doc.querySelector("article h1, main h1, h1")?.textContent || "");
  const title = cleanTitle(meta(doc, "og:title", "twitter:title") || String((art as { headline?: unknown }).headline || "") || doc.title || h1, site) || h1;
  const author = squash(meta(doc, "author", "article:author", "parsely-author", "sailthru.author") || nameOf((art as { author?: unknown }).author)
    || doc.querySelector('[rel="author"], [itemprop="author"] [itemprop="name"], [itemprop="author"], .byline .author, .author-name')?.textContent || "");
  const published = meta(doc, "article:published_time", "datePublished", "date", "pubdate", "publish-date", "og:published_time")
    || String((art as { datePublished?: unknown }).datePublished || "") || doc.querySelector("time[datetime]")?.getAttribute("datetime") || "";
  const excerpt = squash(meta(doc, "og:description", "twitter:description", "description")).slice(0, 400);
  const cover = abs(meta(doc, "og:image", "og:image:url", "twitter:image", "twitter:image:src", "thumbnailUrl"), base);
  const icons = Array.from(doc.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="shortcut icon"]'))
    .map((l) => ({ href: abs(l.getAttribute("href"), base), size: Number((l.getAttribute("sizes") || "").split("x")[0]) || (/apple/.test(l.getAttribute("rel") || "") ? 180 : 16) }))
    .filter((x) => x.href).sort((a, b) => Math.abs(a.size - 64) - Math.abs(b.size - 64));
  const icon = icons[0]?.href || (host ? abs("/favicon.ico", base) : "");
  const lang = (doc.documentElement.getAttribute("lang") || meta(doc, "og:locale") || "").slice(0, 12);
  const work = doc.cloneNode(true) as Document;
  let markdown = toMarkdown(pickMain(work), base);
  // The headline is shown by the reader already.
  const first = markdown.split("\n\n")[0] || "";
  if (/^#{1,6} /.test(first) && squash(first.replace(/^#+ /, "")).toLowerCase() === title.toLowerCase()) markdown = markdown.slice(first.length).trim();
  const textOnly = markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\]\([^)]*\)/g, "]");
  const cjk = (textOnly.match(/[㐀-鿿豈-﫿぀-ヿ가-힯]/g) || []).length;
  const latin = (textOnly.replace(/[㐀-鿿豈-﫿぀-ヿ가-힯]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  return {
    url: base, title, site, author: author.slice(0, 120), published: published.slice(0, 40), lang, excerpt, cover, icon, markdown,
    words: latin + cjk, minutes: markdown ? Math.max(1, Math.round(latin / 230 + cjk / 400)) : 0,
  };
}

/** Reads HTML text fetched from url. */
export function extractHtml(html: string, url: string): Extracted {
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (!doc.querySelector("base")) { const b = doc.createElement("base"); b.href = url; doc.head?.prepend(b); }
  return extract(doc, url);
}
