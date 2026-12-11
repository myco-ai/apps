import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { t as uiText } from "../_lib/i18n";
import { uid } from "../_lib/appkit";
import { MAX_SEGMENTS, readPreset, segment, type Preset, type Segment } from "./domain";
import { kit, presets, putPreset, type PresetRecord } from "./model";
type DraftSegment = Omit<Segment, "bpm" | "beats" | "bars"> & { bpm: string; beats: string; bars: string };
const asDraft = (s: Segment): DraftSegment => ({ ...s, bpm: String(s.bpm), beats: String(s.beats), bars: String(s.bars) });
export function Editor({ id, initial, onClose, onSaved }: { id: string; initial: Preset; onClose: () => void; onSaved: (record: PresetRecord) => void }) {
  const original = presets.get(id);
  const [base, setBase] = useState(original?.version || 0);
  const [title, setTitle] = useState(initial.title), [note, setNote] = useState(initial.note), [countIn, setCountIn] = useState(initial.count_in);
  const [segments, setSegments] = useState(() => initial.segments.map(asDraft)), [open, setOpen] = useState(0), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const latest = presets.get(id), missing = base > 0 && !latest, stale = !!latest && latest.version !== base;
  const ref = useRef<HTMLDivElement>(null);
  const savingRef = useRef(false), closeRef = useRef(onClose); savingRef.current = saving; closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input:not([disabled]),button:not([disabled])")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingRef.current) { e.preventDefault(); e.stopPropagation(); closeRef.current(); }
      if (e.key !== "Tab") return;
      const nodes = [...ref.current!.querySelectorAll<HTMLElement>('input:not([disabled]),textarea:not([disabled]),button:not([disabled])')].filter(n => n.getClientRects().length);
      const first = nodes[0], last = nodes.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key); return () => { document.removeEventListener("keydown", key); if (before?.isConnected) before.focus(); };
  }, []);
  const patch = (index: number, value: Partial<DraftSegment>) => { setSegments(old => old.map((s, i) => i === index ? { ...s, ...value } : s)); setError(""); };
  const reload = () => {
    if (!latest) return;
    try { const p = readPreset(latest.data); setBase(latest.version); setTitle(p.title); setNote(p.note); setCountIn(p.count_in); setSegments(p.segments.map(asDraft)); setError(""); }
    catch { setError(uiText("最新预设无效，请让作者修正后再试")); }
  };
  const save = async () => {
    if (saving || !kit.canEdit || stale || missing) return;
    try {
      const data = readPreset({ title: title.trim(), note: note.trim(), count_in: countIn, segments: segments.map(s => ({ ...s, title: s.title.trim(), bpm: Number(s.bpm), beats: Number(s.beats), bars: Number(s.bars) })) });
      setSaving(true); setError(""); const record = await putPreset(id, data, base); onSaved(record); onClose();
    } catch (error) { setError((error as Error).message.startsWith("invalid") || (error as Error).message === "duration_limit" ? uiText("请检查预设：速度 30–240、每小节 1–12 拍、乐段 1–128 小节，总时长不超过一小时") : uiText("没有保存成功，请检查连接后重试")); }
    finally { setSaving(false); }
  };
  const disabled = !kit.canEdit || saving || missing;
  return <div className="mt-backdrop"><section className="mt-editor" ref={ref} role="dialog" aria-modal="true" aria-labelledby="mt-editor-title">
    <header><h2 id="mt-editor-title">{base ? uiText("编辑练习预设") : uiText("新建练习预设")}</h2><button className="icon-btn" disabled={saving} aria-label={uiText("关闭")} onClick={onClose}><X className="ico" /></button></header>
    <form noValidate onSubmit={e => { e.preventDefault(); void save(); }}>
      <div className="mt-editor-body">
        {stale && <div className="mt-message" role="status"><span>{uiText("预设刚被修改，请先载入最新内容")}</span><button type="button" className="btn" disabled={saving} onClick={reload}>{uiText("载入最新内容")}</button></div>}
        {missing && <p className="mt-message" role="status">{uiText("这个预设已被删除")}</p>}
        <label className="mt-field"><span>{uiText("预设名称")}</span><input className="inp" value={title} maxLength={100} disabled={disabled} onChange={e => setTitle(e.target.value)} /></label>
        <label className="mt-field"><span>{uiText("练习说明")}</span><textarea className="inp" value={note} maxLength={2000} rows={2} disabled={disabled} onChange={e => setNote(e.target.value)} /></label>
        <fieldset className="mt-choices"><legend>{uiText("开始前预备小节")}</legend>{[0, 1, 2, 3, 4].map(n => <button type="button" className={"btn" + (countIn === n ? " is-on" : "")} key={n} disabled={disabled} aria-pressed={countIn === n} onClick={() => setCountIn(n)}>{n}</button>)}</fieldset>
        <p className="mt-hint">{uiText("BPM 按拍号分母的一拍计；6/8 不自动换算为附点四分音符。")}</p>
        {segments.map((s, i) => <section key={s.id} className="mt-segment-editor">
          <header><button type="button" className="mt-stage-toggle" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}><span>{i + 1}</span><strong>{s.title || uiText("未命名乐段")}</strong><small>{s.bpm} BPM · {s.beats}/{s.unit}</small></button><button type="button" className="icon-btn" disabled={disabled || segments.length === 1} aria-label={uiText("删除乐段 {0}", i + 1)} onClick={() => { setSegments(segments.filter((_, j) => i !== j)); setOpen(Math.max(0, i - 1)); }}><Trash2 className="ico" /></button></header>
          {open === i && <div className="mt-stage-fields">
            <label className="mt-field mt-full"><span>{uiText("乐段名称")}</span><input className="inp" value={s.title} maxLength={80} disabled={disabled} onChange={e => patch(i, { title: e.target.value })} /></label>
            <label className="mt-field"><span>{uiText("速度 BPM")}</span><input className="inp" type="number" aria-label={uiText("乐段 {0} 速度", i + 1)} value={s.bpm} min="30" max="240" disabled={disabled} onChange={e => patch(i, { bpm: e.target.value })} /></label>
            <label className="mt-field"><span>{uiText("小节数")}</span><input className="inp" type="number" aria-label={uiText("乐段 {0} 小节数", i + 1)} value={s.bars} min="1" max="128" disabled={disabled} onChange={e => patch(i, { bars: e.target.value })} /></label>
            <label className="mt-field"><span>{uiText("每小节拍数")}</span><input className="inp" type="number" aria-label={uiText("乐段 {0} 拍数", i + 1)} value={s.beats} min="1" max="12" disabled={disabled} onChange={e => {
              const n = Number(e.target.value); patch(i, { beats: e.target.value, ...(Number.isInteger(n) && n >= 1 && n <= 12 ? { accents: Array.from({ length: n }, (_, j) => s.accents[j] ?? (j ? 1 : 2)) } : {}) });
            }} /></label>
            <fieldset className="mt-choices"><legend>{uiText("拍号分母")}</legend>{([4, 8] as const).map(n => <button type="button" className={"btn" + (s.unit === n ? " is-on" : "")} key={n} disabled={disabled} aria-pressed={s.unit === n} onClick={() => patch(i, { unit: n })}>{n}</button>)}</fieldset>
            <fieldset className="mt-choices mt-full"><legend>{uiText("每拍细分")}</legend>{([1, 2, 3, 4] as const).map(n => <button type="button" className={"btn" + (s.subdivision === n ? " is-on" : "")} key={n} disabled={disabled} aria-pressed={s.subdivision === n} onClick={() => patch(i, { subdivision: n })}>{n}</button>)}</fieldset>
            <fieldset className="mt-choices mt-full"><legend>{uiText("重音：点击在强拍、轻拍和静音间切换")}</legend>{s.accents.map((accent, j) => <button type="button" key={j} className={"mt-accent is-" + accent} disabled={disabled} aria-label={uiText("乐段 {0} 第 {1} 拍：{2}", i + 1, j + 1, accent === 2 ? uiText("强拍") : accent === 1 ? uiText("轻拍") : uiText("静音"))} onClick={() => patch(i, { accents: s.accents.map((a, k) => j === k ? (a + 1) % 3 : a) })}>{j + 1}</button>)}</fieldset>
          </div>}
        </section>)}
        <button type="button" className="btn mt-add-stage" disabled={disabled || segments.length >= MAX_SEGMENTS} onClick={() => { setSegments([...segments, asDraft(segment(uid("step-"), uiText("新乐段")))]); setOpen(segments.length); }}><Plus className="ico" />{uiText("添加乐段")}</button>
        {error && <p className="mt-error" role="alert">{error}</p>}
      </div>
      <footer><span>{uiText("最多 12 个乐段 · 总时长最多一小时")}</span><button type="button" className="btn" disabled={saving} onClick={onClose}>{uiText("取消")}</button><button className="btn btn-primary" type="submit" disabled={disabled || stale}>{saving ? uiText("正在保存…") : uiText("保存预设")}</button></footer>
    </form>
  </section></div>;
}
