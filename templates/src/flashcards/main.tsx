import "../_lib/sheet.css";
import "./flashcards.css";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Download, FileUp, Layers, Pencil, Plus, Search, Settings2, Sparkles, Trash2, Volume2, X } from "lucide-react";
import { mount, Toast, useKit } from "../_lib/appkit";
import { language, locale, t as uiText } from "../_lib/i18n";
import { myco } from "../_lib/myco";
import { currentReview, fingerprint, isStudyCard, localDay, queue, schedule, type CardRow, type DeckRow, type Grade } from "./domain";
import { AgentDialog, CardDialog, DeckDialog, DeleteCardDialog, ExportDialog, GoalsDialog, ImportDialog } from "./dialogs";
import { cards, decks, kit, personalError, rate, startPersonal, state } from "./model";
import { canSpeak, speak, stopSpeech } from "./speech";
import { errorText } from "./ui";

const date = (value: number) => new Date(value).toLocaleString(locale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const intervalText = (ms: number) => ms < 3600000 ? uiText("{0}分钟", Math.max(1, Math.round(ms / 60000))) : uiText("{0}天", Math.max(1, Math.round(ms / 86400000)));
type Modal = { kind: "deck"; row?: DeckRow } | { kind: "card"; row?: CardRow } | { kind: "delete"; row: CardRow } | { kind: "goals" | "import" | "export" | "agent" };

function App() {
  useKit(kit);
  const [selected, setSelected] = useState(""), [search, setSearch] = useState(""), [filter, setFilter] = useState("all"), [archivedOpen, setArchived] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null), [session, setSession] = useState<string[] | null>(null), [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => { window.clearInterval(timer); stopSpeech(); }; }, []);
  const activeDeck = selected ? decks.get(selected) : null;
  const eligible = cards.rows.filter(r => decks.get(r.data.deck) && !decks.get(r.data.deck)!.data.archived);
  const scope = selected ? cards.rows.filter(r => r.data.deck === selected) : eligible;
  const today = state().days[localDay(now)] || { introduced: [], reviewed: [] };
  const counts = {
    fresh: scope.filter(r => isStudyCard(r) && !r.data.suspended && !currentReview(r, state())).length,
    due: scope.filter(r => isStudyCard(r) && !r.data.suspended && (currentReview(r, state())?.due ?? Infinity) <= now).length,
    studied: scope.filter(r => !!currentReview(r, state())).length,
  };
  const available = queue(scope.filter(r => !decks.get(r.data.deck)?.data.archived), state(), now);
  const beyond = queue(scope.filter(r => !decks.get(r.data.deck)?.data.archived), state(), now, true);
  const filtered = scope.filter(row => {
    const card = row.data, review = currentReview(row, state());
    if (card.suspended && (filter === "new" || filter === "due")) return false;
    if (filter === "new" && review || filter === "due" && (!review || review.due > now) || filter === "paused" && !card.suspended) return false;
    return !search.trim() || [card.front, card.back, card.phonetic, card.example, ...(card.tags || [])].join("\n").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  });
  const firstDeck = activeDeck?.id || decks.rows.find(d => !d.data.archived)?.id || "";
  const open = (value: Modal) => { stopSpeech(); setModal(value); };
  const start = (extra = false) => { const rows = extra ? beyond : available; if (rows.length && !personalError) { setSession(rows.map(r => r.id)); stopSpeech(); } };
  if (session) return <><ReviewView ids={session} onClose={() => { setSession(null); setNow(Date.now()); }} /><Toast kit={kit} /></>;
  return <div className="app fc-app">
    <aside className="fc-side">
      <header><span><Layers className="ico" />{uiText("记忆卡")}</span><button className="icon-btn" aria-label={uiText("新建卡组")} title={uiText("新建卡组")} disabled={!kit.canEdit} onClick={() => open({ kind: "deck" })}><Plus className="ico" /></button></header>
      <nav aria-label={uiText("卡组")}>
        <button className={selected === "" ? "fc-deck is-on" : "fc-deck"} onClick={() => setSelected("")}><BookOpen className="ico" /><span>{uiText("全部卡组")}</span><small>{eligible.length}</small></button>
        {decks.rows.filter(d => !d.data.archived).map(d => <button key={d.id} className={selected === d.id ? "fc-deck is-on" : "fc-deck"} onClick={() => setSelected(d.id)}><Layers className="ico" /><span>{d.data.title}</span><small>{cards.rows.filter(c => c.data.deck === d.id).length}</small></button>)}
        {!!decks.rows.filter(d => d.data.archived).length && <><button className="fc-archive" onClick={() => setArchived(v => !v)} aria-expanded={archivedOpen}>{uiText("归档卡组")}{archivedOpen ? " −" : " +"}</button>{archivedOpen && decks.rows.filter(d => d.data.archived).map(d => <button key={d.id} className={selected === d.id ? "fc-deck is-on" : "fc-deck"} onClick={() => setSelected(d.id)}><Layers className="ico" /><span>{d.data.title}</span></button>)}</>}
      </nav>
      <div className="fc-side-foot"><span>{uiText("卡片共享，学习进度只在此设备")}</span><button className="btn" onClick={() => open({ kind: "goals" })}><Settings2 className="ico" />{uiText("每日目标")}</button></div>
    </aside>
    <main className="fc-main">
      <header className="fc-header"><div><h1>{activeDeck?.data.title || uiText("今天，记住一点新东西")}</h1><p>{activeDeck?.data.description || uiText("先回想，再翻面；把讲解变成真正记得住的知识。")}</p></div>
        <div className="fc-actions">{activeDeck && <button className="icon-btn" disabled={!kit.canEdit} aria-label={uiText("编辑卡组")} title={uiText("编辑卡组")} onClick={() => open({ kind: "deck", row: { ...activeDeck, data: { ...activeDeck.data } } })}><Pencil className="ico" /></button>}
          <button className="btn" onClick={() => open({ kind: "import" })} disabled={!kit.canEdit}><FileUp className="ico" />{uiText("导入")}</button><button className="icon-btn" aria-label={uiText("导出")} title={uiText("导出")} onClick={() => open({ kind: "export" })}><Download className="ico" /></button>
        </div>
      </header>
      {!kit.canEdit && <p className="fc-banner">{uiText("此页面只读。你仍可用自己的本地进度复习，但不能修改共享卡片。")}</p>}
      {personalError && <p role="alert" className="fc-banner fc-error">{personalError}</p>}
      {activeDeck?.data.archived ? <p className="fc-banner">{uiText("卡组已归档，卡片仍保留。编辑卡组可恢复复习。")}</p> : <section className="fc-today" aria-label={uiText("今日学习")}>
        <div className="fc-metrics"><div><b>{counts.due}</b><span>{uiText("到期复习")}</span></div><div><b>{counts.fresh}</b><span>{uiText("还没学过")}</span></div><div><b>{counts.studied}</b><span>{uiText("已经学过")}</span></div></div>
        <div className="fc-goals"><div><span>{uiText("今日新卡／新词")}</span><b>{today.introduced.length} / {state().goals.new}</b><progress max={Math.max(1, state().goals.new)} value={today.introduced.length} /></div><div><span>{uiText("今日复习")}</span><b>{today.reviewed.length} / {state().goals.review}</b><progress max={Math.max(1, state().goals.review)} value={today.reviewed.length} /></div></div>
        <div className="fc-start"><button className="btn btn-primary" disabled={!available.length || !!personalError} onClick={() => start()}>{available.length ? uiText("开始学习 · {0}张", available.length) : beyond.length ? uiText("本轮目标已完成") : scope.length ? uiText("暂时没有到期卡片") : uiText("添加卡片后开始")}</button>{!available.length && beyond.length > 0 && <button className="btn" disabled={!!personalError} onClick={() => start(true)}>{uiText("继续学习")}</button>}<span>{uiText("先复习到期卡片，再学习新卡")}</span></div>
      </section>}
      <section className="fc-library">
        <div className="fc-library-bar"><div className="fc-search"><Search className="ico" /><input aria-label={uiText("搜索卡片")} placeholder={uiText("搜索单词、释义或标签")} value={search} onChange={e => setSearch(e.target.value)} /></div><select className="fi fc-filter" aria-label={uiText("筛选卡片")} value={filter} onChange={e => setFilter(e.target.value)}><option value="all">{uiText("全部卡片")}</option><option value="new">{uiText("还没学过")}</option><option value="due">{uiText("到期复习")}</option><option value="paused">{uiText("已暂停")}</option></select>
          <button className="btn" disabled={!kit.canEdit || !firstDeck || !!activeDeck?.data.archived} onClick={() => open({ kind: "card" })}><Plus className="ico" />{uiText("添加卡片")}</button><button className="btn" disabled={!kit.canEdit} onClick={() => open({ kind: "agent" })}><Sparkles className="ico" />{uiText("讲解制卡")}</button>
        </div>
        {!decks.rows.length ? <div className="fc-empty"><Layers className="fc-empty-icon" /><h2>{uiText("为想记住的内容建一个卡组")}</h2><p>{uiText("单词、术语，或agent刚讲清楚的一个问题，都可以从这里开始。")}</p><button className="btn" disabled={!kit.canEdit} onClick={() => open({ kind: "deck" })}>{uiText("新建卡组")}</button></div>
          : !filtered.length ? <div className="fc-empty"><p>{scope.length ? uiText("没有符合筛选的卡片") : uiText("卡组还是空的，添加一张卡或导入单词表。")}</p></div>
            : <div className="fc-card-list">{filtered.map(row => { const review = currentReview(row, state()); return <article className="fc-card-row" key={row.id}>
              <div className="fc-card-copy"><b>{row.data.front}</b>{row.data.phonetic && <span className="fc-phonetic">{row.data.phonetic}</span>}<p>{row.data.back}</p><small>{decks.get(row.data.deck)?.data.title}{" · "}{row.data.suspended ? uiText("已暂停") : review ? uiText("下次 {0}", date(review.due)) : uiText("还没学过")}</small></div>
              <div className="fc-row-actions"><button className="icon-btn" aria-label={uiText("朗读单词")} title={uiText("朗读单词")} disabled={!canSpeak()} onClick={() => speak(row.data.front, row.data.language || "en-US", () => kit.flash(uiText("未找到对应语言的本地系统语音，请先在设备设置中安装。")))}><Volume2 className="ico" /></button><button className="icon-btn" aria-label={uiText("编辑卡片")} title={uiText("编辑卡片")} disabled={!kit.canEdit} onClick={() => open({ kind: "card", row: { ...row, data: { ...row.data } } })}><Pencil className="ico" /></button><button className="icon-btn" aria-label={uiText("删除卡片")} title={uiText("删除卡片")} disabled={!kit.canEdit} onClick={() => open({ kind: "delete", row: { ...row, data: { ...row.data } } })}><Trash2 className="ico" /></button></div>
            </article>; })}</div>}
      </section>
      <p className="fc-bottom-hint">{uiText("学习进度与目标不会写进共享卡片。换设备前，可导出包含进度的JSON备份。")}</p>
    </main>
    {modal?.kind === "deck" && <DeckDialog row={modal.row} onClose={() => setModal(null)} onSaved={setSelected} />}
    {modal?.kind === "card" && <CardDialog row={modal.row} deck={firstDeck} onClose={() => setModal(null)} />}
    {modal?.kind === "delete" && <DeleteCardDialog row={modal.row} onClose={() => setModal(null)} />}
    {modal?.kind === "goals" && <GoalsDialog onClose={() => setModal(null)} />}
    {modal?.kind === "import" && <ImportDialog defaultDeck={activeDeck?.data.title || ""} onClose={() => setModal(null)} />}
    {modal?.kind === "export" && <ExportDialog selected={selected} onClose={() => setModal(null)} />}
    {modal?.kind === "agent" && <AgentDialog deck={activeDeck?.data.title || ""} onClose={() => setModal(null)} />}
    <Toast kit={kit} />
  </div>;
}

