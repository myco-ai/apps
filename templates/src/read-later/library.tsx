// The library: where saved things wait. A sidebar of places (inbox, later,
// archive, favourites, highlights, tags), tonight's three, and the list
// itself as rows or cards, with selection for doing many at once.
import { useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
  Archive, ArrowUpDown, BookOpen, Bot, CalendarClock, Check, CircleCheck, Clock, Copy, Download, Ellipsis, ExternalLink, Highlighter,
  Inbox, Keyboard, LayoutGrid, LayoutList, Library, ListFilter, Menu, Plus, RefreshCw, Search, Sparkles, Square, SquareCheck, Star, Tag, Trash2, Upload, X,
} from "lucide-react";
import { t as uiText } from "../_lib/i18n";
import {
  allTags, articles, highlights, isStale, kit, lengthOf, list, minutesOf, num, readStateOf, siteOf, str, textOf, titleOf, tonight,
  type ArticleRec, type Length, type ReadState, type Status,
} from "./model";
import { Cover, Pop, SiteMark, mins, rectOf, when, type Anchor } from "./ui";
import { appName } from "./io";

export type Nav = { kind: "inbox" | "later" | "archive" | "favorites" | "all" | "highlights" | "tag"; tag?: string };
export type Sort = "added-desc" | "added-asc" | "short" | "long" | "site" | "opened";
export type Filters = { read?: ReadState | ""; length?: Length | ""; stale?: boolean; pending?: boolean };

export const navTitle = (n: Nav) => n.kind === "tag" ? `#${n.tag}` : {
  inbox: uiText("收件箱"), later: uiText("稍后读"), archive: uiText("归档"), favorites: uiText("收藏夹"), all: uiText("全部"), highlights: uiText("划线"),
}[n.kind];
export const statusText = (s: unknown) => s === "archive" ? uiText("归档") : s === "later" ? uiText("稍后读") : uiText("收件箱");

const inNav = (a: ArticleRec, n: Nav) => {
  const s = (a.data.status || "inbox") as Status;
  switch (n.kind) {
    case "inbox": return s === "inbox";
    case "later": return s === "later";
    case "archive": return s === "archive";
    case "favorites": return !!a.data.favorite;
    case "tag": return list(a.data.tags).includes(n.tag || "");
    default: return true;
  }
};
/** Search: every word somewhere in the title, site, address, author,
 *  summary, tags, note, highlights or (once loaded) the saved text. */
