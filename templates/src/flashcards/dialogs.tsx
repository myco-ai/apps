import { useEffect, useMemo, useRef, useState } from "react";
import { t as uiText } from "../_lib/i18n";
import { uid } from "../_lib/appkit";
import { save } from "../_lib/myco";
import { type Card, type CardRow, type DeckRow, type Personal, LIMITS } from "./domain";
import { exportBackup, exportCsv, mapRows, parseBackup, parseText, tagsOf, type Incoming, type Mapping, type TextImport } from "./io";
import { askAgent, canAskAgent, cards, decks, deleteCard, importItems, kit, personal, restorePersonal, state, writeCard, writeDeck } from "./model";
import { Dialog, errorText } from "./ui";

export function DeckDialog({ row, onClose, onSaved }: { row?: DeckRow; onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(row?.data.title || ""), [description, setDescription] = useState(row?.data.description || "");
  const [archived, setArchived] = useState(row?.data.archived || false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const id = useRef(row?.id || uid("deck-")), version = useRef(row?.version || 0), pending = useRef(false);
  const submit = async () => {
    if (pending.current) return; pending.current = true; setBusy(true); setError("");
    try { const rec = await writeDeck(title, description, id.current, version.current, archived); onSaved(rec.id); onClose(); }
    catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); }
  };
  return <Dialog title={row ? uiText("编辑卡组") : uiText("新建卡组")} busy={busy} onClose={onClose} footer={<><button className="btn" onClick={onClose} disabled={busy}>{uiText("取消")}</button><button className="btn btn-primary" onClick={() => void submit()} disabled={!title.trim() || busy || !kit.canEdit}>{uiText("保存")}</button></>}>
    <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      <label className="fc-field"><span>{uiText("卡组名称")}</span><input className="fi" autoFocus maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="fc-field"><span>{uiText("说明（可选）")}</span><textarea className="fi" rows={3} maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} /></label>
      {row && <label className="fc-check"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />{uiText("归档卡组（保留卡片，暂停复习）")}</label>}
      {error && <p role="alert" className="fc-error">{error}</p>}
    </form>
  </Dialog>;
}

export function CardDialog({ row, deck, onClose }: { row?: CardRow; deck: string; onClose: () => void }) {
  const [value, setValue] = useState<Card>(() => ({ kind: "word", front: "", back: "", deck, language: "en-US", ...row?.data }));
  const [tags, setTags] = useState((row?.data.tags || []).join(" "));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const id = useRef(row?.id || uid("card-")), version = useRef(row?.version || 0), pending = useRef(false);
  const field = <K extends keyof Card>(key: K, data: Card[K]) => setValue(v => ({ ...v, [key]: data }));
  const submit = async () => {
    if (pending.current) return; pending.current = true; setBusy(true); setError("");
    try { await writeCard({ ...value, tags: tagsOf(tags) }, id.current, version.current); onClose(); }
    catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); }
  };
  return <Dialog title={row ? uiText("编辑卡片") : uiText("添加卡片")} busy={busy} onClose={onClose} footer={<><button className="btn" onClick={onClose} disabled={busy}>{uiText("取消")}</button><button className="btn btn-primary" disabled={!value.front.trim() || !value.back.trim() || busy || !kit.canEdit} onClick={() => void submit()}>{uiText("保存")}</button></>}>
    <div className="fc-field"><span>{uiText("卡片类型")}</span><div className="seg"><button className={value.kind === "word" ? "is-on" : ""} onClick={() => field("kind", "word")}>{uiText("单词")}</button><button className={value.kind === "question" ? "is-on" : ""} onClick={() => field("kind", "question")}>{uiText("问答")}</button></div></div>
    <label className="fc-field"><span>{uiText("卡组")}</span><select className="fi" value={value.deck} onChange={e => field("deck", e.target.value)}>{decks.rows.filter(d => !d.data.archived || d.id === value.deck).map(d => <option key={d.id} value={d.id}>{d.data.title}</option>)}</select></label>
    <label className="fc-field"><span>{value.kind === "word" ? uiText("单词") : uiText("问题")}</span><textarea autoFocus className="fi" rows={2} maxLength={LIMITS.front} value={value.front} onChange={e => field("front", e.target.value)} /></label>
    {value.kind === "word" && <label className="fc-field"><span>{uiText("音标（可选）")}</span><input className="fi" maxLength={400} value={value.phonetic || ""} onChange={e => field("phonetic", e.target.value)} /></label>}
    <label className="fc-field"><span>{value.kind === "word" ? uiText("释义") : uiText("答案")}</span><textarea className="fi" rows={4} maxLength={LIMITS.back} value={value.back} onChange={e => field("back", e.target.value)} /></label>
    <label className="fc-field"><span>{uiText("例句或补充（可选）")}</span><textarea className="fi" rows={2} maxLength={LIMITS.example} value={value.example || ""} onChange={e => field("example", e.target.value)} /></label>
    <details><summary>{uiText("更多：来源、标签与朗读")}</summary>
      <label className="fc-field"><span>{uiText("来源（可选）")}</span><textarea className="fi" rows={2} maxLength={LIMITS.source} value={value.source || ""} onChange={e => field("source", e.target.value)} /></label>
      <label className="fc-field"><span>{uiText("标签（空格或逗号分隔）")}</span><input className="fi" value={tags} onChange={e => setTags(e.target.value)} /></label>
      <label className="fc-field"><span>{uiText("朗读语言")}</span><select className="fi" value={value.language || "en-US"} onChange={e => field("language", e.target.value)}>{[...new Set(["en-US", "en-GB", "zh-CN", "ja-JP", "ko-KR", "fr-FR", "de-DE", "es-ES", value.language || "en-US"])].map(lang => <option key={lang}>{lang}</option>)}</select></label>
      <label className="fc-check"><input type="checkbox" checked={value.suspended || false} onChange={e => field("suspended", e.target.checked)} />{uiText("暂停这张卡的复习")}</label>
    </details>
    <p className="fc-hint">{uiText("修改正文、音标或例句会把这张卡重新作为新卡学习。标签和来源不影响进度。")}</p>
    {error && <p role="alert" className="fc-error">{error}</p>}
  </Dialog>;
}

