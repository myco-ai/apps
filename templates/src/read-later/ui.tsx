// Small shared pieces: popovers, dialogs, the site's mark, generated
// covers, dates said the way people say them, and per-person settings.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { t as uiText, locale } from "../_lib/i18n";
import { themeMedia } from "../_lib/appearance";
import { domainOf, siteOf, str, type Article } from "./model";

export type Anchor = { x: number; y: number; w: number; h: number };
export const rectOf = (el: Element): Anchor => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

export function Pop({ at, onClose, children, width, align = "left", className = "", above = false }: {
  at: Anchor; onClose: () => void; children: ReactNode; width?: number; align?: "left" | "right" | "center"; className?: string; above?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    let left = align === "right" ? at.x + at.w - r.width : align === "center" ? at.x + at.w / 2 - r.width / 2 : at.x;
    let top = above ? at.y - r.height - 8 : at.y + at.h + 4;
    if (left + r.width > vw - 8) left = vw - 8 - r.width;
    if (left < 8) left = 8;
    if (above && top < 8) top = at.y + at.h + 8;
    if (!above && top + r.height > vh - 8) top = Math.max(8, at.y - r.height - 4);
    setPos({ left, top });
  }, [at.x, at.y, at.w, at.h, align, above]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const t = window.setTimeout(() => document.addEventListener("mousedown", down), 0);
    window.addEventListener("keydown", key, true);
    return () => { window.clearTimeout(t); document.removeEventListener("mousedown", down); window.removeEventListener("keydown", key, true); };
  }, [onClose]);
  return createPortal(<div ref={ref} className={`pop ${className}`} style={{ left: pos.left, top: pos.top, width }} onContextMenu={(e) => e.preventDefault()}>{children}</div>, document.body);
}

export function Dialog({ title, onClose, children, foot, wide = false, className = "" }: { title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean; className?: string }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    <div className="rl-modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`rl-modal${wide ? " is-wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        <div className="rl-modal-head">
          <div className="rl-modal-title">{title}</div>
          <button type="button" className="icon-btn" aria-label={uiText("关闭")} title={uiText("关闭")} onClick={onClose}><X className="ico" /></button>
        </div>
        <div className="rl-modal-body">{children}</div>
        {foot && <div className="rl-modal-foot">{foot}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** A quiet, stable hue per site: covers and marks are told apart without
 *  loud colour. */
export function hueOf(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}
const initial = (a: Article) => {
  const s = siteOf(a).replace(/^(the|a)\s+/i, "");
  return (Array.from(s.trim())[0] || "·").toUpperCase();
};
export function SiteMark({ a, size = 18 }: { a: Article; size?: number }) {
  const icon = str(a.icon);
  const [bad, setBad] = useState(false);
  if (icon.startsWith("data:image/") && !bad) return <img className="rl-mark is-img" src={icon} alt="" width={size} height={size} onError={() => setBad(true)} />;
  const hue = hueOf(domainOf(a.url) || siteOf(a));
  return <span className="rl-mark" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.56), ["--h" as string]: hue }}>{initial(a)}</span>;
}
/** The saved thumbnail, or a calm generated cover: the site's hue, its
 *  initial and the title's first words set large. */
export function Cover({ a, className = "" }: { a: Article; className?: string }) {
  const thumb = str(a.thumb);
  const [bad, setBad] = useState(false);
  if (thumb.startsWith("data:image/") && !bad) return <div className={`rl-cover ${className}`}><img src={thumb} alt="" onError={() => setBad(true)} /></div>;
  const hue = hueOf(domainOf(a.url) || siteOf(a));
  return (
    <div className={`rl-cover is-gen ${className}`} style={{ ["--h" as string]: hue }} aria-hidden="true">
      <span className="rl-cover-initial">{initial(a)}</span>
      <span className="rl-cover-lines"><i /><i /><i /></span>
      <span className="rl-cover-site">{siteOf(a)}</span>
    </div>
  );
}

/** 今天 / 昨天 / 3 天前 / 12月5日 / 2025年3月1日 */
export function when(iso: unknown, now = new Date()) {
  const t = new Date(str(iso));
  if (!Number.isFinite(t.getTime())) return "";
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(t)) / 86400000);
  if (days <= 0) return uiText("今天");
  if (days === 1) return uiText("昨天");
  if (days < 7) return uiText("{0} 天前", days);
  const sameYear = t.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale(), sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" }).format(t);
}
export function fullDate(iso: unknown) {
  const t = new Date(str(iso));
  return Number.isFinite(t.getTime()) ? new Intl.DateTimeFormat(locale(), { year: "numeric", month: "long", day: "numeric" }).format(t) : str(iso);
}
export const mins = (n: number) => n ? uiText("{0} 分钟", n) : "";

export function useDark() {
  const q = themeMedia();
  const [d, setD] = useState(q.matches);
  useEffect(() => { const f = () => setD(q.matches); q.addEventListener("change", f); return () => q.removeEventListener("change", f); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return d;
}
export function useNarrow(px = 860) {
  const [n, setN] = useState(() => window.innerWidth <= px);
  useEffect(() => { const f = () => setN(window.innerWidth <= px); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, [px]);
  return n;
}

/** Per-person preferences on this device (never shared page data). */
export const local = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(`myco-read-later-${k}`); return v ? JSON.parse(v) as T : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`myco-read-later-${k}`, JSON.stringify(v)); } catch { /* (a private window) */ } },
};

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* (no clipboard permission) */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}

export const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};
