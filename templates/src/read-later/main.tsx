// 稍后读 (Read later): save links from anywhere (this page, a phone's share
// sheet, a browser, or by telling an agent "稍后读"), read them later in a
// calm reading view, mark what matters. Agents do the tedious part: fetch
// the page (with the person's own logged-in browser when it needs one), keep
// a clean copy, write a summary, suggest tags and pick tonight's three.
import "../_lib/sheet.css";
import "./read-later.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { mount, useKit, Toast } from "../_lib/appkit";
import { t as uiText } from "../_lib/i18n";
import { subscribeAppRoute } from "../_lib/page-route";
import {
  articles, highlights, kit, list, readStateOf, removeArticle, restoreArticle, saveLink, str, texts, titleOf, type ArticleRec, type Status,
} from "./model";
import { parseUrls } from "./io";
import {
  ArticleMenu, BulkBar, Card, ListHead, Row, Sidebar, TagPicker, Tonight, navTitle, useStale, visible,
  type Act, type Filters, type Nav, type Sort,
} from "./library";
import { HighlightsView } from "./highlights";
import { Reader } from "./reader";
import { AddDialog, DigestDialog, EditDialog, ExportDialog, ImportDialog, KeysDialog } from "./dialogs";
import { askAgent, canFetch, fetchHere } from "./process";
import { copy, isTyping, local, useNarrow, type Anchor } from "./ui";
import { readingFragment, readingRoute, resolveReadingRoute } from "./route";

type DialogKind = null | { kind: "add"; text?: string } | { kind: "import" | "export" | "digest" | "keys" } | { kind: "edit"; id: string };

