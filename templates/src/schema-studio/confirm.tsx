import { useEffect, useRef } from 'react';
import { t as uiText } from '../_lib/i18n';
export function Confirm({ onClose, onConfirm }: {
    onClose: () => void;
    onConfirm: () => void;
}) { const ref = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null); useEffect(() => { const el = ref.current!, previous = document.activeElement as HTMLElement; el.showModal(); cancel.current?.focus(); const close = (e: Event) => { e.preventDefault(); onClose(); }; el.addEventListener('cancel', close); return () => { el.removeEventListener('cancel', close); el.close(); if (previous?.isConnected)
    previous.focus(); }; }, []); return <dialog className="ss-confirm" ref={ref} aria-labelledby="schema-confirm-title"><h2 id="schema-confirm-title">{uiText('确认删除')}</h2><p>{uiText('删除选中内容及其相关外键？保存结构后才会共享变更。')}</p><button ref={cancel} className="btn" onClick={onClose}>{uiText('取消')}</button><button className="btn ss-danger" onClick={onConfirm}>{uiText('确认删除')}</button></dialog>; }