export function matches(a: ArticleRec, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const d = a.data;
  const hay = [titleOf(d), siteOf(d), str(d.url), str(d.author), str(d.excerpt), str(d.summary), str(d.why), list(d.tags).join(" "), str(d.note),
    highlights.rows.filter((h) => h.data.article === a.id).map((h) => `${str(h.data.text)} ${str(h.data.note)}`).join(" ")].join(" \n ").toLowerCase();
  let text: string | null = null;
  return words.every((w) => {
    const word = w.replace(/^#/, "");
    if (w.startsWith("#")) return list(d.tags).some((t) => t.toLowerCase() === word);
    if (hay.includes(word)) return true;
    if (text === null) text = textOf(a.id).toLowerCase();
    return text.includes(word);
  });
}
export function visible(n: Nav, q: string, f: Filters, sort: Sort) {
  const now = Date.now();
  const rows = articles.rows.filter((a) => (q.trim() ? true : inNav(a, n)) && matches(a, q)
    && (!f.read || readStateOf(a.data) === f.read) && (!f.length || lengthOf(a.data) === f.length)
    && (!f.stale || isStale(a.data, now)) && (!f.pending || ["queued", "working", "failed"].includes(str(a.data.process))));
  const added = (a: ArticleRec) => str(a.data.added_at);
  const m = (a: ArticleRec) => minutesOf(a.data) || 9999;
  return rows.sort((a, b) => {
    switch (sort) {
      case "added-asc": return added(a).localeCompare(added(b));
      case "short": return m(a) - m(b) || added(b).localeCompare(added(a));
      case "long": return (minutesOf(b.data) || 0) - (minutesOf(a.data) || 0) || added(b).localeCompare(added(a));
      case "site": return siteOf(a.data).localeCompare(siteOf(b.data)) || added(b).localeCompare(added(a));
      case "opened": return str(b.data.opened_at).localeCompare(str(a.data.opened_at)) || added(b).localeCompare(added(a));
      default: return added(b).localeCompare(added(a));
    }
  });
}

// ---- the sidebar ----
export function Sidebar({ nav, setNav, onAdd, onDialog }: { nav: Nav; setNav: (n: Nav) => void; onAdd: () => void; onDialog: (d: "import" | "export" | "digest" | "keys") => void }) {
  const count = (s: Status) => articles.rows.filter((a) => (a.data.status || "inbox") === s).length;
  const tags = allTags();
  const [allShown, setAllShown] = useState(false);
  const item = (n: Nav, icon: ReactNode, label: string, c?: number, key?: string) => (
    <button key={key} type="button" className={`rl-nav${nav.kind === n.kind && nav.tag === n.tag ? " is-on" : ""}`} onClick={() => setNav(n)}>
      {icon}<span className="rl-nav-label">{label}</span>{c ? <span className="rl-n">{c}</span> : null}
    </button>
  );
  return (
    <aside className="rl-side">
      <div className="rl-brand"><span className="rl-brand-mark"><BookOpen className="ico" /></span><span>{appName()}</span></div>
      <button type="button" className="btn btn-primary rl-save" onClick={onAdd}><Plus className="ico" />{uiText("保存链接")}<kbd>A</kbd></button>
      <nav className="rl-navs" aria-label={uiText("书架")}>
        {item({ kind: "inbox" }, <Inbox className="ico" />, uiText("收件箱"), count("inbox"))}
        {item({ kind: "later" }, <Clock className="ico" />, uiText("稍后读"), count("later"))}
        {item({ kind: "archive" }, <Archive className="ico" />, uiText("归档"))}
        {item({ kind: "favorites" }, <Star className="ico" />, uiText("收藏夹"), articles.rows.filter((a) => a.data.favorite).length)}
        {item({ kind: "highlights" }, <Highlighter className="ico" />, uiText("划线"), highlights.rows.length)}
        {item({ kind: "all" }, <Library className="ico" />, uiText("全部"))}
      </nav>
      {tags.length > 0 && <div className="rl-sec">{uiText("标签")}</div>}
      <div className="rl-tags">
        {(allShown ? tags : tags.slice(0, 10)).map(([t, n]) => item({ kind: "tag", tag: t }, <Tag className="ico" />, t, n, t))}
        {tags.length > 10 && <button type="button" className="rl-nav is-more" onClick={() => setAllShown(!allShown)}><span className="rl-nav-label">{allShown ? uiText("收起") : uiText("更多标签（{0}）", tags.length - 10)}</span></button>}
      </div>
      <div className="rl-side-foot">
        <button type="button" className="rl-nav" onClick={() => onDialog("digest")}><CalendarClock className="ico" /><span className="rl-nav-label">{uiText("每日推荐")}</span></button>
        <button type="button" className="rl-nav" onClick={() => onDialog("import")}><Upload className="ico" /><span className="rl-nav-label">{uiText("导入")}</span></button>
        <button type="button" className="rl-nav" onClick={() => onDialog("export")}><Download className="ico" /><span className="rl-nav-label">{uiText("导出")}</span></button>
        <button type="button" className="rl-nav" onClick={() => onDialog("keys")}><Keyboard className="ico" /><span className="rl-nav-label">{uiText("快捷键")}</span><kbd>?</kbd></button>
        <div className="rl-state">{!kit.canEdit ? uiText("只能看") : kit.pending ? uiText("正在保存…") : kit.failed ? uiText("没保存上") : uiText("已保存")}</div>
      </div>
    </aside>
  );
}

// ---- one entry ----
function Progress({ a }: { a: ArticleRec }) {
  const st = readStateOf(a.data);
  if (st === "finished") return <span className="rl-done" title={uiText("读完了")}><CircleCheck className="ico" /></span>;
  if (st === "unread") return null;
  const p = Math.round(num(a.data.progress) * 100);
  const r = 7, c = 2 * Math.PI * r;
  return (
    <span className="rl-ring" title={uiText("读到 {0}%", p)} aria-label={uiText("读到 {0}%", p)}>
      <svg width="14" height="14" viewBox="0 0 18 18"><circle cx="9" cy="9" r={r} className="rl-ring-bg" /><circle cx="9" cy="9" r={r} className="rl-ring-fg" strokeDasharray={`${(c * p) / 100} ${c}`} transform="rotate(-90 9 9)" /></svg>
      <span>{p}%</span>
    </span>
  );
}
export function ProcessDot({ a }: { a: ArticleRec }) {
  const p = str(a.data.process);
  if (!p || p === "done") return null;
  const text = p === "queued" ? (textOf(a.id) || num(a.data.words) ? uiText("等 agent 写摘要") : uiText("等待取正文")) : p === "working" ? uiText("正在处理") : uiText("没取到：{0}", str(a.data.process_note) || uiText("原因不明"));
  return <span className={`rl-proc is-${p}`} title={text}><span className={`dot ${p === "working" ? "working" : p === "failed" ? "failed" : "offline"}`} /><span className="rl-proc-text">{p === "failed" ? uiText("没取到") : p === "working" ? uiText("处理中") : uiText("排队中")}</span></span>;
}
function Meta({ a, showStatus }: { a: ArticleRec; showStatus?: boolean }) {
  const d = a.data;
  const bits = [siteOf(d), mins(minutesOf(d)), when(d.added_at)].filter(Boolean);
  return (
    <div className="rl-meta">
      <span className="rl-meta-text">{bits.join(" · ")}</span>
      {showStatus && <span className="rl-chip">{statusText(d.status)}</span>}
      {list(d.tags).slice(0, 3).map((t) => <span key={t} className="rl-tag">#{t}</span>)}
      <ProcessDot a={a} />
    </div>
  );
}
type RowProps = {
  a: ArticleRec; selected: boolean; focused: boolean; selecting: boolean; showStatus: boolean;
  onOpen: () => void; onSelect: (e: ReactMouseEvent) => void; onMenu: (at: Anchor) => void; onAct: (act: "archive" | "later" | "inbox" | "favorite") => void;
};
export function Row({ a, selected, focused, selecting, showStatus, onOpen, onSelect, onMenu, onAct }: RowProps) {
  const d = a.data;
  const line = str(d.summary) || str(d.excerpt);
  const finished = readStateOf(d) === "finished";
  return (
    <div className={`rl-row${selected ? " is-sel" : ""}${focused ? " is-focus" : ""}${finished ? " is-finished" : ""}`} data-id={a.id} role="option" aria-selected={selected}
      onClick={(e) => { if (selecting || e.metaKey || e.ctrlKey || e.shiftKey) onSelect(e); else onOpen(); }}
      onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY, w: 0, h: 0 }); }}>
      <button type="button" className="rl-check" aria-label={selected ? uiText("取消选择") : uiText("选择")} onClick={(e) => { e.stopPropagation(); onSelect(e); }}>
        {selected ? <SquareCheck className="ico" /> : <Square className="ico" />}
      </button>
      <span className="rl-row-mark"><SiteMark a={d} size={20} /></span>
      <div className="rl-row-main">
        <div className="rl-row-title">{d.favorite && <Star className="ico rl-star" aria-label={uiText("已收藏的文章")} />}<span>{titleOf(d)}</span></div>
        {line && <div className="rl-row-line">{line}</div>}
        <Meta a={a} showStatus={showStatus} />
      </div>
      <div className="rl-row-side">
        <Progress a={a} />
        <div className="rl-row-acts" onClick={(e) => e.stopPropagation()}>
          {d.status !== "later" && d.status !== "archive" && <button type="button" className="icon-btn" title={uiText("稍后读 (L)")} aria-label={uiText("稍后读")} onClick={() => onAct("later")}><Clock className="ico" /></button>}
          {d.status === "archive"
            ? <button type="button" className="icon-btn" title={uiText("移回收件箱 (I)")} aria-label={uiText("移回收件箱")} onClick={() => onAct("inbox")}><Inbox className="ico" /></button>
            : <button type="button" className="icon-btn" title={uiText("归档 (E)")} aria-label={uiText("归档")} onClick={() => onAct("archive")}><Archive className="ico" /></button>}
          <button type="button" className={`icon-btn${d.favorite ? " is-on" : ""}`} title={uiText("收藏 (S)")} aria-label={uiText("设为收藏")} aria-pressed={!!d.favorite} onClick={() => onAct("favorite")}><Star className="ico" /></button>
          <button type="button" className="icon-btn" title={uiText("更多")} aria-label={uiText("更多")} onClick={(e) => onMenu(rectOf(e.currentTarget))}><Ellipsis className="ico" /></button>
        </div>
      </div>
    </div>
  );
}
export function Card({ a, selected, focused, selecting, showStatus, onOpen, onSelect, onMenu }: RowProps) {
  const d = a.data;
  const p = Math.round(num(d.progress) * 100);
  return (
    <div className={`rl-card${selected ? " is-sel" : ""}${focused ? " is-focus" : ""}`} data-id={a.id} role="option" aria-selected={selected}
      onClick={(e) => { if (selecting || e.metaKey || e.ctrlKey || e.shiftKey) onSelect(e); else onOpen(); }}
      onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY, w: 0, h: 0 }); }}>
      <Cover a={d} />
      <button type="button" className="rl-check is-card" aria-label={selected ? uiText("取消选择") : uiText("选择")} onClick={(e) => { e.stopPropagation(); onSelect(e); }}>
        {selected ? <SquareCheck className="ico" /> : <Square className="ico" />}
      </button>
      <div className="rl-card-body">
        <div className="rl-card-site"><SiteMark a={d} size={14} /><span>{siteOf(d)}</span>{d.favorite && <Star className="ico rl-star" />}</div>
        <div className="rl-card-title">{titleOf(d)}</div>
        <div className="rl-card-foot">
          <span>{[mins(minutesOf(d)), when(d.added_at)].filter(Boolean).join(" · ")}</span>
          {showStatus && <span className="rl-chip">{statusText(d.status)}</span>}
          <ProcessDot a={a} />
          <button type="button" className="icon-btn rl-card-more" aria-label={uiText("更多")} title={uiText("更多")} onClick={(e) => { e.stopPropagation(); onMenu(rectOf(e.currentTarget)); }}><Ellipsis className="ico" /></button>
        </div>
      </div>
      {p > 2 && <div className="rl-card-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, p)}%` }} /></div>}
    </div>
  );
}

