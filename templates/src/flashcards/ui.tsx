import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { t as uiText } from "../_lib/i18n";

export function Dialog({ title, children, footer, onClose, busy = false }: { title: string; children: ReactNode; footer: ReactNode; onClose: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), label = useId();
  const close = useRef(onClose); close.current = onClose;
  const pending = useRef(busy); pending.current = busy;
  useEffect(() => {
    const dialog = ref.current!, previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const cancel = (event: Event) => { event.preventDefault(); if (!pending.current) close.current(); };
    dialog.addEventListener("cancel", cancel);
    return () => { dialog.removeEventListener("cancel", cancel); dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className="fc-dialog" aria-labelledby={label} onClick={e => { if (e.target === e.currentTarget && !busy) { const rect = e.currentTarget.getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose(); } }}>
    <header><h2 id={label}>{title}</h2><button type="button" className="icon-btn" title={uiText("关闭")} aria-label={uiText("关闭")} disabled={busy} onClick={onClose}><X className="ico" /></button></header>
    <div className="fc-dialog-body">{children}</div><footer>{footer}</footer>
  </dialog>;
}

export const errorText = (error: unknown) => {
  if ((error as { code?: string })?.code === "conflict") return uiText("内容已被修改，请重新打开后再保存");
  const code = (error as Error)?.message;
  const messages: Record<string, string> = {
    empty_card: uiText("正面和背面都需要填写"), invalid_card: uiText("卡片格式不正确"), card_too_long: uiText("卡片太长或朗读语言不正确，请缩短后再试"),
    file_too_large: uiText("文件超过2 MiB，请分成较小的文件"), too_many_cards: uiText("一次最多导入1000张卡片"), invalid_quotes: uiText("文件的引号没有正确配对，请检查CSV或文本文件"),
    invalid_columns: uiText("没有找到可读取的列，或列数超过40列"), invalid_mapping: uiText("请选择不同的正面和背面列"), invalid_backup: uiText("这不是受支持的记忆卡JSON备份"),
    progress_not_saved: uiText("未能确认学习进度已保存，请重新打开页面核对后继续"),
    invalid_utf8: uiText("文件不是有效的UTF-8文本"),
  };
  return messages[code] || code || uiText("没保存上");
};
