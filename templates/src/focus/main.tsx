import "../_lib/sheet.css";
import "./focus.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CircleCheck, Clock3, Pause, Play, Timer } from "lucide-react";
import { t as uiText, locale } from "../_lib/i18n";
import { myco } from "../_lib/myco";
import { elapsedAt, finishTimer, MAX_MINUTES, pauseTimer, readState, resumeTimer, settleTimer, startTimer, weekSummary, type FocusState, type Session } from "./timer";

type Storage = { read(): Promise<unknown>; write(state: FocusState): Promise<unknown> };

async function storageForPage(): Promise<Storage> {
  const ctx = await myco?.ready;
  const key = `focus-v1:${ctx?.me.name || "local"}`;
  const storage = myco?.storage;
  if (storage) {
    return { read: () => storage.get(key), write: (state) => storage.set(key, state) };
  }
  const localKey = `myco:${ctx?.page.id || "focus-preview"}:${key}`;
  return {
    read: async () => JSON.parse(localStorage.getItem(localKey) || "null"),
    write: async (state) => localStorage.setItem(localKey, JSON.stringify(state)),
  };
}

const durationText = (ms: number) => ms > 0 && ms < 60_000
  ? uiText("不足 1 分钟")
  : uiText("{0} 分钟", Math.floor(ms / 60_000));
