// The saved text as a page to read: Markdown made into HTML, cleaned of
// anything that could run or call out, and highlights laid over it.
// Highlights are kept as character offsets into the text as shown, with the
// words just before and after, so they find their place again when an agent
// re-saves a slightly different copy.
import { marked } from "marked";
import { t as uiText } from "../_lib/i18n";
import type { HighlightRec } from "./model";
import { snapToWords } from "./url";

const ALLOWED = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "EM", "STRONG", "DEL", "A", "IMG", "HR", "BR",
  "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "FIGURE", "FIGCAPTION", "SUP", "SUB", "SPAN", "DIV", "B", "I", "S", "KBD", "MARK", "SMALL", "DL", "DT", "DD"]);

/** Markdown to safe HTML. Remote images become a quiet placeholder (pages
 *  load nothing from the internet); data: images show. */
export function toHtml(md: string): string {
  const raw = String(marked.parse(md));
  const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, "text/html");
  const root = doc.body.firstElementChild as HTMLElement;
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (!ALLOWED.has(c.tagName)) {
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|FORM|INPUT|BUTTON|TEXTAREA|SELECT|LINK|META|svg|SVG|VIDEO|AUDIO|NOSCRIPT|TEMPLATE)$/.test(c.tagName)) { c.remove(); continue; }
        const span = doc.createElement("span");
        span.append(...Array.from(c.childNodes));
        c.replaceWith(span);
        walk(span);
        continue;
      }
      for (const a of Array.from(c.attributes)) {
        const keep = (c.tagName === "A" && a.name === "href") || (c.tagName === "IMG" && (a.name === "src" || a.name === "alt")) || (/^T[HD]$/.test(c.tagName) && a.name === "align");
        if (!keep) c.removeAttribute(a.name);
      }
      if (c.tagName === "A") {
        const href = c.getAttribute("href") || "";
        if (!/^(https?:|mailto:|#)/i.test(href)) c.removeAttribute("href");
        else if (!href.startsWith("#")) c.setAttribute("target", "_blank");
        c.setAttribute("rel", "noreferrer noopener");
      }
      if (c.tagName === "IMG") {
        const src = c.getAttribute("src") || "";
        if (!/^data:image\//i.test(src)) {
          const fig = doc.createElement("span");
          fig.className = "rd-img-off";
          fig.setAttribute("contenteditable", "false");
          fig.textContent = (c.getAttribute("alt") || "").trim() || uiText("图片");
          if (/^https?:/i.test(src)) fig.setAttribute("data-src", src);
          c.replaceWith(fig);
          continue;
        }
        c.setAttribute("loading", "lazy");
      }
      walk(c);
    }
  };
  walk(root);
  return root.innerHTML;
}

/** Text nodes of an element with their offsets in its text. */
function textNodes(root: Node) {
  const nodes: { node: Text; start: number }[] = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  for (let n = w.nextNode(); n; n = w.nextNode()) { nodes.push({ node: n as Text, start: pos }); pos += (n as Text).data.length; }
  return { nodes, length: pos };
}

/** Where a highlight is now: its offsets if the text there is still the
 *  same, else the occurrence of its text nearest the old place (by its
 *  surrounding words first). */
export function locate(full: string, h: { text?: string; start?: number; end?: number; prefix?: string; suffix?: string }): [number, number] | null {
  const text = h.text || "";
  if (!text) return null;
  const s = Number(h.start), e = Number(h.end);
  if (Number.isFinite(s) && Number.isFinite(e) && full.slice(s, e) === text) return [s, e];
  const withCtx = (h.prefix || "") + text + (h.suffix || "");
  const i = withCtx.length > text.length ? full.indexOf(withCtx) : -1;
  if (i >= 0) return [i + (h.prefix || "").length, i + (h.prefix || "").length + text.length];
  let best = -1, dist = Infinity;
  for (let j = full.indexOf(text); j >= 0; j = full.indexOf(text, j + 1)) {
    const d = Math.abs(j - (Number.isFinite(s) ? s : 0));
    if (d < dist) { dist = d; best = j; }
  }
  return best >= 0 ? [best, best + text.length] : null;
}

/** Wraps each highlight's text in <mark>s (one per text node it crosses). */
export function paintHighlights(root: HTMLElement, hs: HighlightRec[]) {
  for (const m of Array.from(root.querySelectorAll("mark.hl"))) {
    const p = m.parentNode!;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    p.removeChild(m);
  }
  root.normalize();
  const full = root.textContent || "";
  const ranges = hs.map((h) => ({ h, at: locate(full, h.data) })).filter((x): x is { h: HighlightRec; at: [number, number] } => !!x.at)
    .sort((a, b) => b.at[0] - a.at[0]);
  for (const { h, at: [s, e] } of ranges) {
    const { nodes } = textNodes(root);
    let last: HTMLElement | null = null;
    for (const { node, start } of nodes) {
      const end = start + node.data.length;
      if (end <= s || start >= e) continue;
      let target = node;
      const a = Math.max(0, s - start), b = Math.min(node.data.length, e - start);
      if (b <= a || !node.data.slice(a, b).trim() && b - a < 2) continue;
      if (a > 0) target = target.splitText(a);
      if (b - a < target.data.length) target.splitText(b - a);
      const mark = document.createElement("mark");
      mark.className = `hl hl-${h.data.color || "yellow"}${h.data.note ? " has-note" : ""}`;
      mark.dataset.id = h.id;
      target.parentNode!.insertBefore(mark, target);
      mark.appendChild(target);
      last = mark;
    }
    if (last && h.data.note) last.classList.add("is-end");
  }
  return ranges.length;
}

/** A selection inside root as offsets in root's text, with context. */
export function selectionIn(root: HTMLElement): { start: number; end: number; text: string; prefix: string; suffix: string; rect: DOMRect } | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!root.contains(r.commonAncestorContainer)) return null;
  const before = document.createRange();
  before.setStart(root, 0);
  before.setEnd(r.startContainer, r.startOffset);
  const start = before.toString().length;
  const raw = r.toString();
  const lead = raw.length - raw.trimStart().length;
  if (!raw.trim()) return null;
  const full = root.textContent || "";
  const [s, e] = snapToWords(full, start + lead, start + lead + raw.trim().length);
  const text = full.slice(s, e);
  return { start: s, end: e, text, prefix: full.slice(Math.max(0, s - 32), s), suffix: full.slice(e, e + 32), rect: r.getBoundingClientRect() };
}
