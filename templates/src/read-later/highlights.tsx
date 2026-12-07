// Every passage marked, across the library: by article, filtered by colour
// or words, out as Markdown.
import { useState } from "react";
import { Copy, Download, Highlighter, Menu, Search, X } from "lucide-react";
import { t as uiText } from "../_lib/i18n";
import { save } from "../_lib/myco";
import { COLORS, articles, highlights, highlightsOf, kit, siteOf, str, titleOf, type HighlightColor } from "./model";
import { allHighlightsMarkdown, stamp } from "./io";
import { SiteMark, copy, when } from "./ui";

export function HighlightsView({ onOpen, narrow, onMenu }: { onOpen: (id: string, hid?: string) => void; narrow: boolean; onMenu: () => void }) {
  const [q, setQ] = useState("");
  const [color, setColor] = useState<HighlightColor | "">("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const ok = (h: (typeof highlights.rows)[number]) => (!color || (h.data.color || "yellow") === color)
    && words.every((w) => `${str(h.data.text)} ${str(h.data.note)} ${titleOf(articles.get(str(h.data.article))?.data || {})}`.toLowerCase().includes(w));
  const ids = [...new Set(highlights.rows.slice().sort((a, b) => str(b.data.created).localeCompare(str(a.data.created))).map((h) => str(h.data.article)))]
    .filter((id) => articles.get(id) && highlightsOf(id).some(ok));
  const total = highlights.rows.filter((h) => articles.get(str(h.data.article)) && ok(h)).length;
  const exportAll = async () => {
    const name = `${uiText("划线与笔记")} ${stamp()}.md`;
    try { await save(name, allHighlightsMarkdown(), "text/markdown"); kit.flash(uiText("已存到下载：{0}", name)); } catch (e) { kit.flash((e as Error).message || uiText("没存上")); }
  };
  return (
    <div className="rl-list-wrap">
      <header className="rl-head">
        <div className="rl-head-row">
          {narrow && <button type="button" className="icon-btn rl-menu-btn" aria-label={uiText("菜单")} title={uiText("菜单")} onClick={onMenu}><Menu className="ico" /></button>}
          <h1 className="rl-h1">{uiText("划线")}<span className="rl-count">{total}</span></h1>
          <span className="rl-gap" />
          <label className="rl-search">
            <Search className="ico" />
            <input value={q} placeholder={uiText("搜索划线和笔记")} aria-label={uiText("搜索")} onChange={(e) => setQ(e.target.value)} />
            {q && <button type="button" className="rl-search-x" aria-label={uiText("清除搜索")} onClick={() => setQ("")}><X className="ico" /></button>}
          </label>
          <div className="rd-colors" role="radiogroup" aria-label={uiText("划线颜色")}>
            {COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={color === c} className={`rd-swatch hl-${c}${color === c ? " is-on" : ""}`} aria-label={c} onClick={() => setColor(color === c ? "" : c)} />)}
          </div>
          <button type="button" className="icon-btn" disabled={!highlights.rows.length} title={uiText("复制为 Markdown")} aria-label={uiText("复制为 Markdown")} onClick={() => void copy(allHighlightsMarkdown()).then((x) => kit.flash(x ? uiText("已复制 Markdown") : uiText("复制不了")))}><Copy className="ico" /></button>
          <button type="button" className="btn" disabled={!highlights.rows.length} onClick={exportAll}><Download className="ico" />{uiText("导出 Markdown")}</button>
        </div>
      </header>
      <div className="rl-scroll">
        {!ids.length && (
          <div className="rl-empty">
            <Highlighter className="rl-empty-ico" />
            <div className="rl-empty-title">{highlights.rows.length ? uiText("没有符合的划线") : uiText("还没有划线")}</div>
            <div className="rl-empty-text">{uiText("读的时候选中一段文字，挑个颜色就划上了；还能写一句自己的想法。")}</div>
          </div>
        )}
        <div className="rl-hls">
          {ids.map((id) => {
            const a = articles.get(id)!;
            return (
              <section key={id} className="rl-hlgroup">
                <button type="button" className="rl-hlgroup-head" onClick={() => onOpen(id)}>
                  <SiteMark a={a.data} size={18} />
                  <span className="rl-hlgroup-title">{titleOf(a.data)}</span>
                  <span className="faint">{siteOf(a.data)}</span>
                </button>
                {highlightsOf(id).filter(ok).map((h) => (
                  <button key={h.id} type="button" className={`rl-hlitem is-${h.data.color || "yellow"}`} onClick={() => onOpen(id, h.id)}>
                    <span className="rl-hlitem-text">{str(h.data.text)}</span>
                    {str(h.data.note) && <span className="rl-hlitem-note">{str(h.data.note)}</span>}
                    <span className="rl-hlitem-meta">{[str(h.data.by), when(h.data.created)].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
