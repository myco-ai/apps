import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: [new URL("./src/focus/timer.ts", import.meta.url).pathname],
  platform: "node", bundle: true, write: false, format: "esm",
});
const { elapsedAt, startTimer, pauseTimer, resumeTimer, finishTimer, settleTimer, weekSummary, readState, HISTORY_LIMIT } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);

const start = new Date(2026, 11, 12, 23, 50).getTime();
const min = 60_000;
const active = startTimer(25, "  Prepare slides  ", start);
assert.equal(active.title, "Prepare slides");
assert.equal(elapsedAt(active, start - min), 0, "wall clock moving backwards does not subtract time");
const paused = pauseTimer(active, start + 5 * min);
assert.equal(paused.elapsed, 5 * min);
assert.equal(elapsedAt(paused, start + 2 * 86400_000), 5 * min);
const resumedAt = start + 15 * min;
const resumed = resumeTimer(paused, resumedAt);
const state = { version: 1, sessions: [], active: resumed };
assert.equal(settleTimer(state, resumedAt + 20 * min - 1), state, "only a finished countdown is recorded");
const expired = settleTimer(state, resumedAt + 60 * min);
assert.equal(expired.active, null);
assert.deepEqual(expired.sessions.map(({ complete, elapsed, endedAt, note }) => ({ complete, elapsed, endedAt, note })),
  [{ complete: true, elapsed: 25 * min, endedAt: resumedAt + 20 * min, note: "" }]);
assert.equal(settleTimer(expired, start + 86400_000), expired, "restoring the finished snapshot cannot count twice");
const early = finishTimer(state, resumedAt + 8 * min);
assert.equal(early.sessions[0].elapsed, 13 * min);
assert.equal(early.sessions[0].complete, false);
assert.equal(finishTimer({ ...state, active }, start).sessions.length, 0, "zero elapsed time is not a session");

const summary = weekSummary(expired.sessions, resumedAt + 60 * min);
assert.equal(summary.days.length, 7);
assert.equal(summary.days[6].elapsed, 25 * min, "time is assigned to local day when the session ends");
assert.equal(summary.days[5].elapsed, 0);
assert.equal(summary.total, 25 * min);
assert.equal(summary.count, 1);

assert.equal(readState({ version: 1, active: { duration: Infinity }, sessions: [null, { endedAt: -1 }] }).active, null);
assert.deepEqual(readState(undefined), { version: 1, active: null, sessions: [] });
const many = Array.from({ length: HISTORY_LIMIT + 10 }, (_, i) => ({ ...expired.sessions[0], id: String(i) }));
assert.equal(readState({ ...expired, sessions: many }).sessions.length, HISTORY_LIMIT);

console.log("PASS focus timer deadline, pause/resume, restore, early finish, review window and storage validation");