function App() {
  useKit(kit);
  const me = kit.me || "";
  const narrow = useNarrow(860);
  const [nav, setNavState] = useState<Nav>(() => local.get<Nav>("nav", { kind: "inbox" }));
  const [open, setOpen] = useState<string | null>(null);
  const [focusHl, setFocusHl] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const [q, setQ] = useState("");
  const [sort, setSortState] = useState<Sort>(() => local.get<Sort>("sort", "added-desc"));
  const [filters, setFilters] = useState<Filters>({});
  const [layout, setLayoutState] = useState<"list" | "cards">(() => local.get("layout", "list"));
  const [sel, setSel] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const [drawer, setDrawer] = useState(false);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [menu, setMenu] = useState<null | { at: Anchor; id: string }>(null);
  const [tagPop, setTagPop] = useState<null | { at: Anchor; ids: string[] }>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastClicked = useRef<string | null>(null);
  const stale = useStale();

  const replaceRoute = (id?: string, hid?: string) => {
    history.replaceState(history.state, "", location.pathname + location.search + (id ? readingFragment(id, hid) : ""));
  };
  useEffect(() => {
    const navigate = () => {
      try {
        const route = readingRoute(location.hash);
        if (!route) { setOpen(null); setFocusHl(null); return; }
        try { resolveReadingRoute(route, articles.rows, highlights.rows); }
        catch (error) {
          if ((error as Error).message !== "highlight_not_found") throw error;
          setOpen(route.article); setFocusHl(null); replaceRoute(route.article);
          kit.flash(uiText("找不到这条划线，已打开原文章"));
          return;
        }
        setOpen(route.article); setFocusHl(route.highlight || null);
        setFocusRequest(value => value + 1); setMenu(null); setDrawer(false); setDialog(null);
      } catch {
        setOpen(null); setFocusHl(null); replaceRoute();
        kit.flash(uiText("找不到这篇文章"));
      }
    };
    navigate();
    return subscribeAppRoute(navigate);
  }, []);

  const setNav = (n: Nav) => { setNavState(n); local.set("nav", n); setSel([]); setSelecting(false); setCursor(-1); setFilters({}); setQ(""); setDrawer(false); setOpen(null); replaceRoute(); };
  const setSort = (s: Sort) => { setSortState(s); local.set("sort", s); };
  const setLayout = (l: "list" | "cards") => { setLayoutState(l); local.set("layout", l); };

  const rows = useMemo(() => nav.kind === "highlights" && !q ? [] : visible(nav, q, filters, sort), [kit.version, nav, q, filters, sort, texts.loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const order = useRef<string[]>([]);
  if (rows.length) order.current = rows.map((r) => r.id);
  const showStatus = !!q.trim() || ["favorites", "all", "tag"].includes(nav.kind);

  // ---- doing things to entries ----
  const moveTo = (ids: string[], status: Status) => {
    const before = ids.map((id) => [id, articles.get(id)?.data.status] as const);
    for (const id of ids) { const a = articles.get(id); if (a) void kit.track(articles.put({ ...a.data, status, ...(status === "archive" && readStateOf(a.data) !== "finished" ? {} : {}) }, id)); }
    const label = status === "archive" ? uiText("已归档 {0} 篇", ids.length) : status === "later" ? uiText("已移到稍后读：{0} 篇", ids.length) : uiText("已移回收件箱：{0} 篇", ids.length);
    kit.flash(label, () => { for (const [id, s] of before) { const a = articles.get(id); if (a) void kit.track(articles.put({ ...a.data, status: s || "inbox" }, id)); } });
  };
  const favorite = (ids: string[]) => {
    const on = !ids.every((id) => articles.get(id)?.data.favorite);
    for (const id of ids) { const a = articles.get(id); if (a) void kit.track(articles.put({ ...a.data, favorite: on }, id)); }
  };
  const remove = async (ids: string[]) => {
    const saved = await Promise.all(ids.map((id) => removeArticle(id)));
    if (open && ids.includes(open)) { setOpen(null); replaceRoute(); }
    setSel([]);
    kit.flash(ids.length === 1 ? uiText("已删除：{0}", titleOf(saved[0].article?.data || {})) : uiText("已删除 {0} 篇", ids.length), () => saved.forEach(restoreArticle));
  };
  const ask = async (ids: string[]) => kit.flash(await askAgent(ids, kit.page));
  const fetchOne = async (id: string) => {
    if (!canFetch()) { void ask([id]); return; }
    kit.flash(uiText("正在取正文…"));
    try { await fetchHere(id, me); kit.flash(uiText("取好了：{0}", titleOf(articles.get(id)?.data || {}))); } catch (e) { kit.flash((e as Error).message); }
  };
  const act = (act: Act, ids: string[], at?: Anchor) => {
    if (!ids.length) return;
    const a = articles.get(ids[0]);
    switch (act) {
      case "open": openArticle(ids[0]); break;
      case "original": if (a) window.open(str(a.data.url), "_blank", "noopener"); break;
      case "inbox": case "later": case "archive": moveTo(ids, act); break;
      case "favorite": favorite(ids); break;
      case "tags": setTagPop({ at: at || anchorOf(ids[0]), ids }); break;
      case "edit": setDialog({ kind: "edit", id: ids[0] }); break;
      case "copy": if (a) void copy(str(a.data.url)).then((ok) => kit.flash(ok ? uiText("链接已复制") : uiText("复制不了"))); break;
      case "copy-md": if (a) void copy(`[${titleOf(a.data)}](${str(a.data.url)})`).then((ok) => kit.flash(ok ? uiText("已复制 Markdown") : uiText("复制不了"))); break;
      case "fetch": void fetchOne(ids[0]); break;
      case "agent": void ask(ids); break;
      case "delete": void remove(ids); break;
    }
  };
  const anchorOf = (id: string): Anchor => {
    const el = listRef.current?.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!el) return { x: window.innerWidth / 2 - 120, y: 120, w: 0, h: 0 };
    const r = el.getBoundingClientRect();
    return { x: r.right - 260, y: r.top + 8, w: 0, h: r.height - 16 };
  };
  const openArticle = (id: string, hid?: string) => { setOpen(id); setFocusHl(hid || null); setFocusRequest(value => value + 1); setMenu(null); setDrawer(false); replaceRoute(id, hid); };
  const afterSave = (ids: string[], fresh: string[], opts: { fetch: boolean; agent: boolean }) => {
    kit.flash(ids.length === 1 ? (fresh.length ? uiText("已保存") : uiText("已经存过，放回收件箱了")) : uiText("已保存 {0} 篇", ids.length));
    void (async () => {
      if (opts.fetch && canFetch()) for (const id of fresh) { try { await fetchHere(id, me); } catch { /* (left for an agent) */ } }
      if (opts.agent && fresh.length) kit.flash(await askAgent(fresh, kit.page));
    })();
  };

  // ---- selection ----
  const toggleSel = (id: string, e?: { shiftKey?: boolean }) => {
    if (e?.shiftKey && lastClicked.current) {
      const ids = rows.map((r) => r.id), a = ids.indexOf(lastClicked.current), b = ids.indexOf(id);
      if (a >= 0 && b >= 0) { const range = ids.slice(Math.min(a, b), Math.max(a, b) + 1); setSel([...new Set([...sel, ...range])]); return; }
    }
    lastClicked.current = id;
    setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  };
  useEffect(() => { if (!sel.length && !selecting) lastClicked.current = null; }, [sel.length, selecting]);
  useEffect(() => { setSel((s) => s.filter((id) => articles.get(id))); }, [kit.version]);

  // ---- keys and paste ----
  const gPressed = useRef(0);
  useEffect(() => {
    if (open || dialog) return;
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.altKey) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "a" && nav.kind !== "highlights") { e.preventDefault(); setSelecting(true); setSel(rows.map((r) => r.id)); return; }
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); searchRef.current?.focus(); return; }
      if (mod) return;
      const cur = rows[cursor] || null;
      const targets = sel.length ? sel : cur ? [cur.id] : [];
      if (Date.now() - gPressed.current < 900) {
        gPressed.current = 0;
        const to: Record<string, Nav> = { i: { kind: "inbox" }, l: { kind: "later" }, a: { kind: "archive" }, f: { kind: "favorites" }, h: { kind: "highlights" }, "*": { kind: "all" } };
        if (to[e.key]) { e.preventDefault(); setNav(to[e.key]); return; }
      }
      const move = (d: number) => {
        e.preventDefault();
        const n = Math.max(0, Math.min(rows.length - 1, cursor + d));
        setCursor(n);
        listRef.current?.querySelector(`[data-id="${CSS.escape(rows[n]?.id || "")}"]`)?.scrollIntoView({ block: "nearest" });
      };
      switch (e.key) {
        case "j": case "ArrowDown": move(1); break;
        case "k": case "ArrowUp": move(-1); break;
        case "Enter": case "o": if (cur) { e.preventDefault(); openArticle(cur.id); } break;
        case "x": if (cur) { setSelecting(true); toggleSel(cur.id); } else setSelecting(!selecting); break;
        case "e": act("archive", targets); break;
        case "l": act("later", targets); break;
        case "i": act("inbox", targets); break;
        case "s": case "f": act("favorite", targets); break;
        case "t": if (targets.length) { e.preventDefault(); act("tags", targets); } break;
        case "#": case "Delete": act("delete", targets); break;
        case "a": case "n": e.preventDefault(); setDialog({ kind: "add" }); break;
        case "/": e.preventDefault(); searchRef.current?.focus(); break;
        case "v": setLayout(layout === "list" ? "cards" : "list"); break;
        case "?": setDialog({ kind: "keys" }); break;
        case "g": gPressed.current = Date.now(); break;
        case "Escape": if (sel.length || selecting) { setSel([]); setSelecting(false); } else if (q) setQ(""); else if (Object.keys(filters).length) setFilters({}); break;
        default: return;
      }
    };
    const paste = (e: ClipboardEvent) => {
      if (isTyping(e as unknown as KeyboardEvent) || !kit.canEdit) return;
      const text = e.clipboardData?.getData("text/plain") || "";
      const urls = parseUrls(text);
      if (!urls.length) return;
      e.preventDefault();
      void (async () => {
        const ids: string[] = [], fresh: string[] = [];
        for (const u of urls) { const r = await saveLink(u.url, me); if (r) { ids.push(r.id); if (!r.existed) fresh.push(r.id); } }
        afterSave(ids, fresh, { fetch: local.get("add-fetch", true), agent: local.get("add-agent", true) });
      })();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("paste", paste);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("paste", paste); };
  });

  // ---- the reader ----
  if (open) {
    const ids = order.current.includes(open) ? order.current : [open];
    const i = ids.indexOf(open);
    const prev = i > 0 ? articles.get(ids[i - 1]) : null, next = i >= 0 && i < ids.length - 1 ? articles.get(ids[i + 1]) : null;
    return (
      <div className="app rl is-reading">
        <Reader key={open} id={open} me={me} prev={prev} next={next} focus={focusHl} focusRequest={focusRequest} onClose={() => { setOpen(null); setFocusHl(null); replaceRoute(); setCursor(Math.max(0, rows.findIndex((r) => r.id === open))); }}
          onGo={(id) => openArticle(id)} onAct={(a, at) => act(a, [open], at)} onAsk={(ids2) => void ask(ids2)} onFetch={(id) => void fetchOne(id)} />
        {tagPop && <TagsFor pop={tagPop} onClose={() => setTagPop(null)} />}
        {dialog?.kind === "edit" && <EditDialog id={dialog.id} onClose={() => setDialog(null)} />}
        <Toast kit={kit} />
      </div>
    );
  }

  const inbox = nav.kind === "inbox" || nav.kind === "later";
  const plainView = !q.trim() && !Object.values(filters).some(Boolean);
  return (
    <div className={`app rl${drawer ? " has-drawer" : ""}`}>
      <Sidebar nav={nav} setNav={setNav} onAdd={() => setDialog({ kind: "add" })} onDialog={(k) => { setDrawer(false); setDialog({ kind: k }); }} />
      {drawer && <div className="rl-scrim" onClick={() => setDrawer(false)} />}
      <main className="rl-main">
        {nav.kind === "highlights" && !q ? <HighlightsView onOpen={(id, hid) => openArticle(id, hid)} narrow={narrow} onMenu={() => setDrawer(true)} /> : (
          <div className="rl-list-wrap">
            <ListHead nav={nav} count={rows.length} q={q} setQ={(v) => { setQ(v); setCursor(-1); }} sort={sort} setSort={setSort} filters={filters} setFilters={setFilters}
              layout={layout} setLayout={setLayout} selecting={selecting || sel.length > 0} setSelecting={(v) => { setSelecting(v); if (!v) setSel([]); }} onMenu={() => setDrawer(true)} onAdd={() => setDialog({ kind: "add" })} narrow={narrow} searchRef={searchRef} />
            {(selecting || sel.length > 0) && <BulkBar ids={sel} onAct={(a) => { act(a, sel); if (a === "delete" || a === "archive" || a === "inbox" || a === "later") { setSel([]); setSelecting(false); } }} onTags={(at) => sel.length && setTagPop({ at, ids: sel })} onClear={() => { setSel([]); setSelecting(false); }} onAll={() => setSel(rows.map((r) => r.id))} />}
            <div className="rl-scroll" ref={listRef}>
              {inbox && plainView && stale > 0 && (
                <div className="rl-nudge">
                  <span>{uiText("{0} 篇等了一个多月还没读：读一读，或者归档。", stale)}</span>
                  <button type="button" className="link-btn" onClick={() => setFilters({ stale: true })}>{uiText("看看")}</button>
                </div>
              )}
              {filters.stale && rows.length > 0 && (
                <div className="rl-nudge is-on">
                  <span>{uiText("这些等了一个多月。还想读的移到稍后读，其余的归档。")}</span>
                  <button type="button" className="btn" onClick={() => { moveTo(rows.map((r) => r.id), "archive"); setFilters({}); }}>{uiText("全部归档（{0}）", rows.length)}</button>
                </div>
              )}
              {inbox && plainView && <Tonight onOpen={openArticle} onDigest={() => setDialog({ kind: "digest" })} />}
              {!rows.length ? <Empty nav={nav} searching={!plainView} onAdd={() => setDialog({ kind: "add" })} onImport={() => setDialog({ kind: "import" })} /> : (
                <div className={layout === "cards" ? "rl-cards" : "rl-rows"} role="listbox" aria-label={navTitle(nav)} aria-multiselectable="true">
                  {rows.map((a, i) => {
                    const P = layout === "cards" ? Card : Row;
                    return <P key={a.id} a={a} selected={sel.includes(a.id)} focused={i === cursor} selecting={selecting || sel.length > 0} showStatus={showStatus}
                      onOpen={() => openArticle(a.id)} onSelect={(e) => { setSelecting(true); toggleSel(a.id, e); setCursor(i); }}
                      onMenu={(at) => { setCursor(i); setMenu({ at, id: a.id }); }} onAct={(x) => act(x, [a.id])} />;
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
      {menu && articles.get(menu.id) && <ArticleMenu at={menu.at} a={articles.get(menu.id)!} canFetch={canFetch()} onClose={() => setMenu(null)} onAct={(x) => act(x, sel.includes(menu.id) && sel.length > 1 && !["open", "original", "edit", "copy", "copy-md", "fetch"].includes(x) ? sel : [menu.id], menu.at)} />}
      {tagPop && <TagsFor pop={tagPop} onClose={() => setTagPop(null)} />}
      {dialog?.kind === "add" && <AddDialog me={me} initial={dialog.text} onClose={() => setDialog(null)} onSaved={afterSave} />}
      {dialog?.kind === "import" && <ImportDialog me={me} onClose={() => setDialog(null)} />}
      {dialog?.kind === "export" && <ExportDialog rows={rows} scopeLabel={q.trim() ? uiText("搜索结果") : navTitle(nav)} onClose={() => setDialog(null)} />}
      {dialog?.kind === "digest" && <DigestDialog page={kit.page} onClose={() => setDialog(null)} />}
      {dialog?.kind === "keys" && <KeysDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === "edit" && <EditDialog id={dialog.id} onClose={() => setDialog(null)} />}
      <Toast kit={kit} />
    </div>
  );
}

function TagsFor({ pop, onClose }: { pop: { at: Anchor; ids: string[] }; onClose: () => void }) {
  const rows = pop.ids.map((id) => articles.get(id)).filter((a): a is ArticleRec => !!a);
  const every = (t: string) => rows.every((a) => list(a.data.tags).includes(t));
  const some = (t: string) => rows.some((a) => list(a.data.tags).includes(t));
  const tags = [...new Set(rows.flatMap((a) => list(a.data.tags)))];
  return (
    <TagPicker at={pop.at} value={tags.filter(every)} mixed={tags.filter((t) => some(t) && !every(t))} onClose={onClose}
      onChange={(add, rm) => {
        for (const a of rows) {
          const cur = list(articles.get(a.id)?.data.tags);
          const next = [...cur.filter((t) => !rm.includes(t)), ...add.filter((t) => !cur.includes(t))];
          const live = articles.get(a.id);
          if (live) void kit.track(articles.put({ ...live.data, tags: next }, a.id));
        }
      }} />
  );
}

function Empty({ nav, searching, onAdd, onImport }: { nav: Nav; searching: boolean; onAdd: () => void; onImport: () => void }) {
  if (searching) return <div className="rl-empty"><div className="rl-empty-title">{uiText("没找到")}</div><div className="rl-empty-text">{uiText("换个词试试；正文搜索会在全部正文载入后生效。")}</div></div>;
  const text = nav.kind === "inbox" ? [uiText("收件箱清空了"), uiText("粘贴一个链接（⌘V），或者对你的 agent 说「稍后读」加上链接。手机上用分享菜单也能存进来。")]
    : nav.kind === "later" ? [uiText("稍后读是空的"), uiText("在收件箱里按 L，把想认真读的放到这里。")]
      : nav.kind === "archive" ? [uiText("还没有归档"), uiText("读完的按 E 归档，列表会一直很清爽。")]
        : nav.kind === "favorites" ? [uiText("还没有收藏"), uiText("读到好的按 S 收藏。")]
          : [uiText("这里还是空的"), uiText("保存第一个链接吧。")];
  return (
    <div className="rl-empty">
      <div className="rl-empty-art" aria-hidden="true"><span /><span /><span /></div>
      <div className="rl-empty-title">{text[0]}</div>
      <div className="rl-empty-text">{text[1]}</div>
      {(nav.kind === "inbox" || nav.kind === "all") && (
        <div className="rl-empty-acts">
          <button type="button" className="btn btn-primary" onClick={onAdd}><Plus className="ico" />{uiText("保存链接")}</button>
          <button type="button" className="btn" onClick={onImport}>{uiText("导入书签")}</button>
        </div>
      )}
    </div>
  );
}

void mount(kit, App);
