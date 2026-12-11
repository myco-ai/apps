import "../_lib/sheet.css";
import "./style.css";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createRoot } from "react-dom/client";
import { ChartNoAxesCombined, Download, Minus, Plus, RotateCcw, Save } from "lucide-react";
import { t as uiText, language } from "../_lib/i18n";
import { dark, myco } from "../_lib/myco";
import { compile, ExpressionError, MAX_EXPRESSION, parameters, readExperiment, type Experiment } from "./expression";
import { drawPlot, initialView, pan, pointOf, readable, zoom, type View } from "./plot";

const agentBridge = myco as (typeof myco & { send?: (body: string) => Promise<{ id: string }> }) | undefined;

const sample: Experiment = { title: "", expression: "a*sin(b*x)+c", a: 2, b: 1, c: 0.5, explanation: "" };
const another: Experiment = { ...sample, expression: "a*(x-b)^2+c", a: 0.5, b: 1, c: -1 };
const localKey = "graph-math-v1";
type SavedPlot = Experiment & { view: View };

function readSaved(value: unknown): SavedPlot | null {
  const experiment = readExperiment(value);
  if (!experiment) return null;
  const view = (value as { view?: Partial<View> }).view;
  if (typeof view?.x === "number" && Math.abs(view.x) <= 100_000 &&
      typeof view.y === "number" && Math.abs(view.y) <= 100_000 &&
      typeof view.span === "number" && view.span >= 0.01 && view.span <= 10_000) {
    return { ...experiment, view: { x: view.x, y: view.y, span: view.span } };
  }
  return { ...experiment, view: initialView };
}
const sizeOf = (element: HTMLElement) => ({ width: element.clientWidth, height: element.clientHeight });

