import "../_lib/sheet.css";
import "./style.css";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Flag, Lightbulb, Pencil, Play, Radio, RotateCcw, Square, StepForward } from "lucide-react";
import { t as uiText, language } from "../_lib/i18n";
import { dark, myco } from "../_lib/myco";
import { Board } from "./board";
import { originals } from "./levels";
import { initialState, MAX_SOURCE, parseProgram, ProgramError, reachable, readLevel, simulate, validChallenge,
  type Direction, type Level, type RobotState } from "./robot";

const agentBridge = myco as (typeof myco & { send?: (body: string) => Promise<{ id: string }> }) | undefined;

type Item = { id: string; level: Level; starter: string };
type Progress = { levels: Item[]; cleared: string[] };
const blank: Progress = { levels: [], cleared: [] };
const storageName = "code-quest-v1";
const goalKey = (item: Item) => `${item.id}:${item.level.direction}:${item.level.map}`;
const editable = (level: Level) => ({ title: level.title, rows: level.rows, direction: level.direction });

function readProgress(value: unknown): Progress {
  if (!value || typeof value !== "object") return blank;
  const record = value as Partial<Progress>;
  const levels = Array.isArray(record.levels) ? record.levels.slice(0, 20).flatMap((item) => {
    const level = readLevel(item?.level);
    return level && /^local:[a-z0-9-]{1,45}$/.test(item?.id)
      ? [{ id: item.id, level, starter: "" }] : [];
  }) : [];
  const cleared = Array.isArray(record.cleared) ? record.cleared.filter((id) => typeof id === "string" && id.length <= 170).slice(0, 100) : [];
  return { levels, cleared };
}