export function DeleteCardDialog({ row, onClose }: { row: CardRow; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""); const pending = useRef(false);
  const submit = async () => { if (pending.current) return; pending.current = true; setBusy(true); try { await deleteCard(row as Parameters<typeof deleteCard>[0]); onClose(); } catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); } };
  return <Dialog title={uiText("删除卡片")} busy={busy} onClose={onClose} footer={<><button autoFocus className="btn" disabled={busy} onClick={onClose}>{uiText("取消")}</button><button className="btn fc-danger" disabled={busy || !kit.canEdit} onClick={() => void submit()}>{uiText("删除")}</button></>}><p>{uiText("删除这张共享卡片？其他人也会看不到它。")}</p><blockquote>{row.data.front}</blockquote>{error && <p role="alert" className="fc-error">{error}</p>}</Dialog>;
}

export function GoalsDialog({ onClose }: { onClose: () => void }) {
  const [newGoal, setNew] = useState(state().goals.new), [reviewGoal, setReview] = useState(state().goals.review), [autoSpeak, setAuto] = useState(state().autoSpeak);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""); const pending = useRef(false);
  const valid = Number.isInteger(newGoal) && newGoal >= 0 && newGoal <= 200 && Number.isInteger(reviewGoal) && reviewGoal >= 0 && reviewGoal <= 1000;
  const submit = async () => { if (!valid || pending.current) return; pending.current = true; setBusy(true); try { await personal.update(s => ({ ...s, goals: { new: newGoal, review: reviewGoal }, autoSpeak })); onClose(); } catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); } };
  return <Dialog title={uiText("每日目标")} busy={busy} onClose={onClose} footer={<><button className="btn" disabled={busy} onClick={onClose}>{uiText("取消")}</button><button className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>{uiText("保存")}</button></>}>
    <p className="fc-hint">{uiText("目标按本页所有卡组累计，只保存在此设备的当前账号。完成后仍可继续学习。")}</p>
    <label className="fc-field"><span>{uiText("每日新卡／新词")}</span><input className="fi" type="number" min={0} max={200} value={Number.isNaN(newGoal) ? "" : newGoal} onChange={e => setNew(e.currentTarget.valueAsNumber)} /></label>
    <label className="fc-field"><span>{uiText("每日复习")}</span><input className="fi" type="number" min={0} max={1000} value={Number.isNaN(reviewGoal) ? "" : reviewGoal} onChange={e => setReview(e.currentTarget.valueAsNumber)} /></label>
    {!valid && <p role="alert" className="fc-error">{uiText("新卡目标为0–200，复习目标为0–1000，均需填写整数。")}</p>}
    <label className="fc-check"><input type="checkbox" checked={autoSpeak} onChange={e => setAuto(e.target.checked)} />{uiText("复习单词时自动朗读（仅本地系统语音）")}</label>
    <p className="fc-hint">{uiText("首次答对后次日复习，第二次为6天；之后按SM-2难度系数安排。答错后十分钟重学。朗读需要设备已安装对应语言的本地语音。")}</p>
    {error && <p role="alert" className="fc-error">{error}</p>}
  </Dialog>;
}