function GraphApp() {
  const [experiment, setExperiment] = useState(sample);
  const [view, setView] = useState(initialView);
  const [cursor, setCursor] = useState<number>();
  const [saved, setSaved] = useState<SavedPlot[]>([]);
  const [community, setCommunity] = useState<{ id: string; value: Experiment }[]>([]);
  const [feedback, setFeedback] = useState("");
  const [communityError, setCommunityError] = useState(false);
  const [ready, setReady] = useState(false);
  const [agentTopic, setAgentTopic] = useState("");
  const [agentState, setAgentState] = useState<"ready" | "sending" | "sent" | "failed">("ready");
  const [agentPage, setAgentPage] = useState("");
  const [busy, setBusy] = useState(false);
  const [, updatePreferences] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; view: View }>();
  const storageKey = useRef(localKey);
  const isDark = dark();
  const lang = language();
  const result = useMemo(() => {
    try { return { expression: compile(experiment.expression), error: 0 }; }
    catch (error) { return { expression: undefined, error: error instanceof ExpressionError ? error.column : 1 }; }
  }, [experiment.expression]);
  const at = useMemo(() => result.expression && ((x: number) => result.expression.at(x, experiment)), [result, experiment]);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const loadCommunity = async () => {
      if (!myco?.data) return;
      const request = ++revision;
      try {
        const list = await myco.data.list("experiments");
        if (!active || request !== revision) return;
        setCommunity(list.records.slice(0, 100).flatMap(({ id, data }) => {
          const value = readExperiment(data);
          return value ? [{ id, value }] : [];
        }));
        setCommunityError(false);
      } catch { if (active && request === revision) setCommunityError(true); }
    };
    void (async () => {
      try {
        const ctx = await myco?.ready;
        if (active && ctx?.me.can_edit !== false && ctx?.page.id && agentBridge?.send) setAgentPage(ctx.page.id);
        storageKey.current = `${localKey}:${ctx?.page.id ?? "standalone"}:${ctx?.me.name ?? "local"}`;
        const data: unknown = myco?.storage
          ? await myco.storage.get(storageKey.current) : JSON.parse(localStorage.getItem(storageKey.current) || "null");
        if (active && Array.isArray(data)) setSaved(data.slice(0, 30).flatMap((value) => readSaved(value) ?? []));
        if (active) setReady(true);
      } catch { if (active) setFeedback("无法读取本机画板，请重新打开。"); }
    })();
    void loadCommunity();
    const offRecords = myco?.data?.on((change) => { if (change.collection === "experiments") void loadCommunity(); });
    const offReset = myco?.on?.("reset", loadCommunity);
    const offPreferences = myco?.on?.("preferences", () => updatePreferences((n) => n + 1));
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => updatePreferences((n) => n + 1);
    scheme.addEventListener("change", onScheme);
    return () => {
      active = false;
      offRecords?.();
      offReset?.();
      offPreferences?.();
      scheme.removeEventListener("change", onScheme);
    };
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const paint = () => {
      const size = sizeOf(element);
      if (!size.width || !size.height) return;
      const ratio = Math.min(3, devicePixelRatio || 1);
      element.width = Math.round(size.width * ratio);
      element.height = Math.round(size.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawPlot(context, size, view, isDark, at);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => observer.disconnect();
  }, [at, isDark, view]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    function wheel(event: WheelEvent) {
      if (!element) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const delta = Math.max(-100, Math.min(100, event.deltaY * (event.deltaMode === 1 ? 14 : 1)));
      setView((current) => zoom(current, sizeOf(element), Math.exp(delta / 220), event.clientX - bounds.left, event.clientY - bounds.top));
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  function load(value: Experiment, restoredView = initialView) {
    setExperiment(value);
    setView(restoredView);
    setCursor(undefined);
    setFeedback("");
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const size = sizeOf(event.currentTarget);
    const start = drag.current;
    if (start?.id === event.pointerId) {
      setView(pan(start.view, size.width, event.clientX - start.x, event.clientY - start.y));
      setCursor(undefined);
    } else {
      const { left, top } = event.currentTarget.getBoundingClientRect();
      setCursor(pointOf(view, size, event.clientX - left, event.clientY - top).x);
    }
  }
  function changeZoom(factor: number) {
    if (!canvas.current) return;
    const size = sizeOf(canvas.current);
    setView((current) => zoom(current, size, factor, size.width / 2, size.height / 2));
  }
  async function saveExperiment() {
    const value = readExperiment({ ...experiment, title: experiment.title.trim() || experiment.expression.slice(0, 80) });
    if (!value || !ready || busy) return;
    const existing = saved.findIndex((item) => item.title === value.title);
    if (existing < 0 && saved.length >= 30) { setFeedback("已达 30 个本机画板。请使用已有名称覆盖。"); return; }
    const snapshot = { ...value, view };
    const next = existing >= 0 ? saved.map((item, index) => index === existing ? snapshot : item) : [snapshot, ...saved];
    setBusy(true);
    try {
      if (myco?.storage) await myco.storage.set(storageKey.current, next);
      else localStorage.setItem(storageKey.current, JSON.stringify(next));
      setSaved(next);
      setExperiment(value);
      setFeedback("已保存到本机。");
    } catch { setFeedback("保存失败，请重试。"); }
    finally { setBusy(false); }
  }
  async function exportImage() {
    const source = canvas.current;
    if (!source || !at) return;
    try {
      const image = document.createElement("canvas");
      const width = 1200;
      const height = Math.round(width * source.clientHeight / source.clientWidth);
      image.width = width;
      image.height = height + 56;
      const ctx = image.getContext("2d");
      if (!ctx) throw Error("Canvas unavailable");
      ctx.fillStyle = isDark ? "#191c22" : "#fbfcff";
      ctx.fillRect(0, 0, width, height + 56);
      ctx.fillStyle = isDark ? "#eceef4" : "#242b3f";
      ctx.font = "21px monospace";
      const values = result.expression?.used.map((key) => `${key}=${experiment[key]}`).join("  ");
      ctx.fillText(`y = ${experiment.expression}${values ? "   |   " + values : ""}`, 24, 34, width - 48);
      ctx.translate(0, 56);
      drawPlot(ctx, { width, height }, view, isDark, at);
      const blob = await new Promise<Blob>((resolve, reject) => image.toBlob((value) => value ? resolve(value) : reject(Error("PNG unavailable")), "image/png"));
      if (myco?.download) await myco.download("function-plot.png", blob, "image/png");
      else {
        const url = URL.createObjectURL(blob);
        const link = Object.assign(document.createElement("a"), { href: url, download: "function-plot.png" });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      setFeedback("已导出 PNG。");
    } catch { setFeedback("导出失败，请重试。"); }
  }

  const desiredStep = view.span / 8;
  const magnitude = 10 ** Math.floor(Math.log10(desiredStep));
  const step = ([5, 2, 1].find((factor) => factor * magnitude <= desiredStep) ?? 1) * magnitude;
  const center = Math.round(view.x / step) * step;
  const xRows = Array.from({ length: 7 }, (_, i) => center + (i - 3) * step);
  const updateExpression = (expression: string) => setExperiment({ ...experiment, expression, explanation: "" });

  async function askAgent() {
    const topic = agentTopic.trim();
    if (!topic || !agentPage || !agentBridge?.send || agentState === "sending") return;
    setAgentState("sending");
    try {
      await agentBridge.send([
        "Create one new function experiment in this page with a valid expression, useful initial sliders, and an explanation of what to change, watch and learn.",
        "Page ID: " + agentPage,
        "Follow agent.md for the experiments collection. Write in " + (lang === "en" ? "English." : "Simplified Chinese."),
        "User topic:",
        topic,
      ].join("\n"));
      setAgentTopic("");
      setAgentState("sent");
    } catch { setAgentState("failed"); }
  }

  return <main className="graph-app" lang={lang}>
    <header className="graph-header">
      <div className="graph-title"><ChartNoAxesCombined size={20} aria-hidden /><h1>{uiText("函数画板")}</h1></div>
      <button className="btn" disabled={!at} onClick={() => void exportImage()}><Download size={15} />{uiText("导出 PNG")}</button>
    </header>
    <div className="graph-workspace">
      <section className="graph-card graph-controls">
        <label className="graph-label" htmlFor="function-rule">{uiText("函数表达式")}</label>
        <div className="graph-formula"><span aria-hidden>y =</span><input id="function-rule" className="fi" maxLength={MAX_EXPRESSION} value={experiment.expression} spellCheck={false}
          aria-invalid={!!result.error} aria-describedby="function-help" onChange={(event) => updateExpression(event.target.value)} /></div>
        <div id="function-help" className={result.error ? "graph-error" : "graph-meta"} aria-live="polite">
          {result.error ? uiText("第 {0} 个字符附近的表达式无效。", result.error) : uiText("使用 x、a、b、c，乘法请写成 *。")}
        </div>
        <div className="graph-examples">
          <button className="btn" onClick={() => load(sample)}>{uiText("正弦波")}</button>
          <button className="btn" onClick={() => load(another)}>{uiText("抛物线")}</button>
        </div>
        <details className="graph-meta"><summary>{uiText("表达式参考")}</summary><p><code>+ − * / ^ ( ) · pi · e</code></p><p><code>sin cos tan abs sqrt ln log exp</code></p>{uiText("三角函数使用弧度。")}</details>
        <hr />
        <h2>{uiText("参数")}</h2>
        {!result.expression?.used.length && <p className="graph-meta">{uiText("在表达式中使用 a、b 或 c 即可调节。")}</p>}
        {parameters.filter((key) => result.expression?.used.includes(key)).map((key) => <label key={key} className="graph-range">
          <span>{key}</span><input type="range" aria-label={key} min={-10} max={10} step="0.1" value={experiment[key]}
            onChange={(event) => setExperiment({ ...experiment, [key]: Number(event.target.value) })} />
          <output>{readable(experiment[key])}</output>
        </label>)}
        <hr />
        <label className="graph-label" htmlFor="graph-name">{uiText("本机画板")}</label>
        <div className="graph-save"><input id="graph-name" className="fi" maxLength={80} placeholder={uiText("画板名称")} value={experiment.title}
          onChange={(event) => setExperiment({ ...experiment, title: event.target.value })}/>
          <button className="btn btn-primary" disabled={!ready || busy || !at} onClick={() => void saveExperiment()}><Save size={15}/>{uiText("保存画板")}</button></div>
        {saved.length > 0 && <ul className="graph-list">{saved.map((item) => <li key={item.title}><button className="tool" onClick={() => load(item, item.view)}>{item.title}</button></li>)}</ul>}
        <p className="graph-meta">{uiText("同名保存会覆盖本机画板。")}</p>
        {feedback && <p className="graph-meta" role="status">{uiText(feedback)}</p>}
      </section>
      <div className="graph-content">
        <section className="graph-card graph-plot-card">
          <div className="graph-section-head"><h2>{uiText("函数图像")}</h2>
            <div className="graph-actions">
              <button className="btn" title={uiText("缩小")} aria-label={uiText("缩小")} onClick={() => changeZoom(1.25)}><Minus size={16}/></button>
              <button className="btn" title={uiText("放大")} aria-label={uiText("放大")} onClick={() => changeZoom(0.8)}><Plus size={16}/></button>
              <button className="btn" title={uiText("重置视图")} aria-label={uiText("重置视图")} onClick={() => { setView(initialView); setCursor(undefined); }}><RotateCcw size={15}/></button>
            </div>
          </div>
          <canvas ref={canvas} aria-label={uiText("函数图像")} aria-describedby="plot-help" tabIndex={0}
            onKeyDown={(event) => {
              const arrows: Record<string, [number, number]> = { ArrowLeft: [36, 0], ArrowRight: [-36, 0], ArrowUp: [0, 36], ArrowDown: [0, -36] };
              const offset = arrows[event.key];
              if (!offset) return;
              event.preventDefault();
              setView(pan(view, event.currentTarget.clientWidth, ...offset));
              setCursor(undefined);
            }}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view };
              setCursor(undefined);
            }} onPointerMove={move} onLostPointerCapture={() => { drag.current = undefined; }} onPointerLeave={() => setCursor(undefined)} />
          <div className="graph-footer" id="plot-help">
            {cursor !== undefined && at ? `x = ${readable(cursor)} · y = ${readable(at(cursor))}` : uiText("拖动或用方向键平移，滚轮缩放。")}
          </div>
        </section>
        <section className="graph-card graph-data">
          <h2>{uiText("可见区间数值表")}</h2>
          <table aria-label={uiText("可见区间数值表")}><thead><tr><th scope="row">x</th>{xRows.map((x, i) => <th key={i} scope="col">{readable(x)}</th>)}</tr></thead>
            <tbody><tr><th scope="row">y</th>{xRows.map((x, i) => <td key={i}>{readable(at?.(x) ?? NaN)}</td>)}</tr></tbody>
          </table>
          <p className="graph-meta">{uiText("横线表示该点没有有限实数值。")}</p>
        </section>
        {myco?.data && <section className="graph-card graph-agent">
          <h2>{uiText("Agent 函数实验")}</h2>
          {!agentPage && <p className="graph-meta">{uiText("在关联的聊天里请 Agent 创建实验并写下观察提示。")}</p>}
          {agentPage && <form className="graph-agent-form" onSubmit={(event) => { event.preventDefault(); void askAgent(); }}>
            <input className="fi" aria-label={uiText("想研究什么？")} placeholder={uiText("想研究什么？")} maxLength={320}
              disabled={agentState === "sending"} value={agentTopic} onChange={(event) => setAgentTopic(event.target.value)}/>
            <button className="btn" disabled={!agentTopic.trim() || agentState === "sending"}>{uiText("请 Agent 设计实验")}</button>
          </form>}
          {agentState !== "ready" && <p role="status" className="graph-meta">{agentState === "sent" ? uiText("请求已发送，内容写好后会出现在这里。") :
            agentState === "failed" ? uiText("请求未确认，请检查聊天。") : uiText("正在发送请求…")}</p>}
          {communityError && <p role="status">{uiText("无法载入共享实验。")}</p>}
          {community.length > 0 && <ul className="graph-list">{community.map(({ id, value }) => <li key={id}><button className="tool" onClick={() => load(value)}>{value.title}</button></li>)}</ul>}
          {experiment.explanation && <p className="graph-explanation">{experiment.explanation}</p>}
        </section>}
      </div>
    </div>
  </main>;
}

createRoot(document.querySelector("#root")!).render(<GraphApp />);