function QuestApp() {
  const lang = language();
  const defaults = originals(lang);
  const [progress, setProgress] = useState(blank);
  const [selected, setSelected] = useState(defaults[0].id);
  const [shared, setShared] = useState<Item[]>([]);
  const items = [...defaults, ...progress.levels, ...shared];
  const item = items.find(({ id }) => id === selected) ?? defaults[0];
  const [source, setSource] = useState(defaults[0].starter);
  const [state, setState] = useState(() => initialState(defaults[0].level));
  const [running, setRunning] = useState(false);
  const [hint, setHint] = useState(0);
  const [ready, setReady] = useState(false);
  const [agentTopic, setAgentTopic] = useState("");
  const [agentState, setAgentState] = useState<"ready" | "sending" | "sent" | "failed">("ready");
  const [agentPage, setAgentPage] = useState("");
  const [sharedError, setSharedError] = useState(false);
  const [errorLine, setErrorLine] = useState(0);
  const [saveNote, setSaveNote] = useState("");
  const [levelSaving, setLevelSaving] = useState(false);
  const [draft, setDraft] = useState<ReturnType<typeof editable>>();
  const [tile, setTile] = useState("#");
  const [editorMessage, setEditorMessage] = useState("");
  const [, preferences] = useState(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const simulation = useRef<Generator<RobotState, RobotState>>();
  const currentProgress = useRef(progress);
  const storageKey = useRef(storageName);
  const writes = useRef(Promise.resolve());
  const selectedLevel = useRef(item.level);
  const isDark = dark();

  useEffect(() => {
    let active = true;
    let revision = 0;
    const loadShared = async () => {
      if (!myco?.data) return;
      const request = ++revision;
      try {
        const list = await myco.data.list("challenges");
        if (!active || request !== revision) return;
        setShared(list.records.slice(0, 50).flatMap(({ id, data }) => {
          const level = validChallenge(data);
          return level ? [{ id: "shared:" + id, level, starter: "" }] : [];
        }));
        setSharedError(false);
      } catch { if (active && request === revision) setSharedError(true); }
    };
    void (async () => {
      try {
        const ctx = await myco?.ready;
        if (active && ctx?.me.can_edit !== false && ctx?.page.id && agentBridge?.send) setAgentPage(ctx.page.id);
        storageKey.current = `${storageName}:${ctx?.page.id ?? "standalone"}:${ctx?.me.name ?? "local"}`;
        const value = myco?.storage ? await myco.storage.get(storageKey.current) : JSON.parse(localStorage.getItem(storageKey.current) || "null");
        if (!active) return;
        const data = readProgress(value);
        currentProgress.current = data;
        setProgress(data);
        setReady(true);
      } catch { if (active) setSaveNote("无法读取本机进度，请重新打开。"); }
    })();
    void loadShared();
    const offData = myco?.data?.on((change) => { if (change.collection === "challenges") void loadShared(); });
    const offReset = myco?.on?.("reset", loadShared);
    const offPrefs = myco?.on?.("preferences", () => preferences((n) => n + 1));
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const updateScheme = () => preferences((n) => n + 1);
    scheme.addEventListener("change", updateScheme);
    return () => {
      active = false;
      offData?.();
      offReset?.();
      offPrefs?.();
      scheme.removeEventListener("change", updateScheme);
    };
  }, []);

  function persist(update: (previous: Progress) => Progress, done?: () => void, finish?: () => void) {
    if (!ready) return;
    const operation = async () => {
      const next = update(currentProgress.current);
      if (myco?.storage) await myco.storage.set(storageKey.current, next);
      else localStorage.setItem(storageKey.current, JSON.stringify(next));
      currentProgress.current = next;
      setProgress(next);
      setSaveNote("");
      done?.();
    };
    writes.current = writes.current.then(operation).catch(() => setSaveNote("本机保存失败，请重试。")).finally(finish);
  }

  function reset(level = item.level) {
    setRunning(false);
    simulation.current = undefined;
    setState(initialState(level));
    setErrorLine(0);
  }
  function choose(next: Item) {
    selectedLevel.current = next.level;
    setSelected(next.id);
    setSource(next.starter);
    setDraft(undefined);
    setHint(0);
    reset(next.level);
  }
  // A live shared record may be replaced or deleted while someone is solving it.
  useEffect(() => {
    if (selectedLevel.current.map === item.level.map && selectedLevel.current.direction === item.level.direction) return;
    selectedLevel.current = item.level;
    reset(item.level);
    setHint(0);
  }, [item.level.map, item.level.direction]);

  function prepare() {
    try {
      simulation.current = simulate(item.level, parseProgram(source));
      setErrorLine(0);
      return true;
    } catch (error) {
      setRunning(false);
      setErrorLine(error instanceof ProgramError ? error.line : 1);
      return false;
    }
  }

  function advance() {
    if (!simulation.current && !prepare()) return;
    const next = simulation.current!.next();
    setState(next.value);
    if (next.done || next.value.outcome !== "stepping") {
      simulation.current = undefined;
      setRunning(false);
      const key = goalKey(item);
      if (next.value.outcome === "goal" && !currentProgress.current.cleared.includes(key)) {
        persist((previous) => ({ ...previous, cleared: [key, ...previous.cleared.filter((id) => id !== key)].slice(0, 100) }));
      }
    }
  }

  useEffect(() => {
    if (!running) return;
    const timeout = window.setTimeout(advance, 210);
    return () => window.clearTimeout(timeout);
  }, [running, state, item.level.map, item.level.direction]);

  function insert(snippet: string) {
    const field = editor.current;
    const start = field?.selectionStart ?? source.length;
    const end = field?.selectionEnd ?? start;
    const before = source.slice(0, start);
    const after = source.slice(end);
    const block = `${before && !before.endsWith("\n") ? "\n" : ""}${snippet}\n`;
    const next = before + block + after;
    if (next.length > MAX_SOURCE) return;
    reset();
    setSource(next);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + block.length, start + block.length);
    });
  }

  function openEditor() {
    reset();
    const original = item.id.startsWith("local:") ? item.level : null;
    setDraft(original ? editable(original) : { title: "", rows: ["S....", ".....", ".....", ".....", "....G"], direction: 1 });
    setEditorMessage("");
    setTile("#");
  }

  function editCell(row: number, col: number) {
    if (!draft || levelSaving) return;
    const current = draft.rows[row][col];
    if ((current === "S" || current === "G") && tile !== current) {
      setEditorMessage("请选择一个空格移动起点或信标。");
      return;
    }
    const rows = draft.rows.map((line, r) => [...line].map((cell, c) => {
      if (r === row && c === col) return tile;
      return cell === tile && (tile === "S" || tile === "G") ? "." : cell;
    }).join(""));
    setDraft({ ...draft, rows });
    setEditorMessage("");
  }

  function saveLevel() {
    if (!draft || !ready || levelSaving) return;
    const existingId = item.id.startsWith("local:") ? item.id : null;
    const level = readLevel({ ...draft, map: draft.rows.join("\n"), intro: "", hints: [] });
    if (!level) { setEditorMessage("请输入关卡名称并设置起点和信标。"); return; }
    if (!reachable(level)) { setEditorMessage("起点到信标之间需要一条可通行的路。"); return; }
    if (!existingId && currentProgress.current.levels.length >= 20) { setEditorMessage("最多保存 20 个本机关卡。"); return; }
    const next = { id: existingId ?? "local:" + crypto.randomUUID(), level, starter: "" };
    setLevelSaving(true);
    persist((previous) => ({
      ...previous, levels: existingId ? previous.levels.map((entry) => entry.id === existingId ? next : entry) : [...previous.levels, next].slice(0, 20),
    }), () => choose(next), () => setLevelSaving(false));
  }

  const draftStartRow = draft?.rows.findIndex((row) => row.includes("S")) ?? 0;
  const drawRows = draft?.rows ?? item.level.rows;
  const drawState = draft ? { ...state, row: draftStartRow, col: draft.rows[draftStartRow].indexOf("S"), direction: draft.direction, trail: [] } : state;
  const outcomes = {
    ready: uiText("把机器人送到信标。"),
    stepping: running ? uiText("正在执行第 {0} 行。", state.line) : uiText("停在第 {0} 行。", state.line),
    goal: uiText("已抵达信标！"),
    blocked: uiText("前方被挡住了。"),
    finished: uiText("程序结束，机器人还没到达信标。"),
    limit: uiText("已达到 240 步上限。"),
  };
  const directions = [uiText("北"), uiText("东"), uiText("南"), uiText("西")];
  const displayStatus = errorLine ? uiText("第 {0} 行的指令无效。", errorLine) : outcomes[state.outcome];

  async function askAgent() {
    const topic = agentTopic.trim();
    if (!topic || !agentPage || !agentBridge?.send || agentState === "sending") return;
    setAgentState("sending");
    try {
      await agentBridge.send([
        "Create one new solvable grid challenge in this page with two or three layered hints and a working validation solution in the robot command language.",
        "Page ID: " + agentPage,
        "Follow agent.md for the challenges collection. Write in " + (lang === "en" ? "English." : "Simplified Chinese."),
        "User topic:",
        topic,
      ].join("\n"));
      setAgentTopic("");
      setAgentState("sent");
    } catch { setAgentState("failed"); }
  }

  return <main className="quest-app" lang={lang}>
    <header className="quest-header">
      <div className="quest-heading"><Radio size={21} aria-hidden/><h1>{uiText("编程闯关")}</h1></div>
      <button className="btn" disabled={!ready || running || !!draft} onClick={openEditor}><Pencil size={14}/>{item.id.startsWith("local:") ? uiText("编辑关卡") : uiText("新建关卡")}</button>
    </header>
    <div className="quest-workspace">
      <section className="quest-card quest-field">
        {draft ? <div className="quest-level">
          <label className="quest-label" htmlFor="quest-name">{uiText("关卡名称")}</label>
          <input className="fi" id="quest-name" disabled={levelSaving} maxLength={80} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })}/>
        </div> : <div className="quest-level">
          <label className="quest-label" htmlFor="quest-level">{uiText("关卡")}</label>
          <select id="quest-level" className="fi" value={item.id} onChange={(event) => {
            const next = items.find(({ id }) => id === event.target.value);
            if (next) choose(next);
          }}>
            <optgroup label={uiText("练习关卡")}>{defaults.map((entry) => <option key={entry.id} value={entry.id}>{entry.level.title}</option>)}</optgroup>
            {progress.levels.length > 0 && <optgroup label={uiText("本机关卡")}>{progress.levels.map((entry) => <option key={entry.id} value={entry.id}>{entry.level.title}</option>)}</optgroup>}
            {shared.length > 0 && <optgroup label={uiText("Agent 挑战")}>{shared.map((entry) => <option key={entry.id} value={entry.id}>{entry.level.title}</option>)}</optgroup>}
          </select>
          {item.level.intro && <p className="quest-meta">{item.level.intro}</p>}
        </div>}
        <Board rows={drawRows} state={drawState} dark={isDark} edit={!!draft} editCell={editCell}/>
        {draft ? <div className="quest-editor-tools">
          <div className="quest-bar">
            {([["#", uiText("岩壁")], [".", uiText("清除")], ["S", uiText("起点")], ["G", uiText("信标")]] as const)
              .map(([value, label]) => <button type="button" className="btn" aria-pressed={tile === value} key={value} onClick={() => setTile(value)}>{label}</button>)}
          </div>
          <label className="quest-label" htmlFor="quest-direction">{uiText("起始朝向")}</label>
          <select className="fi" disabled={levelSaving} id="quest-direction" value={draft.direction} onChange={(event) => setDraft({ ...draft, direction: Number(event.target.value) as Direction })}>
            {directions.map((name, index) => <option value={index} key={index}>{name}</option>)}
          </select>
          {editorMessage && <p className="quest-meta" role="status">{uiText(editorMessage)}</p>}
          <div className="quest-bar">
            <button className="btn btn-primary" disabled={levelSaving} onClick={saveLevel}>{uiText("保存关卡")}</button>
            <button className="btn" disabled={levelSaving} onClick={() => setDraft(undefined)}>{uiText("取消")}</button>
          </div>
        </div> : <div className="quest-board-status">
          <Flag size={14} aria-hidden/><span>{uiText("第 {0} 行 · 第 {1} 列 · 朝{2}", state.row + 1, state.col + 1, directions[state.direction])}</span>
          <span>{uiText("{0} 步", state.steps)}</span>
        </div>}
        {!draft && <>
          <div className="quest-run quest-bar">
            <button className="btn btn-primary" disabled={!ready || running} onClick={() => { if (simulation.current || prepare()) setRunning(true); }}><Play size={14}/>{uiText("运行")}</button>
            <button className="btn" disabled={!ready || running} onClick={advance}><StepForward size={14}/>{uiText("单步")}</button>
            <button className="btn" disabled={!running} onClick={() => setRunning(false)}><Square size={14}/>{uiText("停止")}</button>
            <button className="btn" disabled={running} onClick={() => reset()}><RotateCcw size={14}/>{uiText("重置机器人")}</button>
          </div>
          <div className="quest-status" data-outcome={errorLine ? "invalid" : state.outcome} role="status">{displayStatus}</div>
        </>}
      </section>
      <div className="quest-panels">
        {!draft && <section className="quest-card quest-editor">
          <div className="quest-section-head"><h2><label htmlFor="quest-program">{uiText("指令编辑器")}</label></h2>
            <span>{progress.cleared.includes(goalKey(item)) ? uiText("此关已完成") : uiText("本机进度：已完成 {0} 个练习", defaults.filter((entry) => progress.cleared.includes(goalKey(entry))).length)}</span></div>
          <div className="quest-palette" aria-label={uiText("插入指令")}>
            {(Object.entries({
              [uiText("前进")]: "move",
              [uiText("左转")]: "left",
              [uiText("右转")]: "right",
              [uiText("重复")]: "repeat 3 {\n  move\n}",
              [uiText("条件")]: "if clear {\n  move\n} else {\n  right\n}",
            })).map(([label, snippet]) => <button className="btn" disabled={running} key={snippet} onClick={() => insert(snippet)}>{label}</button>)}
          </div>
          <div className="quest-source">
            <textarea id="quest-program" ref={editor} maxLength={MAX_SOURCE} spellCheck={false} readOnly={running} aria-invalid={!!errorLine}
              value={source} onChange={(event) => { reset(); setSource(event.target.value); }}/>
          </div>
        </section>}
        {!draft && item.level.hints.length > 0 && <section className="quest-card quest-help">
          <div className="quest-section-head"><h2><Lightbulb size={16} aria-hidden/>{uiText("分层提示")}</h2>
            <button className="btn" disabled={hint >= item.level.hints.length} onClick={() => setHint((n) => n + 1)}>{hint ? uiText("下一条提示") : uiText("查看提示")}</button></div>
          {hint > 0 && <ol>{item.level.hints.slice(0, hint).map((part, index) => <li key={index}>{part}</li>)}</ol>}
        </section>}
        <section className="quest-card quest-reference">
          <details><summary>{uiText("指令速查")}</summary>
            <p><code>move · left · right</code></p><p><code>repeat 1–12 &#123; … &#125;</code></p><p><code>if clear &#123; … &#125; else &#123; … &#125;</code></p>
            <p className="quest-meta">{uiText("前方无岩壁且未到边界时，clear 为真。# 后为注释。")}</p>
          </details>
          {myco?.data && !agentPage && <p className="quest-meta">{uiText("可在关联的聊天里请 Agent 设计挑战和分层提示。")}</p>}
          {agentPage && <form className="quest-agent-form" onSubmit={(event) => { event.preventDefault(); void askAgent(); }}>
            <input className="fi" aria-label={uiText("想练习什么？")} placeholder={uiText("想练习什么？")} maxLength={320}
              disabled={agentState === "sending"} value={agentTopic} onChange={(event) => setAgentTopic(event.target.value)}/>
            <button className="btn" disabled={!agentTopic.trim() || agentState === "sending"}>{uiText("请 Agent 设计挑战")}</button>
          </form>}
          {agentState !== "ready" && <p role="status" className="quest-meta">{agentState === "sent" ? uiText("请求已发送，内容写好后会出现在这里。") :
            agentState === "failed" ? uiText("请求未确认，请检查聊天。") : uiText("正在发送请求…")}</p>}
          {sharedError && <p role="status">{uiText("无法载入共享挑战。")}</p>}
          {saveNote && <p className="quest-meta" role="status">{uiText(saveNote)}</p>}
        </section>
      </div>
    </div>
  </main>;
}

createRoot(document.querySelector("#root")!).render(<QuestApp />);
