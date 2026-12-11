import "../_lib/sheet.css";
import "./subscriptions.css";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, CalendarClock, Check, ChevronRight, CircleAlert, CreditCard, LayoutGrid, List, Plus, Search, X } from "lucide-react";
import { mount, Toast, useKit } from "../_lib/appkit";
import { t as uiText } from "../_lib/i18n";
import { save } from "../_lib/myco";
import { CURRENCIES, STATUSES, daysBetween, nextRenewal, readSubscription, renewalBucket, today, yearlyTotals, type Bucket, type Subscription } from "./domain";
import { cycleName, dateLabel, money, saveError, statusName } from "./labels";
import { Editor } from "./editor";
import { deletePlan, kit, observeChanges, pending, plans, writePlan, type PlanRecord } from "./model";
import { ActionMenu, Dialog, Select } from "./ui";

type Item = { row: PlanRecord; plan: Subscription };
const buckets: Bucket[] = ["overdue", "week", "month", "later"];
const bucketName = (bucket: Bucket) => ({ overdue: uiText("日期已过"), week: uiText("未来 7 天"), month: uiText("8–30 天内"), later: uiText("更晚") })[bucket];

function App() {
  useKit(kit);
  const [date, setDate] = useState(today);
  const [query, setQuery] = useState(""), [status, setStatus] = useState("all"), [currency, setCurrency] = useState("all");
  const [view, setView] = useState<"renewals" | "all">("renewals");
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [action, setAction] = useState<{ id: string; version: number; kind: "renew" | "cancel" | "delete" } | null>(null);
  const [acting, setActing] = useState(false), [actionError, setActionError] = useState("");
  useEffect(() => {
    const refresh = () => setDate(today());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const valid = useMemo(() => plans.rows.flatMap(row => { const plan = readSubscription(row.data); return plan ? [{ row, plan }] : []; }), [kit.version]);
  const validIds = new Set(valid.map(item => item.row.id));
  const invalid = plans.rows.filter(row => !validIds.has(row.id));
  let totals: ReturnType<typeof yearlyTotals> = [], totalError = false;
  try { totals = yearlyTotals(valid.map(item => item.plan)); } catch { totalError = true; }
  const activeCount = valid.filter(item => item.plan.status === "active").length;
  const trialCount = valid.filter(item => item.plan.status === "trial").length;
  const dueCount = valid.filter(item => item.plan.status !== "cancelled" && daysBetween(date, item.plan.next_date) <= 7).length;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = valid.filter(({ plan }) => (status === "all" || status === plan.status) && (currency === "all" || currency === plan.currency) && words.every(word => `${plan.name} ${plan.category} ${plan.note}`.toLowerCase().includes(word)))
    .sort((a, b) => a.plan.next_date.localeCompare(b.plan.next_date) || a.plan.name.localeCompare(b.plan.name));
  const item = action ? valid.find(item => item.row.id === action.id) : null;
  const actionStale = !!action && !!item && action.version !== item.row.version;
  let renewedDate = "";
  if (item && action?.kind === "renew") { try { renewedDate = nextRenewal(item.plan, date); } catch { /* keep the dialog actionable without crashing */ } }
  const record = editor?.id ? plans.get(editor.id) || undefined : undefined;
  const act = (id: string, kind: "renew" | "cancel" | "delete") => { const record = plans.get(id); if (record) setAction({ id, version: record.version, kind }); setActionError(""); };
  const confirm = async () => {
    if (!action || !item || acting || actionStale || (action.kind === "renew" && !renewedDate)) return;
    setActing(true); setActionError("");
    const previous = { ...item.row.data }, instant = new Date().toISOString();
    try {
      if (action.kind === "delete") {
        await deletePlan(item.row.id, item.row.version);
        kit.flash(uiText("订阅记录已删除"), () => { void writePlan(item.row.id, previous, 0).catch(error => kit.flash(saveError(error))); });
      } else {
        const patch = action.kind === "cancel" ? { status: "cancelled" as const } : { next_date: renewedDate, status: "active" as const, last_renewed_at: instant };
        await writePlan(item.row.id, { ...previous, ...patch, updated_at: instant }, item.row.version);
        kit.flash(action.kind === "cancel" ? uiText("已记录停用") : uiText("已记录续费，日期已前移"));
      }
      setAction(null);
    } catch (error) { setActionError(saveError(error)); }
    finally { setActing(false); }
  };
  const exportRecords = async () => {
    try { await save(`subscriptions-${date}.json`, JSON.stringify({ schema: 1, exported_at: new Date().toISOString(), subscriptions: plans.rows.map(row => ({ ...row.data, id: row.id })) }, null, 2), "application/json"); kit.flash(uiText("已存到下载")); }
    catch { kit.flash(uiText("导出失败，请重试")); }
  };

  return <div className="app su">
    <header className="su-header"><span className="su-app-mark" aria-hidden="true"><CreditCard /></span><div className="su-heading"><h1>{uiText("订阅管家")}</h1><p>{uiText("记住下一次续费，让每笔订阅心里有数。")}</p></div><span className="su-grow" /><span className="su-save-state" role="status">{!kit.canEdit ? uiText("只能查看") : kit.pending ? uiText("正在保存…") : kit.failed ? uiText("没保存上") : uiText("已保存")}</span><button type="button" className="icon-btn su-export" aria-label={uiText("导出订阅记录")} title={uiText("导出订阅记录")} disabled={!plans.rows.length} onClick={() => void exportRecords()}><ArrowDownToLine className="ico" /></button><button type="button" className="btn btn-primary" aria-label={uiText("添加订阅")} disabled={!kit.canEdit} onClick={() => setEditor({})}><Plus className="ico" /><span>{uiText("添加订阅")}</span></button></header>
    <main className="su-content">
      <div className="su-overview"><div><span className="su-eyebrow">{uiText("在用订阅的年成本")}</span><h2>{activeCount ? uiText("{0} 项在用订阅", activeCount) : uiText("费用清楚，到期不慌")}</h2></div><div className="su-overview-meta"><span><i className="su-dot" />{uiText("7 天内到期或已逾期：{0} 项", dueCount)}</span>{trialCount > 0 && <span>{uiText("{0} 项试用，未计入年成本", trialCount)}</span>}</div></div>
      {totals.length > 0 && <div className="su-totals" aria-label={uiText("按币种汇总年成本")}>{totals.map(total => <section className="su-total" key={total.currency}><div className="su-total-head"><span className="su-currency">{total.currency}</span><span>{uiText("{0} 项在用", total.count)}</span></div><strong>{money(total.minor, total.currency)}<small>{uiText("/ 年")}</small></strong><p>{uiText("月均 {0}", money(total.minor / 12, total.currency))}</p></section>)}</div>}
      <p className="su-estimate-note">{uiText("按当前在用价格折算；月付 ×12、季付 ×4、周付 ×52。试用和已停用不计入，不做币种换算。")}</p>
      {totalError && <div className="su-message" role="alert"><CircleAlert className="ico" />{uiText("汇总金额过大，请检查订阅价格后重试")}</div>}
      {invalid.length > 0 && <div className="su-message"><CircleAlert className="ico" /><span>{uiText("{0} 条记录有无效价格或日期，未计入看板和汇总", invalid.length)}</span><button type="button" className="link-btn" onClick={() => { setView("all"); setStatus("invalid"); }}>{uiText("查看并修正")}</button></div>}
      <div className="su-toolbar"><div className="seg" role="radiogroup" aria-label={uiText("显示方式")}><button type="button" role="radio" aria-checked={view === "renewals"} className={view === "renewals" ? "is-on" : ""} onClick={() => { setView("renewals"); if (status === "cancelled" || status === "invalid") setStatus("all"); }}><LayoutGrid className="ico" />{uiText("续费看板")}</button><button type="button" role="radio" aria-checked={view === "all"} className={view === "all" ? "is-on" : ""} onClick={() => setView("all")}><List className="ico" />{uiText("全部订阅")}</button></div><label className="su-search"><Search className="ico" /><input value={query} aria-label={uiText("搜索订阅")} placeholder={uiText("搜索名称、分类和备注")} onChange={event => setQuery(event.target.value)} />{query && <button type="button" className="icon-btn" aria-label={uiText("清除搜索")} onClick={() => setQuery("")}><X className="ico" /></button>}</label><Select value={status} options={[{ value: "all", label: uiText("全部状态") }, ...STATUSES.map(value => ({ value, label: statusName(value) })), ...(invalid.length ? [{ value: "invalid", label: uiText("待修正") }] : [])]} displayValue={status === "all" ? uiText("状态") : undefined} onChange={value => { setStatus(value); if (value === "cancelled" || value === "invalid") setView("all"); }} label={uiText("筛选状态")} /><Select value={currency} options={[{ value: "all", label: uiText("全部币种") }, ...CURRENCIES.map(value => ({ value, label: value })) ]} displayValue={currency === "all" ? uiText("币种") : undefined} onChange={setCurrency} label={uiText("筛选币种")} search /></div>
      {!plans.rows.length ? <div className="su-empty"><CalendarClock /><h3>{uiText("从一项订阅开始")}</h3><p>{uiText("填上金额和下一次续费日，试用到期也能记在这里。")}</p><button type="button" className="btn" disabled={!kit.canEdit} onClick={() => setEditor({})}><Plus className="ico" />{uiText("添加订阅")}</button></div>
        : status === "invalid" ? <div className="su-invalid-list">{invalid.map(row => <button type="button" key={row.id} className="su-invalid-row" onClick={() => setEditor({ id: row.id })}><CircleAlert className="ico" /><span>{String(row.data.name || uiText("未命名订阅"))}</span><span className="su-grow" /><span>{uiText("待修正")}</span><ChevronRight className="ico" /></button>)}</div>
          : !filtered.length ? <div className="su-empty is-small"><Search /><h3>{uiText("没有符合的订阅")}</h3><p>{uiText("换个搜索词，或清除筛选条件。")}</p><button type="button" className="btn" onClick={() => { setQuery(""); setStatus("all"); setCurrency("all"); }}>{uiText("清除筛选")}</button></div>
            : view === "renewals" ? <div className="su-board">{buckets.map(bucket => {
              const entries = filtered.filter(item => renewalBucket(item.plan, date) === bucket);
              return <section className={`su-column is-${bucket}`} key={bucket}><header><span><i className="su-dot" />{bucketName(bucket)}</span><span>{entries.length}</span></header><div className="su-column-items">{entries.map(item => <PlanCard key={item.row.id} item={item} date={date} onOpen={() => setEditor({ id: item.row.id })} onAction={kind => act(item.row.id, kind)} />)}{!entries.length && <p className="su-column-empty">{uiText("这里暂无到期订阅")}</p>}</div></section>;
            })}</div> : <div className="su-list">{filtered.map(item => <PlanCard key={item.row.id} item={item} date={date} row onOpen={() => setEditor({ id: item.row.id })} onAction={kind => act(item.row.id, kind)} />)}</div>}
      <p className="su-bottom-note">{uiText("日期和停用状态由你或 agent 手动维护；这里不会更改服务商账户，也不会在后台推送提醒。")}</p>
    </main>
    {editor && <Editor key={editor.id || "new"} id={editor.id} record={record} onClose={() => setEditor(null)} />}
    {action && <Dialog title={action.kind === "renew" ? uiText("记录已续费？") : action.kind === "cancel" ? uiText("记录已停用？") : uiText("删除订阅记录？")} onClose={() => { if (!acting) setAction(null); }}>
      <div className="su-confirm-body"><strong>{item?.plan.name || uiText("这条订阅已被删除")}</strong><p>{action.kind === "renew" ? uiText("确认你已完成续费。这里只将记录移到下一个账期，不会扣费。") : action.kind === "cancel" ? uiText("只更新这里的状态，不会替你向服务商退订。请先在服务商账户里确认。") : uiText("只删除这条记录，不会取消服务商的订阅。")}</p>{item && action.kind === "renew" && renewedDate && <div className="su-confirm-date"><CalendarClock className="ico" /><span>{uiText("下次续费：{0}", dateLabel(renewedDate, true))}</span></div>}{actionStale && <p className="su-error" role="alert">{uiText("这条订阅刚被修改，请关闭后重新确认")}</p>}{item && action.kind === "renew" && !renewedDate && <p className="su-error" role="alert">{uiText("无法推算下期日期，请编辑订阅后重试")}</p>}{actionError && <p className="su-error" role="alert">{actionError}</p>}</div><footer className="su-dialog-foot"><button type="button" className="btn" disabled={acting} onClick={() => setAction(null)}>{uiText("取消")}</button><button type="button" className={`btn${action.kind === "delete" ? " su-danger" : " btn-primary"}`} disabled={!item || acting || actionStale || (action.kind === "renew" && !renewedDate) || pending.has(action.id)} onClick={() => void confirm()}>{acting ? uiText("正在保存…") : action.kind === "renew" ? uiText("确认记录续费") : action.kind === "cancel" ? uiText("确认记录停用") : uiText("删除记录")}</button></footer>
    </Dialog>}
    <Toast kit={kit} />
  </div>;
}

function PlanCard({ item: { row: record, plan }, date, row = false, onOpen, onAction }: { item: Item; date: string; row?: boolean; onOpen: () => void; onAction: (kind: "renew" | "cancel" | "delete") => void }) {
  const days = daysBetween(date, plan.next_date), busy = pending.has(record.id);
  const due = days < 0 ? uiText("已逾期 {0} 天", -days) : days === 0 ? uiText("今天到期") : days === 1 ? uiText("明天到期") : uiText("{0} 天后", days);
  return <article className={`su-plan${row ? " is-row" : ""}${plan.status === "cancelled" ? " is-cancelled" : ""}`} data-plan={record.id}>
    <button type="button" className="su-plan-open" onClick={onOpen} aria-label={uiText("查看订阅：{0}", plan.name)}><span className="su-brand" aria-hidden="true">{[...plan.name][0]?.toUpperCase()}</span><span className="su-plan-title"><strong title={plan.name}>{plan.name}</strong><span>{plan.category || uiText("未分类")}{plan.status !== "active" && <i className={`su-status is-${plan.status}`}>{statusName(plan.status)}</i>}</span></span><span className="su-plan-price"><strong>{money(plan.amount_minor, plan.currency)}</strong><span>{plan.currency} · {cycleName(plan.cycle)}</span></span></button>
    <div className={`su-plan-date${days < 0 && plan.status !== "cancelled" ? " is-overdue" : ""}`}><CalendarClock className="ico" /><span>{plan.status === "cancelled" ? uiText("已停止跟踪续费") : `${dateLabel(plan.next_date)} · ${due}`}</span>{plan.status === "trial" && <span className="su-trial-label">{uiText("试用结束")}</span>}</div>
    {plan.note && <p className="su-plan-note">{plan.note}</p>}
    <footer className="su-plan-actions">{plan.url && <a href={plan.url} target="_blank" rel="noreferrer noopener" className="su-manage" aria-label={uiText("前往管理：{0}", plan.name)}>{uiText("管理订阅")}<ArrowUpRight className="ico" /></a>}<span className="su-grow" />{plan.status !== "cancelled" && <button type="button" className="su-renew-action" disabled={!kit.canEdit || busy} onClick={() => onAction("renew")}><Check className="ico" />{uiText("记为已续费")}</button>}<ActionMenu label={uiText("更多操作：{0}", plan.name)} disabled={!kit.canEdit || busy} options={[...(plan.status !== "cancelled" ? [{ label: uiText("记为停用"), onSelect: () => onAction("cancel") }] : []), { label: uiText("删除订阅记录"), danger: true, onSelect: () => onAction("delete") }]} /></footer>
  </article>;
}

void mount(kit, App, async () => observeChanges());
