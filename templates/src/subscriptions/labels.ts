import { t as uiText, locale } from "../_lib/i18n";
import { digits, today, type Currency, type Cycle, type FieldError, type Status } from "./domain";

export const cycleName = (cycle: Cycle) => ({ monthly: uiText("每月"), quarterly: uiText("每季度"), yearly: uiText("每年"), weekly: uiText("每周") })[cycle];
export const statusName = (status: Status) => ({ active: uiText("在用"), trial: uiText("试用"), cancelled: uiText("已记为停用") })[status];
export const money = (minor: number, currency: Currency) => new Intl.NumberFormat(locale(), { style: "currency", currency, minimumFractionDigits: digits(currency), maximumFractionDigits: digits(currency) }).format(minor / 10 ** digits(currency));
export const dateLabel = (date: string, full = false) => new Intl.DateTimeFormat(locale(), { month: "short", day: "numeric", ...(full || date.slice(0, 4) !== today().slice(0, 4) ? { year: "numeric" as const } : {}) }).format(new Date(date + "T12:00:00"));
export const fieldError = (field: FieldError) => ({
  name: uiText("请填写订阅名称，最多 120 个字"), amount: uiText("请填写有效金额，使用小数点且不要超过该币种的小数位数"),
  currency: uiText("请选择支持的币种"), cycle: uiText("请选择付费周期"), date: uiText("请填写有效的续费日期"), status: uiText("请选择订阅状态"),
  url: uiText("管理网址须为 HTTP 或 HTTPS 地址，且不能含登录凭据"), note: uiText("备注最多 4000 个字"), category: uiText("分类最多 60 个字"),
})[field];
export const saveError = (error: unknown) => {
  const code = (error as { code?: string })?.code;
  return code === "conflict" ? uiText("这条订阅刚被修改，请载入最新内容后再保存") : code === "permission_denied" || code === "forbidden" ? uiText("没有修改权限，请联系页面管理者") : uiText("没有保存成功，请检查连接后重试");
};
