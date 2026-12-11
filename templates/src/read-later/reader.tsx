// The reader: the saved text set for reading (font, size, spacing, width,
// paper), where you stopped remembered, passages marked in five colours
// with notes, all of them in a side panel and out as Markdown.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArrowLeft, Bot, ChevronLeft, ChevronRight, CircleCheck, Copy, Download, Ellipsis, ExternalLink, Highlighter,
  Inbox, Clock, Link2, NotebookPen, Plus, RefreshCw, Sparkles, Star, Tag, Trash2, Type, X,
} from "lucide-react";
import { t as uiText } from "../_lib/i18n";
import { save } from "../_lib/myco";
import { uid } from "../_lib/appkit";
import {
  COLORS, articles, highlights, highlightsOf, kit, list, loadText, minutesOf, num, nowIso, patch, readingMinutes, countWords, siteOf, str, texts, titleOf,
  type ArticleRec, type HighlightColor, type HighlightRec,
} from "./model";
import { paintHighlights, selectionIn, toHtml } from "./render";
import { highlightsMarkdown, stamp } from "./io";
import { Pop, SiteMark, copy, fullDate, isTyping, local, mins, rectOf, when, type Anchor } from "./ui";
import { ProcessDot, statusText, type Act } from "./library";
import { canFetch, suggestedNotIn } from "./process";
import { copyReadingLink } from "./links";

export type ReaderPrefs = { font: "serif" | "sans"; size: number; leading: number; width: "narrow" | "medium" | "wide"; theme: "auto" | "paper" | "sepia" | "night" };
const PREFS: ReaderPrefs = { font: "serif", size: 18, leading: 1.75, width: "medium", theme: "auto" };
const COLOR_NAME: Record<HighlightColor, string> = { yellow: "黄", green: "绿", blue: "蓝", pink: "粉", purple: "紫" };
const colorLabel = (c: HighlightColor) => uiText(COLOR_NAME[c]);

type Props = {
  id: string; me: string; prev: ArticleRec | null; next: ArticleRec | null; focus?: string | null; focusRequest?: number;
  onClose: () => void; onGo: (id: string) => void; onAct: (act: Act, at?: Anchor) => void; onAsk: (ids: string[]) => void; onFetch: (id: string) => void;
};

