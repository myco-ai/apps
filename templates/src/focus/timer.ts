import { addDays, ymd } from "../_lib/dates";

const MINUTE = 60_000;
export const MAX_MINUTES = 180;
export const HISTORY_LIMIT = 250;

export type Active = {
  id: string;
  title: string;
  duration: number;
  startedAt: number;
  elapsed: number;
  resumedAt: number | null;
};

export type Session = {
  id: string;
  title: string;
  note: string;
  endedAt: number;
  elapsed: number;
  complete: boolean;
};

export type FocusState = { version: 1; active: Active | null; sessions: Session[] };

export function elapsedAt(active: Active, now: number) {
  const runningTime = active.resumedAt === null ? 0 : Math.max(0, now - active.resumedAt);
  return Math.min(active.duration, active.elapsed + runningTime);
}

export function startTimer(minutes: number, title: string, now: number): Active {
  return { id: `${now}-${Math.random().toString(36).slice(2, 9)}`, title: title.trim(), duration: minutes * MINUTE, startedAt: now, resumedAt: now, elapsed: 0 };
}

export function pauseTimer(active: Active, now: number): Active {
  return { ...active, elapsed: elapsedAt(active, now), resumedAt: null };
}

export function resumeTimer(active: Active, now: number): Active {
  return { ...active, resumedAt: now };
}

export function finishTimer(state: FocusState, now: number): FocusState {
  const active = state.active;
  if (!active) return state;
  const elapsed = elapsedAt(active, now);
  const complete = elapsed === active.duration;
  const endedAt = complete && active.resumedAt !== null
    ? active.resumedAt + active.duration - active.elapsed
    : Math.max(active.startedAt, now);
  if (!elapsed) return { ...state, active: null };
  const session = { id: active.id, title: active.title, note: "", endedAt, elapsed, complete };
  return { ...state, active: null, sessions: [session, ...state.sessions].slice(0, HISTORY_LIMIT) };
}

export function settleTimer(state: FocusState, now: number): FocusState {
  return state.active && elapsedAt(state.active, now) >= state.active.duration ? finishTimer(state, now) : state;
}

export function weekSummary(sessions: Session[], now: number) {
  const last = ymd(new Date(now));
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(last, i - 6), elapsed: 0, count: 0 }));
  const byDate = new Map(days.map((day) => [day.date, day]));
  for (const session of sessions) {
    const day = byDate.get(ymd(new Date(session.endedAt)));
    if (!day) continue;
    day.elapsed += session.elapsed;
    day.count++;
  }
  return {
    days,
    total: days.reduce((sum, day) => sum + day.elapsed, 0),
    count: days.reduce((sum, day) => sum + day.count, 0),
  };
}

const timestamp = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;
const bounded = (value: unknown, max: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const shortText = (value: unknown, limit: number): value is string => typeof value === "string" && value.length <= limit;

export function readState(value: unknown): FocusState {
  if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1) {
    return { version: 1, active: null, sessions: [] };
  }
  const { active, sessions } = value as FocusState;
  const validActive = active && shortText(active.id, 32) && shortText(active.title, 100) && timestamp(active.startedAt)
    && timestamp(active.duration) && active.duration <= MAX_MINUTES * MINUTE && bounded(active.elapsed, active.duration)
    && (active.resumedAt === null || timestamp(active.resumedAt));
  const validSessions = Array.isArray(sessions) ? sessions.slice(0, HISTORY_LIMIT).filter((item) => item
    && shortText(item.id, 32) && shortText(item.title, 100) && shortText(item.note, 280)
    && timestamp(item.endedAt) && timestamp(item.elapsed) && item.elapsed <= MAX_MINUTES * MINUTE
    && typeof item.complete === "boolean") : [];
  return { version: 1, active: validActive ? active : null, sessions: validSessions };
}
