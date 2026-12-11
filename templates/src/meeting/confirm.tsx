import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { t as uiText } from "../_lib/i18n";

/** Actions originate only in this button handler, never in dialog.returnValue
 * or a delayed close event. Cancellation cannot authorize a destructive write. */
export function MeetingConfirm({ title, text, label, danger = false, onClose, onConfirm }: { title: string; text: string; label: string; danger?: boolean; onClose: () => void; onConfirm: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null), active = useRef(true), pending = useRef(false);
  const latestClose = useRef(onClose); latestClose.current = onClose;
  const [busy, setBusy] = useState(false), [error, setError] = useState(""); const name = useId();
  useEffect(() => {
    active.current = true;
    const el = dialog.current!, previous = document.activeElement as HTMLElement | null;
    el.showModal(); cancel.current?.focus();
    const escape = (event: Event) => { event.preventDefault(); if (!pending.current) latestClose.current(); };
    el.addEventListener("cancel", escape);
    return () => { active.current = false; el.removeEventListener("cancel", escape); el.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  const confirm = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { await onConfirm(); if (active.current) latestClose.current(); }
    catch (e) { if (active.current) setError((e as Error).message || uiText("没有完成，请核对页面后再试。")); }
    finally { pending.current = false; if (active.current) setBusy(false); }
  };
  return <dialog ref={dialog} className="mt-confirm" aria-labelledby={name} aria-describedby={name + "-text"}>
    <div className="mt-confirm-head"><h2 id={name}>{title}</h2><button type="button" className="icon-btn" disabled={busy} title={uiText("关闭")} aria-label={uiText("关闭")} onClick={onClose}><X className="ico" /></button></div>
    <p id={name + "-text"}>{text}</p>{error && <p className="mt-confirm-error" role="alert">{error}</p>}
    <div className="mt-confirm-foot"><button ref={cancel} type="button" className="btn" disabled={busy} onClick={onClose}>{uiText("取消")}</button><button type="button" className={danger ? "btn mt-confirm-danger" : "btn btn-primary"} disabled={busy} onClick={() => void confirm()}>{busy ? uiText("正在处理") : label}</button></div>
  </dialog>;
}