// ---- tonight, and the month-old nudge ----
export function Tonight({ onOpen, onDigest }: { onOpen: (id: string) => void; onDigest: () => void }) {
  const t = tonight();
  if (t.ids.length < 2) return null;
  const total = t.ids.reduce((s, id) => s + minutesOf(articles.get(id)!.data), 0);
  return (
    <section className="rl-tonight" aria-label={uiText("今晚读这 3 篇")}>
      <div className="rl-tonight-head">
        <div>
          <div className="rl-tonight-title"><Sparkles className="ico" />{uiText("今晚读这 {0} 篇", t.ids.length)}<span className="faint">· {uiText("共 {0} 分钟", total)}</span></div>
          <div className="rl-tonight-note">{t.from ? (str(t.from.data.note) || uiText("{0} 挑的", str(t.from.data.by) || "agent")) : uiText("按等待时间和篇幅挑的。让 agent 每天替你挑：")}{!t.from && <button type="button" className="link-btn" onClick={onDigest}>{uiText("设置")}</button>}</div>
        </div>
      </div>
      <div className="rl-tonight-list">
        {t.ids.map((id, i) => {
          const a = articles.get(id)!;
          return (
            <button key={id} type="button" className="rl-pick" onClick={() => onOpen(id)}>
              <span className="rl-pick-n">{i + 1}</span>
              <span className="rl-pick-main">
                <span className="rl-pick-title">{titleOf(a.data)}</span>
                <span className="rl-pick-meta">{[siteOf(a.data), mins(minutesOf(a.data))].filter(Boolean).join(" · ")}</span>
                {(t.reasons[id] || str(a.data.why)) && <span className="rl-pick-why">{t.reasons[id] || str(a.data.why)}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ---- the menus ----
export type Act = "open" | "original" | "inbox" | "later" | "archive" | "favorite" | "tags" | "edit" | "copy" | "copy-md" | "fetch" | "agent" | "delete";
export function ArticleMenu({ at, a, canFetch, onClose, onAct }: { at: Anchor; a: ArticleRec; canFetch: boolean; onClose: () => void; onAct: (act: Act) => void }) {
  const d = a.data;
  const item = (act: Act, icon: ReactNode, label: string, extra = "") => (
    <button type="button" className={`menu-item${act === "delete" ? " is-danger" : ""}`} onClick={() => { onClose(); onAct(act); }}>{icon}<span>{label}</span>{extra && <kbd>{extra}</kbd>}</button>
  );
  return (
    <Pop at={at} onClose={onClose} width={236}>
      <div className="menu">
        {item("open", <BookOpen className="ico" />, uiText("打开阅读"), "↵")}
        {item("original", <ExternalLink className="ico" />, uiText("打开原网页"))}
        <div className="menu-sep" />
        {d.status !== "inbox" && d.status && item("inbox", <Inbox className="ico" />, uiText("移回收件箱"), "I")}
        {d.status !== "later" && item("later", <Clock className="ico" />, uiText("稍后读"), "L")}
        {d.status !== "archive" && item("archive", <Archive className="ico" />, uiText("归档"), "E")}
        {item("favorite", <Star className="ico" />, d.favorite ? uiText("取消收藏") : uiText("设为收藏"), "S")}
        {item("tags", <Tag className="ico" />, uiText("标签…"), "T")}
        {item("edit", <ListFilter className="ico" />, uiText("编辑标题和备注…"))}
        <div className="menu-sep" />
        {item("copy", <Copy className="ico" />, uiText("复制链接"))}
        {item("copy-md", <Copy className="ico" />, uiText("复制为 Markdown 链接"))}
        {canFetch && item("fetch", <RefreshCw className="ico" />, uiText("在这里取正文"))}
        {item("agent", <Bot className="ico" />, str(d.summary) ? uiText("请 agent 重新处理") : uiText("请 agent 处理"))}
        <div className="menu-sep" />
        {item("delete", <Trash2 className="ico" />, uiText("删除"), "#")}
      </div>
    </Pop>
  );
}

export function TagPicker({ at, value, mixed = [], onChange, onClose }: { at: Anchor; value: string[]; mixed?: string[]; onChange: (add: string[], remove: string[]) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [at2, setAt2] = useState(0);
  const all = allTags().map(([t]) => t);
  const shown = all.filter((t) => !q.trim() || t.toLowerCase().includes(q.trim().toLowerCase()));
  const fresh = q.trim().replace(/^#/, "");
  const options = fresh && !all.some((t) => t.toLowerCase() === fresh.toLowerCase()) ? [...shown, fresh] : shown;
  const toggle = (t: string) => { if (value.includes(t)) onChange([], [t]); else onChange([t], []); setQ(""); };
  return (
    <Pop at={at} onClose={onClose} width={250} className="rl-tagpick">
      <input className="rl-tagpick-q" autoFocus placeholder={uiText("找一个标签，或者新建")} value={q} aria-label={uiText("标签")}
        onChange={(e) => { setQ(e.target.value); setAt2(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt2((i) => Math.min(options.length - 1, i + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt2((i) => Math.max(0, i - 1)); }
          else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (options[at2]) toggle(options[at2]); }
        }} />
      <div className="rl-tagpick-list" role="listbox">
        {options.map((t, i) => (
          <button key={t} type="button" role="option" aria-selected={value.includes(t)} className={`menu-item${i === at2 ? " is-at" : ""}`} onMouseEnter={() => setAt2(i)} onClick={() => toggle(t)}>
            <span className="rl-tick">{value.includes(t) ? <Check className="ico" /> : mixed.includes(t) ? "–" : null}</span>
            <span>{all.includes(t) ? `#${t}` : uiText("新建 #{0}", t)}</span>
          </button>
        ))}
        {!options.length && <div className="rl-tagpick-empty">{uiText("还没有标签，输入一个新建")}</div>}
      </div>
    </Pop>
  );
}

// ---- the list's header ----
export function ListHead({ nav, count, q, setQ, sort, setSort, filters, setFilters, layout, setLayout, selecting, setSelecting, onMenu, onAdd, narrow, searchRef }: {
  nav: Nav; count: number; q: string; setQ: (q: string) => void; sort: Sort; setSort: (s: Sort) => void; filters: Filters; setFilters: (f: Filters) => void;
  layout: "list" | "cards"; setLayout: (l: "list" | "cards") => void; selecting: boolean; setSelecting: (v: boolean) => void; onMenu: () => void; onAdd: () => void; narrow: boolean;
  searchRef: React.RefObject<HTMLInputElement>;
}) {
  const [pop, setPop] = useState<null | { kind: "sort" | "filter"; at: Anchor }>(null);
  const nFilters = [filters.read, filters.length, filters.stale, filters.pending].filter(Boolean).length;
  const sorts: [Sort, string][] = [["added-desc", uiText("最新保存")], ["added-asc", uiText("最早保存")], ["short", uiText("最短的先")], ["long", uiText("最长的先")], ["opened", uiText("最近打开")], ["site", uiText("按网站")]];
  const chip = (on: boolean, label: string, f: () => void) => <button type="button" className={`rl-fchip${on ? " is-on" : ""}`} aria-pressed={on} onClick={f}>{label}</button>;
  return (
    <header className="rl-head">
      <div className="rl-head-row">
        {narrow && <button type="button" className="icon-btn rl-menu-btn" aria-label={uiText("菜单")} title={uiText("菜单")} onClick={onMenu}><Menu className="ico" /></button>}
        <h1 className="rl-h1">{q.trim() ? uiText("搜索") : navTitle(nav)}<span className="rl-count">{count}</span></h1>
        <span className="rl-gap" />
        <label className="rl-search">
          <Search className="ico" />
          <input ref={searchRef} value={q} placeholder={uiText("搜索标题、网站、全文")} aria-label={uiText("搜索")} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); (e.target as HTMLInputElement).blur(); } if (e.key === "Enter" || e.key === "ArrowDown") (e.target as HTMLInputElement).blur(); }} />
          {q ? <button type="button" className="rl-search-x" aria-label={uiText("清除搜索")} onClick={() => setQ("")}><X className="ico" /></button> : <kbd>/</kbd>}
        </label>
        <button type="button" className={`icon-btn${sort !== "added-desc" ? " is-on" : ""}`} title={uiText("排序")} aria-label={uiText("排序")} onClick={(e) => setPop({ kind: "sort", at: rectOf(e.currentTarget) })}><ArrowUpDown className="ico" /></button>
        <button type="button" className={`icon-btn${nFilters ? " is-on" : ""}`} title={uiText("筛选")} aria-label={uiText("筛选")} onClick={(e) => setPop({ kind: "filter", at: rectOf(e.currentTarget) })}><ListFilter className="ico" />{nFilters ? <span className="rl-badge">{nFilters}</span> : null}</button>
        <div className="seg rl-layout" role="radiogroup" aria-label={uiText("显示方式")}>
          <button type="button" role="radio" aria-checked={layout === "list"} className={layout === "list" ? "is-on" : ""} title={uiText("列表 (V)")} aria-label={uiText("列表")} onClick={() => setLayout("list")}><LayoutList className="ico" /></button>
          <button type="button" role="radio" aria-checked={layout === "cards"} className={layout === "cards" ? "is-on" : ""} title={uiText("卡片 (V)")} aria-label={uiText("卡片")} onClick={() => setLayout("cards")}><LayoutGrid className="ico" /></button>
        </div>
        <button type="button" className={`icon-btn${selecting ? " is-on" : ""}`} title={uiText("多选 (X)")} aria-label={uiText("选择多篇")} aria-pressed={selecting} onClick={() => setSelecting(!selecting)}><SquareCheck className="ico" /></button>
        {narrow && <button type="button" className="btn btn-primary rl-add-narrow" aria-label={uiText("保存链接")} title={uiText("保存链接")} onClick={onAdd}><Plus className="ico" /></button>}
      </div>
      {nFilters > 0 && (
        <div className="rl-active-filters">
          {filters.read && chip(true, { unread: uiText("没读"), reading: uiText("读到一半"), finished: uiText("读完了") }[filters.read], () => setFilters({ ...filters, read: "" }))}
          {filters.length && chip(true, { short: uiText("5 分钟内"), medium: uiText("5–15 分钟"), long: uiText("15 分钟以上") }[filters.length], () => setFilters({ ...filters, length: "" }))}
          {filters.stale && chip(true, uiText("等了一个多月"), () => setFilters({ ...filters, stale: false }))}
          {filters.pending && chip(true, uiText("待处理"), () => setFilters({ ...filters, pending: false }))}
          <button type="button" className="link-btn" onClick={() => setFilters({})}>{uiText("清除筛选")}</button>
        </div>
      )}
      {pop?.kind === "sort" && (
        <Pop at={pop.at} align="right" onClose={() => setPop(null)} width={180}>
          <div className="menu">{sorts.map(([s, label]) => <button key={s} type="button" className="menu-item" onClick={() => { setSort(s); setPop(null); }}><span className="rl-tick">{sort === s && <Check className="ico" />}</span><span>{label}</span></button>)}</div>
        </Pop>
      )}
      {pop?.kind === "filter" && (
        <Pop at={pop.at} align="right" onClose={() => setPop(null)} width={260}>
          <div className="rl-filter">
            <div className="rl-filter-label">{uiText("读到哪")}</div>
            <div className="rl-filter-row">
              {chip(filters.read === "unread", uiText("没读"), () => setFilters({ ...filters, read: filters.read === "unread" ? "" : "unread" }))}
              {chip(filters.read === "reading", uiText("读到一半"), () => setFilters({ ...filters, read: filters.read === "reading" ? "" : "reading" }))}
              {chip(filters.read === "finished", uiText("读完了"), () => setFilters({ ...filters, read: filters.read === "finished" ? "" : "finished" }))}
            </div>
            <div className="rl-filter-label">{uiText("篇幅")}</div>
            <div className="rl-filter-row">
              {chip(filters.length === "short", uiText("5 分钟内"), () => setFilters({ ...filters, length: filters.length === "short" ? "" : "short" }))}
              {chip(filters.length === "medium", uiText("5–15 分钟"), () => setFilters({ ...filters, length: filters.length === "medium" ? "" : "medium" }))}
              {chip(filters.length === "long", uiText("15 分钟以上"), () => setFilters({ ...filters, length: filters.length === "long" ? "" : "long" }))}
            </div>
            <div className="rl-filter-label">{uiText("其他")}</div>
            <div className="rl-filter-row">
              {chip(!!filters.stale, uiText("等了一个多月"), () => setFilters({ ...filters, stale: !filters.stale }))}
              {chip(!!filters.pending, uiText("待处理"), () => setFilters({ ...filters, pending: !filters.pending }))}
            </div>
          </div>
        </Pop>
      )}
    </header>
  );
}

export function BulkBar({ ids, onAct, onTags, onClear, onAll }: { ids: string[]; onAct: (act: Act) => void; onTags: (at: Anchor) => void; onClear: () => void; onAll: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="rl-bulk" ref={ref} role="toolbar" aria-label={uiText("批量操作")}>
      <span className="rl-bulk-n">{uiText("选了 {0} 篇", ids.length)}</span>
      <button type="button" className="link-btn" onClick={onAll}>{uiText("全选")}</button>
      <span className="rl-gap" />
      <button type="button" className="tool" onClick={() => onAct("inbox")}><Inbox className="ico" /><span>{uiText("收件箱")}</span></button>
      <button type="button" className="tool" onClick={() => onAct("later")}><Clock className="ico" /><span>{uiText("稍后读")}</span></button>
      <button type="button" className="tool" onClick={() => onAct("archive")}><Archive className="ico" /><span>{uiText("归档")}</span></button>
      <button type="button" className="tool" onClick={() => onAct("favorite")}><Star className="ico" /><span>{uiText("设为收藏")}</span></button>
      <button type="button" className="tool" onClick={(e) => onTags(rectOf(e.currentTarget))}><Tag className="ico" /><span>{uiText("标签")}</span></button>
      <button type="button" className="tool" onClick={() => onAct("agent")}><Bot className="ico" /><span>{uiText("请 agent 处理")}</span></button>
      <button type="button" className="tool is-danger" onClick={() => onAct("delete")}><Trash2 className="ico" /><span>{uiText("删除")}</span></button>
      <button type="button" className="icon-btn" aria-label={uiText("取消选择")} title={uiText("取消选择 (Esc)")} onClick={onClear}><X className="ico" /></button>
    </div>
  );
}

export function useStale() {
  const now = Date.now();
  return useMemo(() => articles.rows.filter((a) => isStale(a.data, now)).length, [kit.version]); // eslint-disable-line react-hooks/exhaustive-deps
}
