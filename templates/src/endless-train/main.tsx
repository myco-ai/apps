import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import { Armchair, Binoculars, EyeOff, Moon, Pause, Play, Sun, TrainFront, X } from "lucide-react";
import { language, t as uiText } from "../_lib/i18n";
import { DEFAULT_SPEED, MAX_SPEED, regionAt, type Light, type View } from "./route";
import { Ride } from "./scene";
import "./style.css";

const views = [
  { value: "exterior", label: () => uiText("外景"), icon: Binoculars },
  { value: "window", label: () => uiText("车窗"), icon: Armchair },
  { value: "front", label: () => uiText("车头"), icon: TrainFront },
] as const;

const regions = {
  ridge: () => uiText("雪岭"),
  forest: () => uiText("针叶林"),
  inlet: () => uiText("松湾"),
};

function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ride = useRef<Ride | null>(null);
  const hideButton = useRef<HTMLButtonElement>(null);
  const exitButton = useRef<HTMLButtonElement>(null);
  const focusHud = useRef(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>("exterior");
  const [light, setLight] = useState<Light>("day");
  const [hidden, setHidden] = useState(false);
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [target, setTarget] = useState(DEFAULT_SPEED);
  const [status, setStatus] = useState({ distance: 0, speed: DEFAULT_SPEED });

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let model: Ride;
    try { model = new Ride(element); } catch { setFailed(true); return; }
    ride.current = model;
    model.onStatus = (distance, speed) => {
      setReady(true);
      setStatus({ distance, speed });
    };
    const synchronize = () => document.hidden ? model.stop() : model.start();
    const lost = (event: Event) => {
      event.preventDefault();
      model.stop();
      setFailed(true);
    };
    const restored = () => {
      setFailed(false);
      synchronize();
    };
    document.addEventListener("visibilitychange", synchronize);
    element.addEventListener("webglcontextlost", lost);
    element.addEventListener("webglcontextrestored", restored);
    synchronize();
    return () => {
      document.removeEventListener("visibilitychange", synchronize);
      element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("webglcontextrestored", restored);
      model.dispose();
      ride.current = null;
    };
  }, []);

  useEffect(() => {
    ride.current?.configure(view, light, paused, target);
  }, [view, paused, target, light]);

  useEffect(() => {
    if (!focusHud.current) return;
    if (hidden) exitButton.current?.focus();
    else hideButton.current?.focus();
    focusHud.current = false;
  }, [hidden]);

  useEffect(() => {
    const bind = (e: KeyboardEvent) => {
      const element = e.target as HTMLElement | null;
      if (!ready || failed || e.altKey || e.ctrlKey || e.metaKey || element?.closest("input, button, [contenteditable]")) return;
      if (e.code === "Space") { e.preventDefault(); if (!e.repeat) setPaused((value) => !value); }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        setTarget((value) => Math.min(MAX_SPEED, Math.max(0, value + (e.key === "ArrowUp" ? 9 : -9))));
      }
      const option = views[Number(e.key) - 1];
      if (option) setView(option.value);
    };
    window.addEventListener("keydown", bind);
    return () => window.removeEventListener("keydown", bind);
  }, [ready, failed]);

  const changeHud = (hide: boolean) => {
    focusHud.current = true;
    setHidden(hide);
  };
  const canRide = ready && !failed;
  const day = light === "day";
  const region = regionAt(status.distance + 4);

  return <main className="ride" onKeyDown={(event) => {
    if (hidden && event.key === "Escape") { event.preventDefault(); changeHud(false); }
  }}>
    <canvas ref={canvas} aria-hidden="true" className="ride-canvas" />
    {canRide && view === "window" && <div className="ride-window" aria-hidden="true" />}
    {!canRide && <div className="ride-message" role={failed ? "alert" : "status"}>
      {failed ? uiText("3D 画面无法启动。请在支持 WebGL 2 的应用或浏览器中打开。") : uiText("正在铺设铁轨…")}
    </div>}
    {(!canRide || !hidden) && <header className="ride-header">
      <div className="ride-panel ride-title">
        <TrainFront size={20} aria-hidden="true" />
        <div><h1>{uiText("无尽列车")}</h1>{canRide && <p>{regions[region]()}</p>}</div>
      </div>
      {canRide && <div className="ride-panel ride-actions">
        <button type="button" onClick={() => setLight(day ? "night" : "day")} aria-label={day ? uiText("切换到夜晚") : uiText("切换到白天")} title={day ? uiText("切换到夜晚") : uiText("切换到白天")}>
          {day ? <Moon size={18} /> : <Sun size={18} />}
        </button>
        <button type="button" ref={hideButton} onClick={() => changeHud(true)} aria-label={uiText("隐藏控制")} title={uiText("隐藏控制")}>
          <EyeOff size={18} />
        </button>
      </div>}
    </header>}
    {canRide && hidden && <button className="ride-panel ride-return" type="button" ref={exitButton}
      onClick={() => changeHud(false)} aria-label={uiText("显示控制")} title={uiText("显示控制")}>
      <X size={18} /><span>{uiText("显示控制")}</span>
    </button>}
    {canRide && !hidden && <footer className="ride-footer">
      <div className="ride-panel ride-views" role="group" aria-label={uiText("视角")}>
        {views.map(({value, label, icon: Icon}) =>
          <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}>
            <Icon size={16} aria-hidden="true" />{label()}
          </button>
        )}
      </div>
      <div className="ride-panel ride-drive">
        <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? uiText("继续乘车") : uiText("暂停乘车")} title={paused ? uiText("继续乘车") : uiText("暂停乘车")}>
          {paused ? <Play size={17} /> : <Pause size={17} />}
        </button>
        <label className="ride-slider">
          <span className="ride-sr">{uiText("目标车速")}</span>
          <input type="range" min={0} max={MAX_SPEED} step={9} value={target} onChange={(event) => setTarget(event.target.valueAsNumber)}
            aria-valuetext={uiText("{0} 公里/小时", target)} />
        </label>
        <output className="ride-speed" aria-live="off" aria-label={uiText("当前车速")}>
          <strong>{Math.round(status.speed)}</strong><span>km/h</span>
        </output>
      </div>
      <div className="ride-panel ride-distance" aria-label={uiText("行驶距离")}>
        <strong>{(status.distance / 1000).toFixed(2)}</strong><span>km</span>
      </div>
    </footer>}
  </main>;
}

document.documentElement.lang = language() === "en" ? "en" : "zh-CN";
document.title = uiText("无尽列车");
createRoot(document.getElementById("root")!).render(<App />);