export function ImportDialog({ defaultDeck, onClose }: { defaultDeck: string; onClose: () => void }) {
  const [raw, setRaw] = useState(""), [name, setName] = useState(""), [table, setTable] = useState<TextImport | null>(null), [mapping, setMapping] = useState<Mapping | null>(null);
  const [backup, setBackup] = useState<ReturnType<typeof parseBackup> | null>(null), [kind, setKind] = useState<Card["kind"]>("word"), [deck, setDeck] = useState(defaultDeck || uiText("导入的卡片"));
  const [restore, setRestore] = useState(false), [skipInvalid, setSkipInvalid] = useState(false), [busy, setBusy] = useState(false), [done, setDone] = useState(0), [error, setError] = useState(""), [parseError, setParseError] = useState("");
  const pending = useRef(false), input = useRef<HTMLInputElement>(null);
  const readGeneration = useRef(0);
  useEffect(() => () => { readGeneration.current++; }, []);
  const mapped = useMemo(() => {
    if (backup) return { items: backup.items, invalid: [] as number[], error: "" };
    if (!table || !mapping) return { items: [] as Incoming[], invalid: [] as number[], error: "" };
    try { return { ...mapRows(table, mapping, deck, kind), error: "" }; } catch (e) { return { items: [] as Incoming[], invalid: [] as number[], error: errorText(e) }; }
  }, [backup, table, mapping, deck, kind]);
  const read = async (file: File) => {
    if (busy) return; const generation = ++readGeneration.current; setName(file.name); setError(""); setParseError(""); setBackup(null); setTable(null); setMapping(null); setRestore(false); setSkipInvalid(false);
    try {
      if (file.size > LIMITS.bytes) throw Error("file_too_large");
      const bytes = await file.arrayBuffer();
      if (generation !== readGeneration.current) return;
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes); setRaw(content);
      if (/\.json$/i.test(file.name)) setBackup(parseBackup(content));
      else { const parsed = parseText(content); setTable(parsed); setMapping(parsed.mapping); }
    } catch (e) { if (generation === readGeneration.current) setParseError(errorText(e instanceof SyntaxError ? Error("invalid_backup") : e instanceof TypeError ? Error("invalid_utf8") : e) + " · " + uiText("请使用UTF-8编码的CSV、Anki文本或本应用JSON备份")); }
  };
  const run = async () => {
    if (pending.current || !mapped.items.length && !backup?.decks.length || mapped.error || parseError || mapped.invalid.length && !skipInvalid) return;
    pending.current = true; setBusy(true); setError(""); setDone(0);
    try {
      const result = await importItems(mapped.items, n => setDone(n), backup?.decks);
      if (restore && backup?.personal) {
        try { await restorePersonal(backup.personal, result.mapping); }
        catch (e) { throw Error(uiText("卡片已导入，但个人进度未恢复：{0}", errorText(e))); }
      }
      kit.flash(uiText("已导入{0}张，跳过{1}张重复卡片，新增{2}个卡组", result.added, result.skipped, result.deckAdded)); onClose();
    } catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); }
  };
  const labels: Record<keyof Mapping, string> = { front: uiText("单词／问题"), back: uiText("释义／答案"), phonetic: uiText("音标"), example: uiText("例句"), tags: uiText("标签"), source: uiText("来源"), deck: uiText("卡组"), language: uiText("朗读语言"), kind: uiText("卡片类型") };
  return <Dialog title={uiText("导入卡片")} busy={busy} onClose={onClose} footer={<><span className="fc-foot-hint">{busy ? uiText("正在导入{0}/{1}", done, mapped.items.length) : uiText("{0}张有效卡片", mapped.items.length)}</span><button className="btn" disabled={busy} onClick={onClose}>{uiText("取消")}</button><button className="btn btn-primary" disabled={busy || !kit.canEdit || !mapped.items.length && !backup?.decks.length || !!mapped.error || !!parseError || !!mapped.invalid.length && !skipInvalid} onClick={() => void run()}>{uiText("确认导入")}</button></>}>
    <p className="fc-hint">{uiText("支持UTF-8 CSV、Anki导出的TXT／TSV和本应用JSON。先预览列映射；重复卡片会跳过，不覆盖已有内容。每次最多1000张、2 MiB。")}</p>
    <button className="btn fc-file" disabled={busy} onClick={() => input.current?.click()}>{name || uiText("选择文件")}</button><input ref={input} type="file" accept=".csv,.txt,.tsv,.json" hidden onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ""; }} />
    {table && mapping && <>
      <label className="fc-field"><span>{uiText("分隔符")}</span><select className="fi" value={table.separator} disabled={busy} onChange={e => { try { const parsed = parseText(raw, e.target.value); setTable(parsed); setMapping(parsed.mapping); setParseError(""); } catch (e) { setParseError(errorText(e)); } }}>{[[",", uiText("逗号")], ["\t", uiText("制表符")], [";", uiText("分号")], ["|", uiText("竖线")], [":", uiText("冒号")], [" ", uiText("空格")]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="fc-mapping">{(Object.keys(labels) as (keyof Mapping)[]).map(key => <label key={key} className="fc-field"><span>{labels[key]}</span><select className="fi" aria-label={labels[key]} disabled={busy} value={mapping[key]} onChange={e => setMapping(m => ({ ...m!, [key]: Number(e.target.value) }))}><option value={-1}>{uiText("不导入此字段")}</option>{table.headers.map((h, i) => <option key={i} value={i}>{uiText("第{0}列 · {1}", i + 1, h)}</option>)}</select></label>)}</div>
      <label className="fc-field"><span>{uiText("未指定卡组时放入")}</span><input className="fi" maxLength={120} value={deck} disabled={busy} onChange={e => setDeck(e.target.value)} /></label>
      <label className="fc-field"><span>{uiText("导入卡片类型")}</span><select className="fi" value={kind} disabled={busy} onChange={e => setKind(e.target.value as Card["kind"])}><option value="word">{uiText("单词")}</option><option value="question">{uiText("问答")}</option></select></label>
      <p className="fc-hint">{uiText("HTML只转为纯文本；音频、图片、挖空模板和Anki排期不导入。请核对预览中的字段。")}</p>
    </>}
    {backup?.personal && <label className="fc-check"><input type="checkbox" checked={restore} disabled={busy} onChange={e => setRestore(e.target.checked)} />{uiText("同时恢复此设备的学习设置与进度（不会覆盖更新的评分）")}</label>}
    {!!mapped.invalid.length && <><p role="alert" className="fc-error">{uiText("第{0}行字段缺失或过长", mapped.invalid.slice(0, 12).join(", "))}</p><label className="fc-check"><input type="checkbox" checked={skipInvalid} onChange={e => setSkipInvalid(e.target.checked)} />{uiText("跳过这些无效行，只导入有效卡片")}</label></>}
    {!!mapped.items.length && <div className="fc-import-preview">{mapped.items.slice(0, 5).map((item, i) => <div key={i}><b>{item.card.front}</b>{item.card.phonetic && <span>{item.card.phonetic}</span>}<p>{item.card.back}</p>{item.card.example && <small>{item.card.example}</small>}</div>)}</div>}
    {(error || parseError || mapped.error) && <p role="alert" className="fc-error">{error || parseError || mapped.error}</p>}
  </Dialog>;
}

export function ExportDialog({ selected, onClose }: { selected: string; onClose: () => void }) {
  const [deck, setDeck] = useState(selected), [format, setFormat] = useState("json"), [withProgress, setWithProgress] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""); const pending = useRef(false);
  const run = async () => {
    if (pending.current) return; pending.current = true; setBusy(true); setError("");
    try {
      const groups = decks.rows.filter(d => !deck || d.id === deck), ids = new Set(groups.map(d => d.id));
      const rows = cards.rows.filter(c => ids.has(c.data.deck));
      if (rows.length > LIMITS.cards || groups.length > 1000) throw Error("too_many_cards");
      const selectedIds = new Set(rows.map(r => r.id));
      const days = Object.fromEntries(Object.entries(state().days).map(([key, day]) => [key, { introduced: day.introduced.filter(id => selectedIds.has(id)), reviewed: day.reviewed.filter(id => selectedIds.has(id)) }]));
      const progress: Personal | undefined = withProgress ? { ...state(), reviews: Object.fromEntries(rows.filter(r => state().reviews[r.id]).map(r => [r.id, state().reviews[r.id]])), days } : undefined;
      const content = format === "json" ? exportBackup(groups, rows, progress) : exportCsv(groups, rows);
      if (new TextEncoder().encode(content).length > LIMITS.bytes) throw Error("file_too_large");
      await save("flashcards." + format, content, format === "json" ? "application/json" : "text/csv;charset=utf-8"); onClose();
    } catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); }
  };
  return <Dialog title={uiText("导出卡片")} busy={busy} onClose={onClose} footer={<><button className="btn" disabled={busy} onClick={onClose}>{uiText("取消")}</button><button className="btn btn-primary" disabled={busy} onClick={() => void run()}>{uiText("导出")}</button></>}>
    <label className="fc-field"><span>{uiText("卡组")}</span><select className="fi" value={deck} onChange={e => setDeck(e.target.value)}><option value="">{uiText("全部卡组")}</option>{decks.rows.map(d => <option key={d.id} value={d.id}>{d.data.title}</option>)}</select></label>
    <label className="fc-field"><span>{uiText("格式")}</span><select className="fi" value={format} onChange={e => setFormat(e.target.value)}><option value="json">{uiText("JSON备份（保留完整字段）")}</option><option value="csv">CSV</option></select></label>
    {format === "json" ? <label className="fc-check"><input type="checkbox" checked={withProgress} onChange={e => setWithProgress(e.target.checked)} />{uiText("包含我的学习进度（不要把含进度的文件发给别人）")}</label> : <p className="fc-hint">{uiText("CSV不包含复习进度；公式前会加单引号以安全地在表格里打开。完整备份请用JSON。")}</p>}
    {error && <p role="alert" className="fc-error">{error}</p>}
  </Dialog>;
}

