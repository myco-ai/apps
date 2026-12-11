/** Shared card content. Personal schedules are deliberately not page records. */
export type Deck = { title: string; description?: string; archived?: boolean; created?: string; by?: string };
export type Card = {
  deck: string; kind: "question" | "word"; front: string; back: string;
  phonetic?: string; example?: string; source?: string; tags?: string[];
  language?: string; suspended?: boolean; created?: string; by?: string;
};
export type CardRow = { id: string; data: Card; version?: number };
export type DeckRow = { id: string; data: Deck; version?: number };
export type Grade = "again" | "hard" | "good" | "easy";
export type Review = {
  fingerprint: string; repetitions: number; interval: number; ease: number;
  due: number; reviewed: number; introduced: number; count: number; lapses: number;
};
export type DayLog = { introduced: string[]; reviewed: string[] };
export type Personal = {
  version: 1; reviews: Record<string, Review>; days: Record<string, DayLog>;
  goals: { new: number; review: number }; autoSpeak: boolean;
};
export const DAY = 86400000;
export const LIMITS = { cards: 1000, bytes: 2 * 1024 * 1024, front: 2000, back: 12000, example: 4000, source: 2000 };
export const freshPersonal = (): Personal => ({ version: 1, reviews: Object.create(null), days: Object.create(null), goals: { new: 20, review: 50 }, autoSpeak: false });
/** Small content-change key, not a security digest. Do not copy answer text
 * into every personal schedule or reset learning when only tags change. */
export const fingerprint = (c: Card) => {
  const text = JSON.stringify([c.kind, c.front, c.back, c.phonetic || "", c.example || ""]);
  let a = 2166136261, b = 5381;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ text.charCodeAt(i); }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
};
export const localDay = (at: number) => {
  const d = new Date(at);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};
export const currentReview = (row: CardRow, state: Personal) => {
  const r = state.reviews[row.id];
  return r?.fingerprint === fingerprint(row.data) ? r : undefined;
};
export const isStudyCard = (row: CardRow) => typeof row.data.front === "string" && !!row.data.front.trim() && typeof row.data.back === "string" && !!row.data.back.trim() && ["word", "question"].includes(row.data.kind);

/** SM-2's day intervals and ease update, with a ten-minute relearning step
 * for a failed recall. This is not FSRS or an Anki scheduling clone.
 * https://super-memory.org/english/ol/sm2.htm */
export function schedule(card: Card, before: Review | undefined, grade: Grade, now: number): Review {
  if (!Number.isFinite(now) || now < 0 || !["again", "hard", "good", "easy"].includes(grade)) throw Error("Invalid review");
  const q = { again: 2, hard: 3, good: 4, easy: 5 }[grade];
  const old = before?.fingerprint === fingerprint(card) ? before : undefined;
  const ease = old?.ease ?? 2.5;
  const repetitions = q < 3 ? 0 : (old?.repetitions || 0) + 1;
  const interval = Math.min(36500, q < 3 || repetitions === 1 ? 1 : repetitions === 2 ? 6 : Math.ceil((old?.interval || 1) * ease));
  return {
    fingerprint: fingerprint(card), repetitions, interval,
    ease: Math.min(100, Math.max(1.3, Math.round((ease + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)) * 100) / 100)),
    due: now + (q < 3 ? 10 * 60000 : interval * DAY), reviewed: now,
    introduced: old?.introduced ?? now, count: (old?.count || 0) + 1, lapses: (old?.lapses || 0) + (q < 3 ? 1 : 0),
  };
}

export function applyReview(state: Personal, row: CardRow, grade: Grade, now: number): Personal {
  const old = currentReview(row, state);
  const review = schedule(row.data, old, grade, now);
  const key = localDay(now), day = state.days[key] || { introduced: [], reviewed: [] };
  const introduced = new Set(day.introduced), reviewed = new Set(day.reviewed);
  if (!old || localDay(old.introduced) === key) introduced.add(row.id);
  else reviewed.add(row.id);
  const days = Object.fromEntries(Object.entries(state.days).filter(([date]) => date >= localDay(now - 14 * DAY)));
  days[key] = { introduced: [...introduced], reviewed: [...reviewed] };
  return { ...state, reviews: { ...state.reviews, [row.id]: review }, days };
}

export function queue(rows: CardRow[], state: Personal, now: number, beyondGoals = false): CardRow[] {
  rows = rows.filter(isStudyCard);
  const day = state.days[localDay(now)] || { introduced: [], reviewed: [] };
  const due = rows.filter(r => !r.data.suspended && currentReview(r, state) && currentReview(r, state)!.due <= now)
    .sort((a, b) => currentReview(a, state)!.due - currentReview(b, state)!.due || a.id.localeCompare(b.id));
  const added = rows.filter(r => !r.data.suspended && !currentReview(r, state));
  const reviewLimit = beyondGoals ? rows.length : Math.max(0, state.goals.review - day.reviewed.length);
  const newLimit = beyondGoals ? rows.length : Math.max(0, state.goals.new - day.introduced.length);
  // Relearning an item introduced today does not consume a second new-word slot.
  const learning = due.filter(r => localDay(currentReview(r, state)!.introduced) === localDay(now));
  const existing = due.filter(r => localDay(currentReview(r, state)!.introduced) !== localDay(now));
  return [...learning, ...existing.slice(0, reviewLimit), ...added.slice(0, newLimit)].slice(0, 100);
}

/** Reject malformed backups rather than treating invalid schedules as learned. */
export function cleanPersonal(value: unknown): Personal {
  const out = freshPersonal();
  if (!value || typeof value !== "object") return out;
  const p = value as Partial<Personal>;
  if (p.version !== 1) throw Error("Unsupported progress version");
  for (const [id, r] of Object.entries(p.reviews || {})) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !r || typeof r.fingerprint !== "string" || r.fingerprint.length > 24000) continue;
    if (![r.repetitions, r.interval, r.ease, r.due, r.reviewed, r.introduced, r.count, r.lapses].every(n => typeof n === "number" && Number.isFinite(n) && n >= 0)) continue;
    if (r.ease < 1.3 || r.ease > 100 || ![r.repetitions, r.interval, r.count, r.lapses].every(Number.isInteger) || r.interval < 1 || r.interval > 36500 || r.count < 1 || r.repetitions > r.count || r.lapses > r.count || r.due > 8640000000000000 || r.introduced > r.reviewed || r.reviewed > r.due) continue;
    out.reviews[id] = { fingerprint: r.fingerprint, repetitions: r.repetitions, interval: r.interval, ease: r.ease, due: r.due, reviewed: r.reviewed, introduced: r.introduced, count: r.count, lapses: r.lapses };
  }
  for (const [key, day] of Object.entries(p.days || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !day || !Array.isArray(day.introduced) || !Array.isArray(day.reviewed)) continue;
    out.days[key] = { introduced: [...new Set(day.introduced.filter(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id)))], reviewed: [...new Set(day.reviewed.filter(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id)))] };
  }
  if (Number.isInteger(p.goals?.new) && p.goals!.new >= 0 && p.goals!.new <= 200) out.goals.new = p.goals!.new;
  if (Number.isInteger(p.goals?.review) && p.goals!.review >= 0 && p.goals!.review <= 1000) out.goals.review = p.goals!.review;
  out.autoSpeak = p.autoSpeak === true;
  return out;
}
