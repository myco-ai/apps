import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { t as uiText, language } from "../_lib/i18n";
import { uid } from "../_lib/appkit";
import { CURRENCIES, CYCLES, STATUSES, amountText, annualMinor, digits, draftSubscription, minorAmount, readSubscription, today, validDate, validateDraft, type Currency, type Cycle, type Draft, type Status } from "./domain";
import { cycleName, fieldError, money, saveError, statusName } from "./labels";
import { kit, plans, writePlan, type PlanRecord } from "./model";
import { Dialog, Select } from "./ui";

function asDraft(row?: PlanRecord): Draft {
  const data = row?.data;
  const currency = CURRENCIES.includes(data?.currency as Currency) ? data!.currency : language() === "en" ? "USD" : "CNY";
  return {
    name: typeof data?.name === "string" ? data.name : "", currency,
    amount: Number.isSafeInteger(data?.amount_minor) && Number(data?.amount_minor) >= 0 ? amountText(data!.amount_minor, currency) : "",
    cycle: CYCLES.includes(data?.cycle as Cycle) ? data!.cycle : "monthly", next_date: data ? validDate(data.next_date) ? data.next_date : "" : today(),
    status: STATUSES.includes(data?.status as Status) ? data!.status : "active", category: String(data?.category || ""), url: String(data?.url || ""), note: String(data?.note || ""),
  };
}
export function Editor({ id: existingId, record, onClose }: { id?: string; record?: PlanRecord; onClose: () => void }) {
  const [base, setBase] = useState(() => record ? { ...record, data: { ...record.data } } : undefined);
  const [draft, setDraft] = useState<Draft>(() => asDraft(record));
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  const [id] = useState(() => existingId || uid("sub-"));
  const nameInput = useRef<HTMLInputElement>(null);
  const latest = plans.get(id);
  const missing = (!!existingId || !!base) && !latest;
  const stale = !!latest && (base ? base.version !== latest.version : !saving);
  const readonly = !kit.canEdit || missing;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setDraft(previous => ({ ...previous, [key]: value })); setError(""); };
  const minor = minorAmount(draft.amount, draft.currency);
  const preview = minor === null ? null : annualMinor({ amount_minor: minor, cycle: draft.cycle } as PlanRecord["data"]);
  const submit = async () => {
    if (saving || readonly || stale) return;
    const invalid = validateDraft(draft);
    if (invalid) { setError(fieldError(invalid)); if (invalid === "name") nameInput.current?.focus(); return; }
    setSaving(true); setError("");
    try {
      const normalized = base ? readSubscription(base.data) : null;
      const data = { ...(base?.data || {}), ...draftSubscription(draft, normalized || undefined) };
      if (typeof base?.data.created_at === "string") data.created_at = base.data.created_at;
      await writePlan(id, data, base?.version || 0);
      kit.flash(uiText("订阅已保存")); onClose();
    } catch (error) { setError(saveError(error)); }
    finally { setSaving(false); }
  };
  return <Dialog title={existingId || base ? uiText("订阅详情") : uiText("添加订阅")} onClose={() => { if (!saving) onClose(); }} wide>
    <form className="su-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="su-form-body">
        <p className="su-form-intro">{uiText("手动记录费用和日期，不会代扣费或替你取消服务。")}</p>
        {missing && <p className="su-message" role="status">{uiText("这条订阅已被删除")}</p>}
        {stale && <div className="su-message" role="status"><span>{uiText("这条订阅刚被修改，请载入最新内容后再保存")}</span><button type="button" className="link-btn" disabled={saving} onClick={() => { if (latest) { setBase({ ...latest, data: { ...latest.data } }); setDraft(asDraft(latest)); setError(""); } }}><RefreshCw className="ico" />{uiText("载入最新内容")}</button></div>}
        <label className="su-field su-full"><span>{uiText("订阅名称")}</span><input ref={nameInput} className="inp" autoFocus value={draft.name} maxLength={120} disabled={readonly || saving} aria-label={uiText("订阅名称")} placeholder={uiText("例如：团队云盘")} onChange={event => set("name", event.target.value)} /></label>
        <label className="su-field"><span>{uiText("每期金额")}</span><input className="inp" inputMode="decimal" value={draft.amount} maxLength={32} disabled={readonly || saving} aria-label={uiText("每期金额")} placeholder={digits(draft.currency) ? "0." + "0".repeat(digits(draft.currency)) : "0"} onChange={event => set("amount", event.target.value)} /><small className="su-field-hint">{uiText("最多 {0} 位小数", digits(draft.currency))}</small></label>
        <div className="su-field"><span>{uiText("币种")}</span><Select value={draft.currency} options={CURRENCIES.map(value => ({ value, label: value }))} label={uiText("币种")} search disabled={readonly || saving} onChange={value => set("currency", value as Currency)} /></div>
        <div className="su-field"><span>{uiText("付费周期")}</span><Select value={draft.cycle} options={CYCLES.map(value => ({ value, label: cycleName(value) }))} label={uiText("付费周期")} disabled={readonly || saving} onChange={value => set("cycle", value as Cycle)} /></div>
        <label className="su-field"><span>{draft.status === "trial" ? uiText("试用结束日期") : uiText("下次续费日期")}</span><input className="inp" type="date" value={draft.next_date} disabled={readonly || saving} aria-label={uiText("下次续费日期")} onChange={event => set("next_date", event.target.value)} /></label>
        <div className="su-field"><span>{uiText("状态")}</span><Select value={draft.status} options={STATUSES.map(value => ({ value, label: statusName(value) }))} label={uiText("状态")} disabled={readonly || saving} onChange={value => set("status", value as Status)} /></div>
        <label className="su-field"><span>{uiText("分类")}</span><input className="inp" value={draft.category} maxLength={60} disabled={readonly || saving} aria-label={uiText("分类")} placeholder={uiText("工作、学习或生活")} onChange={event => set("category", event.target.value)} /></label>
        <label className="su-field su-full"><span>{uiText("管理网址（可选）")}</span><input className="inp" inputMode="url" value={draft.url} maxLength={2048} disabled={readonly || saving} aria-label={uiText("管理网址")} placeholder="https://example.com/account" onChange={event => set("url", event.target.value)} /></label>
        <label className="su-field su-full"><span>{uiText("备注")}</span><textarea className="inp" rows={3} value={draft.note} maxLength={4000} disabled={readonly || saving} aria-label={uiText("备注")} placeholder={uiText("记下取消方式、到期前要做的事；不要填写密码或密钥。") } onChange={event => set("note", event.target.value)} /></label>
        {preview !== null && <p className="su-form-preview su-full">{uiText("按此价格折算每年 {0}", money(preview, draft.currency))}{draft.status !== "active" && <span>{uiText("；此状态不计入在用年成本")}</span>}</p>}
        {error && <p className="su-error su-full" role="alert">{error}</p>}
      </div>
      <footer className="su-dialog-foot"><span className="su-foot-hint">{!kit.canEdit ? uiText("只能查看") : ""}</span><button type="button" className="btn" disabled={saving} onClick={onClose}>{uiText("关闭")}</button>{!readonly && <button type="submit" className="btn btn-primary" disabled={saving || stale}>{saving ? uiText("正在保存…") : uiText("保存订阅")}</button>}</footer>
    </form>
  </Dialog>;
}
