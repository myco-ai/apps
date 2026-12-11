import "../_lib/sheet.css";
import "./metronome.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Copy, ListMusic, Music2, Pencil, Play, Plus, Square, Timer, Trash2, Volume2 } from "lucide-react";
import { mount, Toast, uid, useKit } from "../_lib/appkit";
import { t as uiText } from "../_lib/i18n";
import { AudioRunner, type StopReason } from "./audio";
import { duration, readPreset, segment, setBeats, tappedBPM, type Preset, type Tick } from "./domain";
import { Editor } from "./editor";
import { kit, observe, pending, presets, removePreset, type PresetRecord } from "./model";

const fresh = (): Preset => ({ title: uiText("自由练习"), note: "", count_in: 1, segments: [segment("step-main", uiText("稳定拍点"))] });
const copy = <T,>(data: T): T => JSON.parse(JSON.stringify(data));
const timeText = (seconds: number) => Math.floor(Math.ceil(seconds) / 60) + ":" + String(Math.ceil(seconds) % 60).padStart(2, "0");
const reasonText = (reason: StopReason) => ({
  stopped: uiText("已停止"), finished: uiText("练习已完成"),
  background: uiText("已停止播放：切换窗口或后台后需要重新开始"),
  late: uiText("调度跟不上，已停止以避免节拍错乱。请关闭繁忙任务后重新开始。"),
  interrupted: uiText("音频被系统中断，请重新开始"),
  audio_unavailable: uiText("无法启动音频。请使用支持 Web Audio 的客户端，并点击开始。"),
})[reason];
function App() {
  useKit(kit);
  const valid = useMemo(() => presets.rows.flatMap(row => { try { return [{ row, data: readPreset(row.data) }]; } catch { return []; } }), [kit.version]);
  const [id, setID] = useState(() => valid[0]?.row.id || ""), [plan, setPlan] = useState<Preset>(() => valid[0]?.data || fresh()), [stage, setStage] = useState(0);
  const [phase, setPhase] = useState<"stopped" | "starting" | "playing">("stopped"), [tick, setTick] = useState<Tick | null>(null), [message, setMessage] = useState(""), [volume, setVolume] = useState(40);
  const [editor, setEditor] = useState<{ id: string; initial: Preset } | null>(null), [deleting, setDeleting] = useState<{ id: string; version: number } | null>(null), [modified, setModified] = useState(false);
  const [snapshot, setSnapshot] = useState<{ id: string; version: number; data: Preset } | null>(null);
  const loaded = useRef({ id, version: valid[0]?.row.version || 0 }), taps = useRef<number[]>([]), runner = useRef<AudioRunner | null>(null);
  const row = valid.find(item => item.row.id === id)?.row;
  const running = phase !== "stopped", actualPlan = running && snapshot ? snapshot.data : plan, index = running && tick ? tick.segment : Math.min(stage, plan.segments.length - 1), current = actualPlan.segments[index] || actualPlan.segments[0];
  useEffect(() => {
    const instance = new AudioRunner({ running: () => setPhase("playing"), tick: value => setTick(value), stopped: reason => { setPhase("stopped"); setMessage(reasonText(reason)); } });
    runner.current = instance; instance.setVolume(.2); return () => { instance.dispose(); runner.current = null; };
  }, []);
  useEffect(() => {
    if (running) { if (id && !row) runner.current?.stop("interrupted"); return; }
    if (loaded.current.id !== id || loaded.current.version !== (row?.version || 0)) {
      loaded.current = { id, version: row?.version || 0 };
      setPlan(row ? readPreset(row.data) : fresh()); setStage(0); setModified(false);
    }
  }, [row?.id, row?.version, id, running]);
  const stop = () => { runner.current?.stop(); setPhase("stopped"); };
  const choose = (next: string) => { stop(); setID(next); setTick(null); setMessage(""); taps.current = []; };
  const patch = (value: Partial<Preset["segments"][number]>) => { if (running) return; setPlan(p => ({ ...p, segments: p.segments.map((s, i) => i === stage ? { ...s, ...value } : s) })); setModified(true); setMessage(""); };
  const play = () => {
    if (running) { stop(); return; }
    try {
      const data = readPreset(plan); setSnapshot({ id, version: row?.version || 0, data }); setTick(null); setPhase("starting"); setMessage("");
      void runner.current?.start(data);
    } catch { setPhase("stopped"); setMessage(uiText("练习参数无效，请调整后重试")); }
  };
  const tap = () => {
    if (running) return;
    const now = performance.now(), previous = taps.current.at(-1); if (previous !== undefined && now - previous > 2000) taps.current = [];
    taps.current = [...taps.current.slice(-5), now]; const bpm = tappedBPM(taps.current);
    if (bpm) patch({ bpm });
  };
  const newPreset = (data = plan) => { stop(); setEditor({ id: uid("preset-"), initial: { ...copy(data), title: uiText("新练习预设") } }); };
  const saved = (record: PresetRecord) => { setID(record.id); setPlan(readPreset(record.data)); setModified(false); loaded.current = { id: record.id, version: record.version }; kit.flash(uiText("预设已保存")); };
  const deleteLatest = deleting ? presets.get(deleting.id) : null;
  const staleSnapshot = running && snapshot?.id === id && row && row.version !== snapshot.version;

  return <div className="app mt">
    <header className="mt-header"><Music2 className="ico" /><div><h1>{uiText("节奏练习")}</h1><p>{uiText("把一段练习，拆成听得见的进步。")}</p></div><span className="mt-grow" /><span className="mt-save" role="status">{!kit.canEdit ? uiText("只能查看") : kit.pending ? uiText("正在保存…") : kit.failed ? uiText("没保存上") : uiText("已保存")}</span><button className="btn btn-primary" disabled={!kit.canEdit || !!kit.pending} onClick={() => newPreset()}><Plus className="ico" />{uiText("新建预设")}</button></header>
    <div className="mt-layout">
      <aside className="mt-library"><div className="mt-library-head"><ListMusic className="ico" /><h2>{uiText("练习预设")}</h2></div>
        <button className={"mt-preset" + (!id ? " is-on" : "")} onClick={() => choose("")}><span className="mt-preset-icon"><Timer className="ico" /></span><span><strong>{uiText("自由练习")}</strong><small>{uiText("只在本机调整，不改共享预设")}</small></span>{!id && <Check className="ico" />}</button>
        {valid.map(({ row, data }) => <button key={row.id} data-preset={row.id} className={"mt-preset" + (id === row.id ? " is-on" : "")} onClick={() => choose(row.id)}><span className="mt-preset-icon"><Music2 className="ico" /></span><span><strong>{data.title}</strong><small>{uiText("{0} 个乐段 · {1}", data.segments.length, timeText(duration(data)))}</small></span>{id === row.id && <Check className="ico" />}</button>)}
        {!valid.length && <p className="mt-hint">{uiText("还没有共享预设，先自由练习，或创建一份分段计划。")}</p>}
        {valid.length < presets.rows.length && <p className="mt-message" role="status">{uiText("部分预设无效，已跳过；请让作者检查速度、拍号和总时长。")}</p>}
        <p className="mt-library-note">{uiText("预设可以与 agent 协作；播放、音量和进度仅在当前设备。")}</p>
      </aside>
      <main className="mt-main">
        <div className="mt-title"><div><h2>{actualPlan.title}</h2><p>{actualPlan.note || uiText("选好速度与拍号，点击开始。")}</p></div><div className="mt-actions"><button className="icon-btn" disabled={!kit.canEdit || !row || pending.has(id)} aria-label={uiText("编辑预设")} onClick={() => { if (row) { stop(); setEditor({ id, initial: readPreset(row.data) }); } }}><Pencil className="ico" /></button><button className="icon-btn" disabled={!kit.canEdit} aria-label={uiText("另存练习预设")} onClick={() => newPreset()}><Copy className="ico" /></button><button className="icon-btn" disabled={!kit.canEdit || !row || pending.has(id)} aria-label={uiText("删除预设")} onClick={() => { if (row) { stop(); setDeleting({ id, version: row.version }); } }}><Trash2 className="ico" /></button></div></div>
        {deleting && <div className="mt-message"><span>{deleteLatest?.version !== deleting.version ? uiText("预设已被修改或删除，请取消后重新确认") : uiText("删除此共享预设？不会删除你其他的练习。")}</span><button className="btn" disabled={!deleteLatest || deleteLatest.version !== deleting.version || !!kit.pending || !kit.canEdit} onClick={() => { void removePreset(deleting.id, deleting.version).then(() => { setDeleting(null); choose(""); }).catch(() => kit.flash(uiText("删除失败，请检查连接后重试"))); }}>{uiText("确认删除")}</button><button className="btn" onClick={() => setDeleting(null)}>{uiText("取消")}</button></div>}
        {staleSnapshot && <p className="mt-message" role="status">{uiText("共享预设已更新；本轮使用开始时的版本，停止后载入新版本。")}</p>}
        <section className="mt-player">
          <div className="mt-stage-label">{running && tick?.countIn ? uiText("预备拍") : current.title}<span>{current.beats}/{current.unit} · {uiText("每拍细分 {0}", current.subdivision)}</span></div>
          <div className="mt-tempo"><button className="mt-tempo-step" disabled={running || current.bpm <= 30} aria-label={uiText("减慢一拍")} onClick={() => patch({ bpm: Math.max(30, current.bpm - 1) })}>−</button><div><strong>{current.bpm}</strong><span>BPM</span></div><button className="mt-tempo-step" disabled={running || current.bpm >= 240} aria-label={uiText("加快一拍")} onClick={() => patch({ bpm: Math.min(240, current.bpm + 1) })}>+</button></div>
          <input className="mt-tempo-range" type="range" aria-label={uiText("练习速度")} min="30" max="240" step="1" value={current.bpm} disabled={running} onChange={e => patch({ bpm: +e.target.value })} />
          <div className="mt-beats" aria-label={uiText("拍点与重音")}>{current.accents.map((accent, i) => <button key={i} className={"mt-beat is-" + accent + (phase === "playing" && tick?.beat === i ? " is-now" : "")} aria-label={uiText("第 {0} 拍：{1}", i + 1, accent === 2 ? uiText("强拍") : accent === 1 ? uiText("轻拍") : uiText("静音"))} disabled={running} onClick={() => patch({ accents: current.accents.map((a, j) => i === j ? (a + 1) % 3 : a) })}>{i + 1}<small>{accent === 2 ? uiText("强") : accent === 1 ? uiText("轻") : "—"}</small></button>)}</div>
          <p className="mt-playing-state" role="status" aria-live="off">{phase === "starting" ? uiText("正在启动音频…") : phase === "playing" ? tick?.countIn ? uiText("预备拍，准备开始") : uiText("第 {0} 段 · 第 {1}/{2} 小节", index + 1, (tick?.bar || 0) + 1, current.bars) : modified ? uiText("本机调整尚未保存到共享预设") : uiText("准备好了，按自己的节奏开始")}</p>
          <div className="mt-play-actions"><button className={"mt-play" + (running ? " is-running" : "")} onClick={play}>{running ? <Square /> : <Play />}<span>{running ? phase === "starting" ? uiText("取消开始") : uiText("停止") : uiText("开始练习")}</span></button><button className="btn mt-tap" disabled={running} onKeyDown={e => { if (e.repeat) e.preventDefault(); }} onClick={tap}>{uiText("连续点击测速")}</button></div>
          <div className="mt-volume"><Volume2 className="ico" /><input type="range" aria-label={uiText("音量")} min="0" max="100" value={volume} onChange={e => { const v = +e.target.value; setVolume(v); runner.current?.setVolume(v / 200); }} /><span>{volume}%</span></div>
          {message && <p className="mt-play-message" role="status">{message}</p>}
        </section>
        <section className="mt-plan"><div className="mt-plan-head"><h3>{uiText("顺序练习")}</h3><span>{uiText("{0} 个乐段 · {1}", actualPlan.segments.length, timeText(duration(actualPlan)))}</span></div>
          <div className="mt-plan-steps">{actualPlan.segments.map((s, i) => <button key={s.id} className={"mt-plan-step" + (index === i ? " is-on" : "")} disabled={running} onClick={() => setStage(i)}><span>{i + 1}</span><div><strong>{s.title}</strong><small>{s.bpm} BPM · {s.beats}/{s.unit} · {uiText("{0} 小节", s.bars)}</small></div><ChevronRight className="ico" /></button>)}</div>
          <p className="mt-hint">{uiText("从第一段顺序播放；开始后固定使用这份计划，停止后可调整。")}</p>
          <fieldset className="mt-choices mt-signatures"><legend>{uiText("本机拍号")}</legend>{[{ beats: 2, unit: 4 }, { beats: 3, unit: 4 }, { beats: 4, unit: 4 }, { beats: 5, unit: 4 }, { beats: 6, unit: 8 }, { beats: 7, unit: 8 }].map(s => <button key={s.beats + "/" + s.unit} className={"btn" + (s.beats === current.beats && s.unit === current.unit ? " is-on" : "")} disabled={running} onClick={() => { patch({ ...setBeats(current, s.beats), unit: s.unit as 4 | 8 }); }}>{s.beats}/{s.unit}</button>)}</fieldset>
        </section>
        <p className="mt-footer-note">{uiText("仅前台打拍。切走窗口、页面隐藏或音频中断会停止，不承诺后台播放。BPM 按拍号分母的一拍计。")}</p>
      </main>
    </div>
    {editor && <Editor key={editor.id} id={editor.id} initial={editor.initial} onClose={() => setEditor(null)} onSaved={saved} />}
    <Toast kit={kit} />
  </div>;
}
void mount(kit, App, observe);