function ReviewView({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  useKit(kit);
  const [index, setIndex] = useState(0), [revealed, setRevealed] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef(false), row = cards.get(ids[index]);
  const usable = row && isStudyCard(row) && !row.data.suspended && !!decks.get(row.data.deck) && !decks.get(row.data.deck)?.data.archived;
  const contentKey = row ? row.id + ":" + fingerprint(row.data) : "";
  const shown = !!contentKey && revealed === contentKey;
  const before = row ? currentReview(row, state()) : undefined;
  const base = useRef({ key: contentKey, reviewed: before?.reviewed, count: before?.count });
  if (base.current.key !== contentKey) base.current = { key: contentKey, reviewed: before?.reviewed, count: before?.count };
  const voiceError = () => kit.flash(uiText("未找到对应语言的本地系统语音，请先在设备设置中安装。"));
  useEffect(() => {
    stopSpeech();
    if (usable && state().autoSpeak && row.data.kind === "word") speak(row.data.front, row.data.language || "en-US", voiceError);
    return stopSpeech;
  }, [contentKey, usable, row?.data.language]);
  const next = () => { stopSpeech(); setIndex(n => n + 1); setRevealed(""); setError(""); };
  const grade = async (value: Grade) => {
    if (!row || !usable || !shown || pending.current) return; pending.current = true; setBusy(true); setError(""); stopSpeech();
    try { await rate(row.id, fingerprint(row.data), base.current.reviewed, base.current.count, value); next(); }
    catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || document.querySelector("dialog[open]") || target?.matches("input,textarea,select,[contenteditable=true],button")) return;
      if (event.key === " " && usable && !busy) { event.preventDefault(); setRevealed(contentKey); }
      const value = ({ "1": "again", "2": "hard", "3": "good", "4": "easy" } as Record<string, Grade>)[event.key];
      if (value && shown) { event.preventDefault(); void grade(value); }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  });
  return <div className="app fc-review">
    <header className="fc-review-header"><button className="btn" disabled={busy} onClick={() => { stopSpeech(); onClose(); }}><ChevronLeft className="ico" />{uiText("返回卡组")}</button><span>{uiText("本轮 {0}/{1}", Math.min(index, ids.length), ids.length)}</span><button className="icon-btn" disabled={busy} aria-label={uiText("结束复习")} title={uiText("结束复习")} onClick={() => { stopSpeech(); onClose(); }}><X className="ico" /></button></header>
    {index >= ids.length ? <div className="fc-finish"><BookOpen className="fc-empty-icon" /><h1>{uiText("这一轮完成了")}</h1><p>{uiText("评分已保存在此设备。到期后，再回来巩固一下。")}</p><button className="btn btn-primary" onClick={onClose}>{uiText("返回卡组")}</button></div>
      : !usable ? <div className="fc-finish"><p>{uiText("这张卡已被移除、暂停或归档，不会评分。")}</p><button className="btn" onClick={next}>{uiText("下一张")}</button></div>
        : <main className="fc-study">
          <div className="fc-study-meta"><span>{decks.get(row.data.deck)?.data.title}</span><span>{before ? uiText("复习") : uiText("新卡")}</span></div>
          <article className="fc-study-card"><span className="fc-eyebrow">{row.data.kind === "word" ? uiText("试着回想这个词的含义") : uiText("先在心里回答")}</span><h1>{row.data.front}</h1>{row.data.phonetic && <p className="fc-study-phonetic">{row.data.phonetic}</p>}
            <button className="btn fc-speak" disabled={!canSpeak()} onClick={() => speak(row.data.front, row.data.language || "en-US", voiceError)}><Volume2 className="ico" />{uiText("系统朗读")}</button>
            {shown ? <div className="fc-answer" data-testid="answer"><span className="fc-eyebrow">{row.data.kind === "word" ? uiText("释义") : uiText("答案")}</span><p>{row.data.back}</p>{row.data.example && <blockquote>{row.data.example}</blockquote>}{row.data.source && <small>{uiText("来源：{0}", row.data.source)}</small>}</div> : <p className="fc-study-prompt">{uiText("不用急着翻面，先回忆一次。")}</p>}
          </article>
          <div className="fc-review-controls">{!shown ? <button className="btn btn-primary fc-reveal" onClick={() => setRevealed(contentKey)}>{uiText("显示答案")}<ChevronRight className="ico" /></button>
            : <div className="fc-ratings">{(["again", "hard", "good", "easy"] as Grade[]).map((value, i) => <button key={value} className={value === "good" ? "btn btn-primary" : "btn"} disabled={busy || !!personalError} onClick={() => void grade(value)}><b>{({ again: uiText("没记住"), hard: uiText("有点费劲"), good: uiText("记住了"), easy: uiText("很轻松") })[value]}</b><span>{intervalText(schedule(row.data, before, value, Date.now()).due - Date.now())}</span><kbd>{i + 1}</kbd></button>)}</div>}
            <p className="fc-hint">{shown ? uiText("按实际回忆情况评分，答错后十分钟再来。") : uiText("空格翻面；显示答案后按1–4评分。")}</p>
            {error && <p role="alert" className="fc-error">{error}</p>}
          </div>
        </main>}
  </div>;
}

document.title = language() === "en" ? "Flashcards" : "记忆卡";
void mount(kit, App, startPersonal);
myco?.on?.("preferences", () => { document.title = language() === "en" ? "Flashcards" : "记忆卡"; kit.emit(); });