const dayLabel = (date: string) => new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(new Date(`${date}T12:00:00`));
const sessionDate = (time: number) => new Intl.DateTimeFormat(locale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(time);

function FocusApp() {
  const [state, setState] = useState<FocusState | null>(null);
  const [now, setNow] = useState(Date.now);
  const [minutes, setMinutes] = useState("25");
  const [task, setTask] = useState("");
  const [loadingError, setLoadingError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [, setPreferences] = useState(0);
  const storage = useRef<Storage>();
  const writing = useRef(false);
  const stateRef = useRef<FocusState | null>(null);

  const load = async () => {
    setLoadingError(false);
    try {
      storage.current = await storageForPage();
      const restored = readState(await storage.current.read());
      stateRef.current = restored;
      setNow(Date.now());
      setState(restored);
    } catch {
      setLoadingError(true);
    }
  };

  useEffect(() => {
    void load();
    return myco?.on?.("preferences", () => setPreferences((v) => v + 1));
  }, []);

  function save(next: FocusState) {
    if (writing.current || !storage.current) return;
    writing.current = true;
    stateRef.current = next;
    setState(next);
    setSaving(true);
    setSaveError(false);
    void storage.current.write(next).catch(() => setSaveError(true)).finally(() => {
      writing.current = false;
      setSaving(false);
    });
  }

  const loaded = state !== null;
  const active = state?.active;
  const running = !!active && active.resumedAt !== null;
  useEffect(() => {
    if (!loaded) return;
    const tick = () => {
      const current = stateRef.current!;
      const time = Date.now();
      setNow(time);
      if (writing.current) return;
      const settled = settleTimer(current, time);
      if (settled !== current) {
        setCompleted(true);
        save(settled);
      }
    };
    tick();
    const interval = window.setInterval(tick, running ? 250 : 30_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [loaded, running]); // The tick always uses the latest in-memory snapshot.

  const date = new Date(now).toDateString();
  const summary = useMemo(() => state && weekSummary(state.sessions, now), [state?.sessions, date]);
  const numericMinutes = Number(minutes);
  const validMinutes = Number.isInteger(numericMinutes) && numericMinutes >= 1 && numericMinutes <= MAX_MINUTES;
  const elapsed = active ? elapsedAt(active, now) : 0;
  const remaining = active ? active.duration - elapsed : (validMinutes ? numericMinutes : 0) * 60_000;
  const seconds = Math.ceil(remaining / 1000);
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  const start = () => {
    if (!state || !validMinutes || writing.current) return;
    const time = Date.now();
    setCompleted(false);
    setNow(time);
    save({ ...state, active: startTimer(numericMinutes, task, time) });
  };
  const pauseOrResume = () => {
    if (!state || !active || writing.current) return;
    const time = Date.now();
    const settled = settleTimer(state, time);
    setNow(time);
    if (settled !== state) {
      setCompleted(true);
      save(settled);
      return;
    }
    save({ ...state, active: running ? pauseTimer(active, time) : resumeTimer(active, time) });
  };
  const end = () => {
    if (!state || writing.current) return;
    const next = finishTimer(state, Date.now());
    setCompleted(next.sessions !== state.sessions && next.sessions[0].complete);
    save(next);
  };

  return (
    <main className="focus-app">
      <header className="focus-header">
        <div><Timer aria-hidden /><h1>{uiText("专注计时")}</h1></div>
        <span>{uiText("仅保存在此设备")}</span>
      </header>
      {!state || !summary ? <div className="focus-notice" role="status">
        {loadingError ? <>
          <span>{uiText("暂时读不到计时记录。")}</span>
          <button type="button" className="btn" onClick={() => void load()}>{uiText("重试")}</button>
        </> : uiText("正在读取…")}
      </div> : <>
        {saveError && <div className="focus-notice" role="alert">
          <span>{uiText("计时记录尚未保存，关闭前请重试。")}</span>
          <button type="button" className="btn" onClick={() => save(state)}>{uiText("重试")}</button>
        </div>}
        <div className="focus-grid">
          <section className="focus-card focus-timer" aria-labelledby="timer-heading">
            <h2 id="timer-heading">{uiText("计时器")}</h2>
            <div className="focus-clock-container">
              <span className="focus-state" role="status">
                {active ? running ? uiText("专注中") : uiText("已暂停")
                  : completed ? <><CircleCheck aria-hidden />{uiText("本次专注已完成")}</>
                    : uiText("准备专注")}
              </span>
              <time className="focus-clock" aria-label={uiText("剩余时间")}>{clock}</time>
              {active && <progress max={active.duration} value={elapsed} aria-label={uiText("专注进度")} />}
            </div>
            {active ? <>
              <p className="focus-active-title">{active.title || uiText("未命名专注")}</p>
              <div className="focus-controls">
                <button type="button" className="btn btn-primary" disabled={saving} onClick={pauseOrResume}>
                  {running ? <Pause aria-hidden /> : <Play aria-hidden />}
                  {running ? uiText("暂停") : uiText("继续")}
                </button>
                <button type="button" className="btn" disabled={saving} onClick={end}>{uiText("结束并记录")}</button>
              </div>
            </> : <form className="focus-form" onSubmit={(event) => { event.preventDefault(); start(); }}>
              <div className="focus-presets" aria-label={uiText("预设时长")}>
                {[15, 25, 50].map((value) => <button className="btn" type="button" key={value} aria-pressed={numericMinutes === value} onClick={() => setMinutes(String(value))}>{uiText("{0} 分钟", value)}</button>)}
              </div>
              <label className="focus-field">
                <span>{uiText("专注时长（分钟）")}</span>
                <input type="number" className="inp" min="1" max={MAX_MINUTES} step="1" required value={minutes} onChange={(e) => setMinutes(e.target.value)} />
              </label>
              <label className="focus-field">
                <span>{uiText("要做什么（可选）")}</span>
                <input className="inp" maxLength={100} value={task} onChange={(e) => setTask(e.target.value)} />
              </label>
              <button type="submit" className="btn btn-primary" disabled={saving || !validMinutes}><Play aria-hidden />{uiText("开始专注")}</button>
            </form>}
          </section>
          <section className="focus-card focus-review" aria-labelledby="review-heading">
            <h2 id="review-heading">{uiText("专注统计")}</h2>
            <div className="focus-metrics">
              <div><span>{uiText("今天")}</span><strong>{durationText(summary.days[6].elapsed)}</strong></div>
              <div><span>{uiText("最近 7 天")}</span><strong>{durationText(summary.total)}</strong></div>
              <div><span>{uiText("最近 7 天场次")}</span><strong>{summary.count}</strong></div>
            </div>
            <WeekChart days={summary.days} />
          </section>
        </div>
        <section className="focus-card focus-history" aria-labelledby="sessions-heading">
          <h2 id="sessions-heading">{uiText("最近的专注")}</h2>
          {!state.sessions.length ? <div className="focus-empty"><Clock3 aria-hidden />{uiText("完成第一次专注后，就能在这里复盘。")}</div>
            : <ol>{state.sessions.map((session) => <SessionRow key={session.id} session={session} saving={saving} commit={(note) => save({
              ...state, sessions: state.sessions.map((item) => item === session ? { ...item, note } : item),
            })} />)}</ol>}
        </section>
      </>}
    </main>
  );
}

function WeekChart({ days }: { days: ReturnType<typeof weekSummary>["days"] }) {
  const peak = Math.max(1, ...days.map((day) => day.elapsed));
  return <ol className="focus-week" aria-label={uiText("每日专注时间")}>
    {days.map((day, i) => <li key={day.date} title={uiText("{0} · {1}", day.date, durationText(day.elapsed))}>
      <span className="focus-day-duration">{durationText(day.elapsed)}</span>
      <span className="focus-bar-track" aria-hidden><span style={{ height: `${day.elapsed / peak * 100}%` }} /></span>
      <span>{i === days.length - 1 ? uiText("今天") : dayLabel(day.date)}</span>
    </li>)}
  </ol>;
}

function SessionRow({ session, saving, commit }: { session: Session; saving: boolean; commit: (note: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <li>
    <div className="focus-session">
      <div><strong>{session.title || uiText("未命名专注")}</strong>
        <span>{sessionDate(session.endedAt)} · {session.complete ? uiText("已完成") : uiText("提前结束")}</span>
      </div>
      <span>{durationText(session.elapsed)}</span>
    </div>
    {draft !== null ? <form className="focus-reflection" onSubmit={(e) => {
      e.preventDefault();
      if (saving) return;
      commit(draft.trim());
      setDraft(null);
    }}>
      <label><span>{uiText("复盘笔记")}</span><textarea className="inp" rows={3} maxLength={280} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus /></label>
      <div className="focus-controls">
        <button className="btn btn-primary" type="submit" disabled={saving}>{uiText("保存")}</button>
        <button className="btn" type="button" onClick={() => setDraft(null)}>{uiText("取消")}</button>
      </div>
    </form> : <>
      {session.note && <p className="focus-note">{session.note}</p>}
      <button type="button" className="tool" disabled={saving} onClick={() => setDraft(session.note)}>
        {session.note ? uiText("编辑复盘") : uiText("添加复盘")}
      </button>
    </>}
  </li>;
}

createRoot(document.getElementById("root")!).render(<FocusApp />);
