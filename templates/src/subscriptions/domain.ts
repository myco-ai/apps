/** Prices are integer minor units. A yearly estimate is not a bill forecast. */
export const CURRENCIES = ["CNY", "USD", "EUR", "GBP", "JPY", "HKD", "TWD", "KRW", "SGD", "AUD", "CAD", "CHF", "INR", "BRL", "MXN", "KWD"] as const;
export type Currency = typeof CURRENCIES[number];
export const CYCLES = ["monthly", "quarterly", "yearly", "weekly"] as const;
export type Cycle = typeof CYCLES[number];
export const STATUSES = ["active", "trial", "cancelled"] as const;
export type Status = typeof STATUSES[number];
export type Subscription = {
  name: string; amount_minor: number; currency: Currency; cycle: Cycle;
  next_date: string; anchor_date: string; status: Status; category: string; url: string; note: string;
  created_at?: string; updated_at?: string; last_renewed_at?: string;
} & Record<string, unknown>;
export type Draft = { name: string; amount: string; currency: Currency; cycle: Cycle; next_date: string; status: Status; category: string; url: string; note: string };
export type FieldError = "name" | "amount" | "currency" | "cycle" | "date" | "status" | "url" | "note" | "category";
export const MAX_MINOR = 1_000_000_000_000;
const DAY = 86_400_000;
export const digits = (currency: Currency) => currency === "JPY" || currency === "KRW" ? 0 : currency === "KWD" ? 3 : 2;

export function minorAmount(text: string, currency: Currency): number | null {
  if (!(CURRENCIES as readonly string[]).includes(currency)) return null;
  const value = text.trim();
  if (value.length > 32 || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const places = digits(currency);
  if (fraction.length > places) return null;
  const n = BigInt(whole || "0") * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, "0") || "0");
  return n <= BigInt(MAX_MINOR) ? Number(n) : null;
}
export function amountText(minor: number, currency: Currency): string {
  const places = digits(currency), scale = 10 ** places;
  return places ? `${Math.floor(minor / scale)}.${String(minor % scale).padStart(places, "0")}` : String(minor);
}
export const today = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function validDate(text: unknown): text is string {
  if (typeof text !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
const serial = (date: string) => {
  if (!validDate(date)) throw Error("invalid_date");
  return Date.parse(date + "T00:00:00Z") / DAY;
};
export const daysBetween = (from: string, to: string) => serial(to) - serial(from);
export function safeWebsite(value: string): string | null {
  if (!value.trim()) return "";
  try {
    const url = new URL(value.trim());
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || value.length > 2048) return null;
    return url.href;
  } catch { return null; }
}
export function validateDraft(draft: Draft): FieldError | null {
  if (!draft.name.trim() || draft.name.length > 120) return "name";
  if (!(CURRENCIES as readonly string[]).includes(draft.currency)) return "currency";
  if (minorAmount(draft.amount, draft.currency) === null) return "amount";
  if (!(CYCLES as readonly string[]).includes(draft.cycle)) return "cycle";
  if (!validDate(draft.next_date)) return "date";
  if (!(STATUSES as readonly string[]).includes(draft.status)) return "status";
  if (safeWebsite(draft.url) === null) return "url";
  if (draft.note.length > 4000) return "note";
  if (draft.category.length > 60) return "category";
  return null;
}
/** Invalid agent/imported records remain editable, but never enter totals. */
export function readSubscription(data: Record<string, unknown>): Subscription | null {
  const currency = data.currency as Currency;
  if (!Number.isSafeInteger(data.amount_minor) || Number(data.amount_minor) < 0 || Number(data.amount_minor) > MAX_MINOR ||
    !(CURRENCIES as readonly string[]).includes(currency)) return null;
  const draft: Draft = {
    name: typeof data.name === "string" ? data.name : "", amount: amountText(Number(data.amount_minor), currency), currency,
    cycle: data.cycle as Cycle, next_date: String(data.next_date || ""), status: (data.status || "active") as Status,
    category: typeof data.category === "string" ? data.category : "", url: typeof data.url === "string" ? data.url : "", note: typeof data.note === "string" ? data.note : "",
  };
  if (validateDraft(draft)) return null;
  const { amount: _amount, ...fields } = draft;
  return { ...data, ...fields, amount_minor: Number(data.amount_minor), anchor_date: validDate(data.anchor_date) ? data.anchor_date : draft.next_date };
}
export function draftSubscription(draft: Draft, previous?: Subscription, instant = new Date().toISOString()): Subscription {
  const error = validateDraft(draft);
  if (error) throw Error(error);
  return {
    ...(previous || {}), name: draft.name.trim(), amount_minor: minorAmount(draft.amount, draft.currency)!, currency: draft.currency,
    cycle: draft.cycle, next_date: draft.next_date, status: draft.status, category: draft.category.trim(), url: safeWebsite(draft.url)!, note: draft.note.trim(),
    anchor_date: previous && previous.next_date === draft.next_date && previous.cycle === draft.cycle ? previous.anchor_date : draft.next_date,
    created_at: previous?.created_at || instant, updated_at: instant,
  };
}
const FACTOR: Record<Cycle, number> = { monthly: 12, quarterly: 4, yearly: 1, weekly: 52 };
export const annualMinor = (plan: Subscription) => plan.amount_minor * FACTOR[plan.cycle];
export function yearlyTotals(plans: Subscription[]): { currency: Currency; minor: number; count: number }[] {
  const totals = new Map<Currency, { currency: Currency; minor: number; count: number }>();
  for (const plan of plans) {
    if (plan.status !== "active") continue;
    const sum = totals.get(plan.currency) || { currency: plan.currency, minor: 0, count: 0 };
    sum.minor += annualMinor(plan); sum.count++;
    if (!Number.isSafeInteger(sum.minor)) throw Error("total_too_large");
    totals.set(plan.currency, sum);
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
export type Bucket = "overdue" | "week" | "month" | "later";
export function renewalBucket(plan: Subscription, date: string): Bucket | null {
  if (plan.status === "cancelled") return null;
  const days = daysBetween(date, plan.next_date);
  return days < 0 ? "overdue" : days <= 7 ? "week" : days <= 30 ? "month" : "later";
}
/** Only a person's explicit confirmation advances a date. End-of-month
 * anchors survive February, and overdue plans skip to the next future cycle. */
export function nextRenewal(plan: Subscription, date: string): string {
  serial(date); serial(plan.next_date);
  const threshold = date > plan.next_date ? date : plan.next_date;
  if (plan.cycle === "weekly") {
    const weeks = Math.floor(daysBetween(plan.next_date, threshold) / 7) + 1;
    const result = new Date((serial(plan.next_date) + weeks * 7) * DAY).toISOString().slice(0, 10);
    if (!validDate(result)) throw Error("invalid_date");
    return result;
  }
  const [y, m] = plan.next_date.split("-").map(Number);
  const [ty, tm] = threshold.split("-").map(Number);
  const step = plan.cycle === "yearly" ? 12 : plan.cycle === "quarterly" ? 3 : 1;
  const anchor = validDate(plan.anchor_date) ? Number(plan.anchor_date.slice(8)) : Number(plan.next_date.slice(8));
  const occurrence = (n: number) => {
    const first = new Date(Date.UTC(y, m - 1 + n * step, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(anchor, last));
    const result = first.toISOString().slice(0, 10);
    if (!validDate(result)) throw Error("invalid_date");
    return result;
  };
  let n = Math.max(1, Math.floor(((ty - y) * 12 + tm - m) / step));
  let result = occurrence(n);
  if (result <= threshold) result = occurrence(++n);
  return result;
}