export function AgentDialog({ deck, onClose }: { deck: string; onClose: () => void }) {
  const [text, setText] = useState(""), [words, setWords] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""); const pending = useRef(false);
  const submit = async () => { if (!text.trim() || pending.current) return; pending.current = true; setBusy(true); try { await askAgent(text, deck, words); kit.flash(uiText("已请agent整理，卡片写好后会出现在这里")); onClose(); } catch (e) { setError(errorText(e)); } finally { pending.current = false; setBusy(false); } };
  return <Dialog title={uiText("把讲解变成卡片")} busy={busy} onClose={onClose} footer={<><button className="btn" disabled={busy} onClick={onClose}>{uiText("取消")}</button><button className="btn btn-primary" disabled={busy || !text.trim() || !canAskAgent() || !kit.canEdit} onClick={() => void submit()}>{uiText("请agent整理")}</button></>}>
    <p className="fc-hint">{uiText("粘贴讲解或单词表。发给此页面的处理agent，由它核对内容并写成共享卡片，不会代你评分。")}</p>
    <label className="fc-field"><span>{uiText("讲解或单词表")}</span><textarea className="fi" rows={8} autoFocus maxLength={12000} value={text} onChange={e => setText(e.target.value)} /></label>
    <label className="fc-check"><input type="checkbox" checked={words} onChange={e => setWords(e.target.checked)} />{uiText("整理为单词、音标、释义和例句")}</label>
    {!canAskAgent() && <p className="fc-hint">{uiText("请在对话里把讲解和此页面链接发给agent")}</p>}
    {error && <p role="alert" className="fc-error">{error}</p>}
  </Dialog>;
}