export function Reader({ id, me, prev, next, focus, focusRequest, onClose, onGo, onAct, onAsk, onFetch }: Props) {
  const a = articles.get(id);
  const [prefs, setPrefsState] = useState<ReaderPrefs>(() => ({ ...PREFS, ...local.get<Partial<ReaderPrefs>>("reader", {}) }));
  const setPrefs = (p: Partial<ReaderPrefs>) => { const v = { ...prefs, ...p }; setPrefsState(v); local.set("reader", v); };
  const [panel, setPanel] = useState(() => local.get("panel", false) && window.innerWidth > 1000);
  const [md, setMd] = useState<string | null | undefined>(undefined);
  const [pop, setPop] = useState<null | { kind: "appearance" | "more"; at: Anchor } | { kind: "select"; at: Anchor; sel: NonNullable<ReturnType<typeof selectionIn>> } | { kind: "mark"; at: Anchor; hid: string; editing?: boolean }>(null);
  const [pct, setPct] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [resumed, setResumed] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  // the text: re-read when an agent writes a new copy
  const textKey = texts.rows.filter((r) => r.id === id || r.id.startsWith(id + ".")).map((r) => `${r.id}:${r.version}`).join(",");
  useEffect(() => {
    let live = true;
    void loadText(id).then((t) => { if (live) setMd(t); });
    return () => { live = false; };
  }, [id, textKey]);
  const html = useMemo(() => (md ? toHtml(md) : ""), [md]);
  const hs = highlightsOf(id);
  const hsKey = hs.map((h) => `${h.id}:${h.version}`).join(",");
  useLayoutEffect(() => {
    if (!body.current) return;
    body.current.innerHTML = html;
    paintHighlights(body.current, hs);
  }, [html, hsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // opened now; words and minutes filled in when missing
  useEffect(() => {
    if (!a) return;
    patch(id, { opened_at: nowIso() });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!a || !md || num(a.data.words) > 0 || !kit.canEdit) return;
    patch(id, { words: countWords(md).words, minutes: readingMinutes(md) });
  }, [md]); // eslint-disable-line react-hooks/exhaustive-deps

  // where you stopped: restored once the text is in, saved as you go
  useLayoutEffect(() => {
    const s = scroller.current;
    if (!s || restored.current || md === undefined) return;
    restored.current = true;
    const p = num(a?.data.progress);
    if (p > 0.02 && p < 0.97 && !focus) { s.scrollTop = p * (s.scrollHeight - s.clientHeight); setResumed(p); }
  }, [md]);
  useEffect(() => { if (!resumed) return; const t = window.setTimeout(() => setResumed(0), 7000); return () => window.clearTimeout(t); }, [resumed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focus || !md) return;
    const t = window.setTimeout(() => {
      if (!jumpTo(focus)) {
        setPanel(true);
        kit.flash(uiText("这条划线在当前正文里找不到，已显示保存的笔记"));
      }
    }, 80);
    return () => window.clearTimeout(t);
  }, [focus, md, focusRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveTimer = useRef(0);
  const lastSaved = useRef(num(a?.data.progress));
  const persist = useCallback((p: number) => {
    const cur = articles.get(id);
    if (!cur || !kit.canEdit || !md) return;
    if (Math.abs(p - lastSaved.current) < 0.01 && !(p >= 0.97 && !cur.data.read_at)) return;
    lastSaved.current = p;
    const done = p >= 0.97;
    patch(id, { progress: Math.max(0, Math.min(1, Math.round(p * 1000) / 1000)), ...(done && !cur.data.read_at ? { read_at: nowIso() } : {}) });
  }, [id, md]);
  const onScroll = () => {
    const s = scroller.current;
    if (!s) return;
    const max = s.scrollHeight - s.clientHeight;
    const p = max > 4 ? s.scrollTop / max : 1;
    setPct(p);
    setScrolled(s.scrollTop > 120);
    if (resumed && s.scrollTop < 40) setResumed(0);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => persist(p), 900);
  };
  useEffect(() => () => { window.clearTimeout(saveTimer.current); }, []);
  useEffect(() => { const s = scroller.current; if (s && md !== undefined) { const max = s.scrollHeight - s.clientHeight; setPct(max > 4 ? s.scrollTop / max : 0); } }, [md, prefs]);

  // highlights
  const addHighlight = (color: HighlightColor, withNote = false) => {
    if (pop?.kind !== "select") return;
    const { sel } = pop;
    const hid = uid("hl-");
    void kit.track(highlights.put({ article: id, text: sel.text, color, note: "", start: sel.start, end: sel.end, prefix: sel.prefix, suffix: sel.suffix, by: me, created: nowIso() }, hid));
    window.getSelection()?.removeAllRanges();
    setPop(withNote ? { kind: "mark", at: pop.at, hid, editing: true } : null);
  };
  const onSelectEnd = () => {
    window.setTimeout(() => {
      if (!body.current || !kit.canEdit) return;
      const sel = selectionIn(body.current);
      if (!sel || sel.text.length < 2) { if (pop?.kind === "select") setPop(null); return; }
      setPop({ kind: "select", at: { x: sel.rect.left, y: sel.rect.top, w: sel.rect.width, h: sel.rect.height }, sel });
    }, 10);
  };
  const onBodyClick = (e: React.MouseEvent) => {
    const mark = (e.target as HTMLElement).closest("mark.hl") as HTMLElement | null;
    if (mark && window.getSelection()?.isCollapsed) setPop({ kind: "mark", at: rectOf(mark), hid: mark.dataset.id || "" });
  };
  const jumpTo = (hid: string) => {
    const m = body.current?.querySelector(`mark[data-id="${CSS.escape(hid)}"]`) as HTMLElement | null;
    if (!m || !scroller.current) return false;
    const s = scroller.current;
    s.scrollTo({ top: s.scrollTop + m.getBoundingClientRect().top - s.getBoundingClientRect().top - s.clientHeight / 3, behavior: "smooth" });
    m.classList.add("is-flash");
    window.setTimeout(() => m.classList.remove("is-flash"), 1200);
    if (window.innerWidth <= 1000) setPanel(false);
    return true;
  };
  const exportHighlights = async () => {
    const name = `${titleOf(a!.data).replace(/[\\/:*?"<>|]+/g, " ").slice(0, 60).trim() || "highlights"} ${stamp()}.md`;
    try { await save(name, highlightsMarkdown(id), "text/markdown"); kit.flash(uiText("已存到下载：{0}", name)); } catch (e) { kit.flash((e as Error).message || uiText("没存上")); }
  };

  // keys
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = scroller.current;
      switch (e.key) {
        case "Escape": if (pop) setPop(null); else onClose(); break;
        case "j": s?.scrollBy({ top: 120, behavior: "smooth" }); break;
        case "k": s?.scrollBy({ top: -120, behavior: "smooth" }); break;
        case "[": if (prev) onGo(prev.id); break;
        case "]": if (next) onGo(next.id); break;
        case "e": onAct("archive"); break;
        case "s": onAct("favorite"); break;
        case "l": onAct("later"); break;
        case "t": onAct("tags", { x: window.innerWidth - 280, y: 56, w: 0, h: 0 }); break;
        case "o": onAct("original"); break;
        case "H": setPanel((v) => { local.set("panel", !v); return !v; }); break;
        case "h": case "n": if (pop?.kind === "select") { e.preventDefault(); addHighlight("yellow", e.key === "n"); } break;
        case "+": case "=": setPrefs({ size: Math.min(26, prefs.size + 1) }); break;
        case "-": setPrefs({ size: Math.max(14, prefs.size - 1) }); break;
        default: return;
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (!a) return <div className="rd-gone"><p>{uiText("这篇已经删除了")}</p><button type="button" className="btn" onClick={onClose}>{uiText("回到列表")}</button></div>;
  const d = a.data;
  const theme = prefs.theme === "auto" ? "" : ` rd-${prefs.theme}`;
  const markPop = pop?.kind === "mark" ? highlights.get(pop.hid) : null;
  return (
    <div className={`rd${theme}${panel ? " has-panel" : ""}`} style={{ ["--rd-size" as string]: `${prefs.size}px`, ["--rd-leading" as string]: prefs.leading }}>
      <div className="rd-main">
        <header className={`rd-bar${scrolled ? " is-scrolled" : ""}`}>
          <button type="button" className="icon-btn" title={uiText("回到列表 (Esc)")} aria-label={uiText("回到列表")} onClick={onClose}><ArrowLeft className="ico" /></button>
          <div className="rd-bar-title">{scrolled ? titleOf(d) : ""}</div>
          <span className="rd-pct" aria-label={uiText("读到 {0}%", Math.round(pct * 100))}>{md ? `${Math.round(pct * 100)}%` : ""}</span>
          <button type="button" className="icon-btn rd-copy-link" title={uiText("复制文章直达链接")} aria-label={uiText("复制文章直达链接")} onClick={() => void copyReadingLink(id)}><Link2 className="ico" /></button>
          <button type="button" className="icon-btn" title={uiText("排版 (+ / -)")} aria-label={uiText("排版")} onClick={(e) => setPop({ kind: "appearance", at: rectOf(e.currentTarget) })}><Type className="ico" /></button>
          <button type="button" className={`icon-btn${panel ? " is-on" : ""}`} title={uiText("划线与笔记 (Shift+H)")} aria-label={uiText("划线与笔记")} aria-pressed={panel} onClick={() => { setPanel(!panel); local.set("panel", !panel); }}>
            <Highlighter className="ico" />{hs.length ? <span className="rl-badge">{hs.length}</span> : null}
          </button>
          <button type="button" className={`icon-btn${d.favorite ? " is-on" : ""}`} title={uiText("收藏 (S)")} aria-label={uiText("设为收藏")} aria-pressed={!!d.favorite} onClick={() => onAct("favorite")}><Star className="ico" /></button>
          {d.status === "archive"
            ? <button type="button" className="icon-btn" title={uiText("移回收件箱")} aria-label={uiText("移回收件箱")} onClick={() => onAct("inbox")}><Inbox className="ico" /></button>
            : <button type="button" className="icon-btn" title={uiText("归档 (E)")} aria-label={uiText("归档")} onClick={() => onAct("archive")}><Archive className="ico" /></button>}
          <button type="button" className="icon-btn" title={uiText("更多")} aria-label={uiText("更多")} onClick={(e) => setPop({ kind: "more", at: rectOf(e.currentTarget) })}><Ellipsis className="ico" /></button>
          <div className="rd-progress" aria-hidden="true"><span style={{ width: `${Math.round(pct * 100)}%` }} /></div>
          {resumed > 0 && (
            <div className="rd-resume" role="status">
              <span>{uiText("从上次读到的 {0}% 继续", Math.round(resumed * 100))}</span>
              <button type="button" className="link-btn" onClick={() => { scroller.current?.scrollTo({ top: 0 }); setResumed(0); }}>{uiText("回到开头")}</button>
            </div>
          )}
        </header>
        <div className="rd-scroll" ref={scroller} onScroll={onScroll}>
          <article className={`rd-article is-${prefs.font} is-${prefs.width}`} lang={str(d.lang) || undefined}>
            <div className="rd-site">
              <SiteMark a={d} size={16} />
              <span>{siteOf(d)}</span>
              {str(d.author) && <><span className="rd-dot">·</span><span>{str(d.author)}</span></>}
              {str(d.published) && <><span className="rd-dot">·</span><span>{fullDate(d.published)}</span></>}
            </div>
            <h1 className="rd-title">{titleOf(d)}</h1>
            <div className="rd-facts">
              {[mins(minutesOf(d)), num(d.words) ? uiText("{0} 字", Math.round(num(d.words)).toLocaleString()) : "", uiText("{0}保存", when(d.added_at)), statusText(d.status)].filter(Boolean).join(" · ")}
              <ProcessDot a={a} />
            </div>
            <div className="rd-tags">
              {list(d.tags).map((t) => <span key={t} className="rl-tag">#{t}</span>)}
              <button type="button" className="rd-tag-add" onClick={(e) => onAct("tags", rectOf(e.currentTarget))}><Tag className="ico" />{list(d.tags).length ? uiText("改标签") : uiText("加标签")}</button>
            </div>
            <Summary a={a} onAsk={() => onAsk([id])} onFetch={() => onFetch(id)} hasText={!!md} />
            {md === undefined ? <div className="rd-loading">{uiText("正在打开…")}</div>
              : md === null || !md.trim() ? (
                <div className="rd-empty">
                  {str(d.excerpt) && <p className="rd-excerpt">{str(d.excerpt)}</p>}
                  <p>{d.process === "failed" ? uiText("没取到正文：{0}", str(d.process_note) || uiText("原因不明")) : d.process === "working" ? uiText("正在取正文…") : uiText("还没有保存的正文。可以在这里取，或者交给 agent：它能用你登录过的浏览器打开要登录的网页。")}</p>
                  <div className="rd-empty-acts">
                    <a className="btn" href={str(d.url)} target="_blank" rel="noreferrer noopener"><ExternalLink className="ico" />{uiText("打开原网页")}</a>
                    {canFetch() && <button type="button" className="btn" onClick={() => onFetch(id)}><RefreshCw className="ico" />{uiText("在这里取正文")}</button>}
                    <button type="button" className="btn" onClick={() => onAsk([id])}><Bot className="ico" />{uiText("请 agent 处理")}</button>
                  </div>
                </div>
              ) : null}
            <div className="rd-body" ref={body} onMouseUp={onSelectEnd} onKeyUp={onSelectEnd} onTouchEnd={onSelectEnd} onClick={onBodyClick} style={md ? undefined : { display: "none" }} />
            {md && (
              <footer className="rd-end">
                <div className="rd-end-mark"><CircleCheck className="ico" />{d.read_at ? uiText("{0}读完", when(d.read_at)) : uiText("读到这里就读完了")}</div>
                <div className="rd-end-acts">
                  {d.status !== "archive" && <button type="button" className="btn btn-primary" onClick={() => { onAct("archive"); if (next) onGo(next.id); else onClose(); }}><Archive className="ico" />{next ? uiText("归档，读下一篇") : uiText("归档")}</button>}
                  <a className="btn" href={str(d.url)} target="_blank" rel="noreferrer noopener"><ExternalLink className="ico" />{uiText("原网页")}</a>
                </div>
                {next && <button type="button" className="rd-next" onClick={() => onGo(next.id)}><span className="faint">{uiText("下一篇")}</span><span className="rd-next-title">{titleOf(next.data)}</span><span className="faint">{[siteOf(next.data), mins(minutesOf(next.data))].filter(Boolean).join(" · ")}</span></button>}
              </footer>
            )}
          </article>
        </div>
        <div className="rd-step">
          <button type="button" className="icon-btn" disabled={!prev} title={uiText("上一篇 ([)")} aria-label={uiText("上一篇")} onClick={() => prev && onGo(prev.id)}><ChevronLeft className="ico" /></button>
          <button type="button" className="icon-btn" disabled={!next} title={uiText("下一篇 (])")} aria-label={uiText("下一篇")} onClick={() => next && onGo(next.id)}><ChevronRight className="ico" /></button>
        </div>
      </div>
      {panel && <Panel id={id} hs={hs} onJump={jumpTo} onClose={() => { setPanel(false); local.set("panel", false); }} onExport={exportHighlights} />}

      {pop?.kind === "appearance" && <Appearance at={pop.at} prefs={prefs} set={setPrefs} onClose={() => setPop(null)} />}
      {pop?.kind === "more" && (
        <Pop at={pop.at} align="right" width={230} onClose={() => setPop(null)}>
          <div className="menu">
            <a className="menu-item" href={str(d.url)} target="_blank" rel="noreferrer noopener" onClick={() => setPop(null)}><ExternalLink className="ico" /><span>{uiText("打开原网页")}</span><kbd>O</kbd></a>
            <button type="button" className="menu-item rd-menu-copy-link" onClick={() => { setPop(null); void copyReadingLink(id); }}><Link2 className="ico" /><span>{uiText("复制文章直达链接")}</span></button>
            <button type="button" className="menu-item" onClick={() => { setPop(null); void copy(str(d.url)).then((ok) => kit.flash(ok ? uiText("链接已复制") : uiText("复制不了"))); }}><Copy className="ico" /><span>{uiText("复制链接")}</span></button>
            {d.status !== "later" && <button type="button" className="menu-item" onClick={() => { setPop(null); onAct("later"); }}><Clock className="ico" /><span>{uiText("稍后读")}</span><kbd>L</kbd></button>}
            <button type="button" className="menu-item" onClick={() => { setPop(null); onAct("edit"); }}><NotebookPen className="ico" /><span>{uiText("编辑标题和备注…")}</span></button>
            <div className="menu-sep" />
            {canFetch() && <button type="button" className="menu-item" onClick={() => { setPop(null); onFetch(id); }}><RefreshCw className="ico" /><span>{uiText("在这里重新取正文")}</span></button>}
            <button type="button" className="menu-item" onClick={() => { setPop(null); onAsk([id]); }}><Bot className="ico" /><span>{str(d.summary) ? uiText("请 agent 重新处理") : uiText("请 agent 处理")}</span></button>
            <button type="button" className="menu-item" disabled={!hs.length} onClick={() => { setPop(null); void exportHighlights(); }}><Download className="ico" /><span>{uiText("导出划线（Markdown）")}</span></button>
            <div className="menu-sep" />
            <button type="button" className="menu-item is-danger" onClick={() => { setPop(null); onAct("delete"); }}><Trash2 className="ico" /><span>{uiText("删除")}</span></button>
          </div>
        </Pop>
      )}
      {pop?.kind === "select" && (
        <Pop at={pop.at} align="center" above onClose={() => setPop(null)} className="rd-selpop">
          <div className="rd-colors" role="group" aria-label={uiText("划线颜色")}>
            {COLORS.map((c) => <button key={c} type="button" className={`rd-swatch hl-${c}`} title={uiText("{0}色划线", colorLabel(c)) + (c === "yellow" ? " (H)" : "")} aria-label={uiText("{0}色划线", colorLabel(c))} onMouseDown={(e) => e.preventDefault()} onClick={() => addHighlight(c)} />)}
          </div>
          <span className="rd-sep" />
          <button type="button" className="rd-poptool" onMouseDown={(e) => e.preventDefault()} onClick={() => addHighlight("yellow", true)} title={uiText("划线并写笔记 (N)")}><NotebookPen className="ico" /><span>{uiText("笔记")}</span></button>
          <button type="button" className="rd-poptool" onMouseDown={(e) => e.preventDefault()} onClick={() => { void copy(pop.sel.text).then((ok) => kit.flash(ok ? uiText("已复制") : uiText("复制不了"))); setPop(null); }} title={uiText("复制")}><Copy className="ico" /></button>
        </Pop>
      )}
      {pop?.kind === "mark" && markPop && <MarkPop at={pop.at} h={markPop} editing={!!pop.editing} onClose={() => setPop(null)} />}
    </div>
  );
}

function Summary({ a, onAsk, onFetch, hasText }: { a: ArticleRec; onAsk: () => void; onFetch: () => void; hasText: boolean }) {
  const d = a.data;
  const sug = suggestedNotIn(d);
  const summary = str(d.summary).trim();
  if (!summary && !str(d.why) && !sug.length) {
    if (!hasText) return null;
    return (
      <div className="rd-summary is-empty">
        <Sparkles className="ico" />
        <span>{d.process === "working" ? uiText("agent 正在写摘要…") : d.process === "queued" ? uiText("等 agent 写摘要、推荐标签") : uiText("还没有摘要")}</span>
        <span className="rl-gap" />
        <button type="button" className="link-btn" onClick={onAsk}>{d.process === "queued" ? uiText("提醒 agent") : uiText("请 agent 写摘要")}</button>
      </div>
    );
  }
  return (
    <section className="rd-summary" aria-label={uiText("摘要")}>
      <div className="rd-summary-head">
        <Sparkles className="ico" /><span>{uiText("摘要")}</span>
        {str(d.processed_by) && <span className="faint">· {str(d.processed_by)}{d.processed_at ? ` · ${when(d.processed_at)}` : ""}</span>}
        <span className="rl-gap" />
        {canFetch() && !hasText && <button type="button" className="link-btn" onClick={onFetch}>{uiText("取正文")}</button>}
        <button type="button" className="link-btn" onClick={onAsk} title={uiText("请 agent 重新取正文、写摘要")}><RefreshCw className="ico" />{uiText("重新处理")}</button>
      </div>
      {summary && summary.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
      {str(d.why) && <p className="rd-why">{str(d.why)}</p>}
      {sug.length > 0 && (
        <div className="rd-sug">
          <span className="faint">{uiText("推荐标签")}</span>
          {sug.map((t) => <button key={t} type="button" className="rd-sug-tag" title={uiText("加上 #{0}", t)} onClick={() => patch(a.id, { tags: [...list(a.data.tags), t] })}><Plus className="ico" />{t}</button>)}
          {sug.length > 1 && <button type="button" className="link-btn" onClick={() => patch(a.id, { tags: [...list(a.data.tags), ...sug] })}>{uiText("全部加上")}</button>}
        </div>
      )}
    </section>
  );
}

function MarkPop({ at, h, editing, onClose }: { at: Anchor; h: HighlightRec; editing: boolean; onClose: () => void }) {
  const [note, setNote] = useState(str(h.data.note));
  const [edit, setEdit] = useState(editing || !!str(h.data.note));
  const put = (p: Partial<HighlightRec["data"]>) => { const cur = highlights.get(h.id); if (cur) void kit.track(highlights.put({ ...cur.data, ...p }, h.id)); };
  const close = () => { if (note !== str(h.data.note)) put({ note: note.trim() }); onClose(); };
  return (
    <Pop at={at} align="center" onClose={close} width={edit ? 300 : undefined} className="rd-markpop">
      <div className="rd-markpop-row">
        <div className="rd-colors" role="group" aria-label={uiText("划线颜色")}>
          {COLORS.map((c) => <button key={c} type="button" className={`rd-swatch hl-${c}${(h.data.color || "yellow") === c ? " is-on" : ""}`} aria-label={uiText("{0}色划线", colorLabel(c))} aria-pressed={(h.data.color || "yellow") === c} onClick={() => put({ color: c })} />)}
        </div>
        <span className="rd-sep" />
        {!edit && <button type="button" className="rd-poptool" onClick={() => setEdit(true)}><NotebookPen className="ico" /><span>{uiText("笔记")}</span></button>}
        <button type="button" className="rd-poptool" title={uiText("复制")} aria-label={uiText("复制")} onClick={() => { void copy(str(h.data.text)).then((ok) => kit.flash(ok ? uiText("已复制") : uiText("复制不了"))); }}><Copy className="ico" /></button>
        <button type="button" className="rd-poptool rd-copy-highlight" title={uiText("复制划线直达链接")} aria-label={uiText("复制划线直达链接")} onClick={() => void copyReadingLink(str(h.data.article), h.id)}><Link2 className="ico" /></button>
        <button type="button" className="rd-poptool is-danger" title={uiText("删除划线")} aria-label={uiText("删除划线")} onClick={() => {
          const saved = h.data;
          void kit.track(highlights.remove(h.id));
          kit.flash(uiText("删除了一处划线"), () => void kit.track(highlights.put(saved, h.id)));
          onClose();
        }}><Trash2 className="ico" /></button>
      </div>
      {edit && (
        <textarea className="rd-note-input" autoFocus rows={3} value={note} placeholder={uiText("写点想法…（⌘↵ 保存）")} aria-label={uiText("笔记")}
          onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); close(); } }} />
      )}
    </Pop>
  );
}

function Panel({ id, hs, onJump, onClose, onExport }: { id: string; hs: HighlightRec[]; onJump: (hid: string) => void; onClose: () => void; onExport: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const a = articles.get(id);
  return (
    <aside className="rd-panel" aria-label={uiText("划线与笔记")}>
      <div className="rd-panel-head">
        <span className="rd-panel-title">{uiText("划线与笔记")}<span className="rl-count">{hs.length}</span></span>
        <span className="rl-gap" />
        <button type="button" className="icon-btn" disabled={!hs.length} title={uiText("复制为 Markdown")} aria-label={uiText("复制为 Markdown")} onClick={() => void copy(highlightsMarkdown(id)).then((ok) => kit.flash(ok ? uiText("已复制 Markdown") : uiText("复制不了")))}><Copy className="ico" /></button>
        <button type="button" className="icon-btn" disabled={!hs.length} title={uiText("导出 Markdown")} aria-label={uiText("导出 Markdown")} onClick={onExport}><Download className="ico" /></button>
        <button type="button" className="icon-btn" title={uiText("关上")} aria-label={uiText("关上")} onClick={onClose}><X className="ico" /></button>
      </div>
      {str(a?.data.note) && <div className="rd-panel-note"><span className="faint">{uiText("备注")}</span>{str(a?.data.note)}</div>}
      {!hs.length && <div className="rd-panel-empty">{uiText("选中一段文字就能划线，再写上你的想法。")}<br /><span className="faint">{uiText("快捷键：选中后按 H 划线，N 写笔记")}</span></div>}
      <div className="rd-panel-list">
        {hs.map((h) => (
          <div key={h.id} className={`rd-hl is-${h.data.color || "yellow"}`}>
            <button type="button" className="rd-hl-text" onClick={() => onJump(h.id)}>{str(h.data.text)}</button>
            {editing === h.id ? (
              <textarea className="rd-note-input" autoFocus rows={3} value={draft} aria-label={uiText("笔记")} placeholder={uiText("写点想法…（⌘↵ 保存）")} onChange={(e) => setDraft(e.target.value)}
                onBlur={() => { const cur = highlights.get(h.id); if (cur && draft !== str(cur.data.note)) void kit.track(highlights.put({ ...cur.data, note: draft.trim() }, h.id)); setEditing(null); }}
                onKeyDown={(e) => { if ((e.key === "Enter" && (e.metaKey || e.ctrlKey)) || e.key === "Escape") { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />
            ) : str(h.data.note) ? <button type="button" className="rd-hl-note" onClick={() => { setDraft(str(h.data.note)); setEditing(h.id); }}>{str(h.data.note)}</button>
              : <button type="button" className="rd-hl-add" onClick={() => { setDraft(""); setEditing(h.id); }}><NotebookPen className="ico" />{uiText("写笔记")}</button>}
            <div className="rd-hl-meta"><span>{[str(h.data.by), when(h.data.created)].filter(Boolean).join(" · ")}</span><button type="button" className="icon-btn" title={uiText("复制划线直达链接")} aria-label={uiText("复制划线直达链接")} onClick={() => void copyReadingLink(id, h.id)}><Link2 className="ico" /></button></div>
          </div>
        ))}
      </div>
    </aside>
  );
}

function Appearance({ at, prefs, set, onClose }: { at: Anchor; prefs: ReaderPrefs; set: (p: Partial<ReaderPrefs>) => void; onClose: () => void }) {
  const seg = <T extends string>(value: T, opts: [T, string][], f: (v: T) => void, label: string) => (
    <div className="seg rd-seg" role="radiogroup" aria-label={label}>
      {opts.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "is-on" : ""} onClick={() => f(v)}>{l}</button>)}
    </div>
  );
  return (
    <Pop at={at} align="right" width={272} onClose={onClose}>
      <div className="rd-appearance">
        <div className="rd-themes" role="radiogroup" aria-label={uiText("纸张")}>
          {(["auto", "paper", "sepia", "night"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={prefs.theme === t} className={`rd-theme is-${t}${prefs.theme === t ? " is-on" : ""}`} onClick={() => set({ theme: t })}>
              <span className="rd-theme-swatch">Aa</span>
              <span>{{ auto: uiText("跟随"), paper: uiText("白纸"), sepia: uiText("暖黄"), night: uiText("夜间") }[t]}</span>
            </button>
          ))}
        </div>
        <div className="rd-ap-row"><span>{uiText("字体")}</span>{seg(prefs.font, [["serif", uiText("衬线")], ["sans", uiText("无衬线")]], (v) => set({ font: v }), uiText("字体"))}</div>
        <div className="rd-ap-row">
          <span>{uiText("字号")}</span>
          <div className="rd-stepper">
            <button type="button" className="icon-btn" aria-label={uiText("小一点")} onClick={() => set({ size: Math.max(14, prefs.size - 1) })}>A−</button>
            <span className="rd-stepper-v">{prefs.size}</span>
            <button type="button" className="icon-btn" aria-label={uiText("大一点")} onClick={() => set({ size: Math.min(26, prefs.size + 1) })}>A+</button>
          </div>
        </div>
        <div className="rd-ap-row"><span>{uiText("行距")}</span>{seg(String(prefs.leading) as string, [["1.5", uiText("紧")], ["1.75", uiText("适中")], ["2", uiText("松")]], (v) => set({ leading: Number(v) }), uiText("行距"))}</div>
        <div className="rd-ap-row"><span>{uiText("宽度")}</span>{seg(prefs.width, [["narrow", uiText("窄")], ["medium", uiText("中")], ["wide", uiText("较宽")]], (v) => set({ width: v }), uiText("宽度"))}</div>
      </div>
    </Pop>
  );
}

