import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, MoreHorizontal, Search, X } from "lucide-react";
import { t as uiText } from "../_lib/i18n";

const tabbable = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]';

export function Dialog({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), close = useRef(onClose), label = useId();
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled])") || ref.current?.querySelector<HTMLElement>("button:not([disabled])");
    (first || ref.current)?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close.current(); }
      if (event.key !== "Tab") return;
      const nodes = [...(ref.current?.querySelectorAll<HTMLElement>(tabbable) || [])].filter(el => el.getClientRects().length);
      const first = nodes[0], last = nodes.at(-1);
      if (!first) { event.preventDefault(); ref.current?.focus(); }
      else if (event.shiftKey && (document.activeElement === first || !ref.current?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !ref.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); if (before?.isConnected) before.focus(); };
  }, []);
  return createPortal(<div className="su-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close.current(); }}>
    <section ref={ref} className={`su-dialog${wide ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={label} tabIndex={-1}>
      <header className="su-dialog-head"><h2 id={label}>{title}</h2><button type="button" className="icon-btn" aria-label={uiText("关闭")} onClick={() => close.current()}><X className="ico" /></button></header>
      {children}
    </section>
  </div>, document.body);
}

type Option = { value: string; label: string; hint?: string };
export function Select({ value, options, onChange, label, disabled = false, search = false, displayValue }: {
  value: string; options: Option[]; onChange: (value: string) => void; label: string; disabled?: boolean; search?: boolean; displayValue?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), searchRef = useRef<HTMLInputElement>(null);
  const openedAt = useRef({ top: 0, left: 0 });
  const [open, setOpen] = useState(false), [query, setQuery] = useState(""), [index, setIndex] = useState(0);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 250 });
  const id = useId();
  const choices = options.filter(option => `${option.value} ${option.label}`.toLowerCase().includes(query.toLowerCase()));
  const end = () => { setOpen(false); trigger.current?.focus(); };
  const choose = (option: Option) => { onChange(option.value); end(); };
  const start = () => { if (disabled) return; setQuery(""); setIndex(Math.max(0, options.findIndex(option => option.value === value))); setOpen(true); };
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect(), width = Math.min(Math.max(rect.width, search ? 250 : 180), window.innerWidth - 16);
    openedAt.current = { top: rect.top, left: rect.left };
    const below = window.innerHeight - rect.bottom - 12, above = rect.top - 12;
    const flip = below < 180 && above > below;
    const height = Math.min(310, Math.max(100, flip ? above : below));
    setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: flip ? Math.max(8, rect.top - height - 4) : rect.bottom + 4, width, maxHeight: height });
    (search ? searchRef.current : pop.current)?.focus();
  }, [open, search]);
  useEffect(() => {
    if (!open) return;
    const down = (event: MouseEvent) => { if (!pop.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false); };
    const resize = () => setOpen(false);
    const scroll = (event: Event) => {
      if (pop.current?.contains(event.target as Node)) return;
      const rect = trigger.current?.getBoundingClientRect();
      // A click may scroll the trigger into view before opening. Its delayed
      // scroll event must not dismiss the menu at its already-final position.
      if (!rect || rect.top !== openedAt.current.top || rect.left !== openedAt.current.left) setOpen(false);
    };
    document.addEventListener("mousedown", down); window.addEventListener("resize", resize); window.addEventListener("scroll", scroll, true);
    return () => { document.removeEventListener("mousedown", down); window.removeEventListener("resize", resize); window.removeEventListener("scroll", scroll, true); };
  }, [open]);
  useEffect(() => { if (open) pop.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" }); }, [index, open]);
  const key = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); end(); }
    else if (event.key === "Tab") { setOpen(false); trigger.current?.focus(); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setIndex(value => Math.max(0, Math.min(choices.length - 1, value + (event.key === "ArrowDown" ? 1 : -1)))); }
    else if (event.key === "Home" && !search) { event.preventDefault(); setIndex(0); }
    else if (event.key === "End" && !search) { event.preventDefault(); setIndex(choices.length - 1); }
    else if (event.key === "Enter" || (!search && event.key === " ")) { event.preventDefault(); if (choices[index]) choose(choices[index]); }
  };
  return <>
    <button ref={trigger} type="button" className="su-select" disabled={disabled} aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => open ? end() : start()} onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); start(); } }}>
      <span>{displayValue || options.find(option => option.value === value)?.label || value}</span><ChevronDown className="ico" />
    </button>
    {open && createPortal(<div ref={pop} className="su-select-pop" style={position} tabIndex={-1} onKeyDown={key}>
      {search && <label className="su-select-search"><Search className="ico" /><input ref={searchRef} value={query} aria-label={uiText("搜索选项")} onChange={event => { setQuery(event.target.value); setIndex(0); }} aria-controls={id} aria-activedescendant={choices[index] ? `${id}-${index}` : undefined} /></label>}
      <div id={id} role="listbox" aria-label={label} aria-activedescendant={choices[index] ? `${id}-${index}` : undefined}>
        {choices.map((option, i) => <button type="button" role="option" tabIndex={-1} aria-selected={option.value === value} key={option.value} id={`${id}-${i}`} data-index={i} className={`su-option${index === i ? " is-focus" : ""}`} onMouseMove={() => setIndex(i)} onClick={() => choose(option)}>
          <span><span>{option.label}</span>{option.hint && <small>{option.hint}</small>}</span>{option.value === value && <Check className="ico" />}
        </button>)}
        {!choices.length && <p className="su-option-empty">{uiText("没有符合的选项")}</p>}
      </div>
    </div>, document.body)}
  </>;
}

/** Secondary record actions stay out of a narrow renewal card's main row. */
export function ActionMenu({ label, disabled, options }: { label: string; disabled?: boolean; options: { label: string; danger?: boolean; onSelect: () => void }[] }) {
  const [open, setOpen] = useState(false), [position, setPosition] = useState({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const openedAt = useRef({ top: 0, left: 0 });
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect(), height = options.length * 36 + 8;
    openedAt.current = { top: rect.top, left: rect.left };
    setPosition({ left: Math.max(8, Math.min(rect.right - 200, window.innerWidth - 208)), top: rect.bottom + height + 8 < window.innerHeight ? rect.bottom + 4 : Math.max(8, rect.top - height - 4) });
    menu.current?.querySelector<HTMLElement>("button")?.focus();
  }, [open, options.length]);
  useEffect(() => {
    if (!open) return;
    const down = (event: MouseEvent) => { if (!menu.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false); };
    const scroll = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect || rect.top !== openedAt.current.top || rect.left !== openedAt.current.left) setOpen(false);
    };
    const resize = () => setOpen(false);
    document.addEventListener("mousedown", down); window.addEventListener("scroll", scroll, true); window.addEventListener("resize", resize);
    return () => { document.removeEventListener("mousedown", down); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", resize); };
  }, [open]);
  return <><button ref={trigger} type="button" className="icon-btn su-more" disabled={disabled} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}><MoreHorizontal className="ico" /></button>{open && createPortal(<div ref={menu} className="su-action-menu" role="menu" aria-label={label} style={position} onKeyDown={event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === "Tab") { setOpen(false); trigger.current?.focus(); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault(); const buttons = [...menu.current!.querySelectorAll<HTMLButtonElement>("button")];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement), delta = event.key === "ArrowDown" ? 1 : -1;
      buttons[(index + delta + buttons.length) % buttons.length]?.focus();
    }
  }}>{options.map(option => <button key={option.label} type="button" role="menuitem" className={option.danger ? "is-danger" : ""} onClick={() => { close(); option.onSelect(); }}>{option.label}</button>)}</div>, document.body)}</>;
}
