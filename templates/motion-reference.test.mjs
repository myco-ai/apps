import assert from "node:assert/strict";
import { build } from "esbuild";

const bundled = await build({
  stdin: { contents: 'export { cutsOf, referenceTimes } from "./src/motion/reference-frames";', resolveDir: new URL(".", import.meta.url).pathname },
  bundle: true, write: false, format: "esm", platform: "node",
});
const { cutsOf, referenceTimes } = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));
const times = Array.from({ length: 30 }, (_, i) => i * 0.2);
const signatures = times.map((_, i) => new Float32Array(i < 10 ? [1, 0, 0] : i < 20 ? [0, 0.5, 0] : [0, 0, 1]));
// A windowed hard cut makes a three-sample plateau. Its first sample is
// already in the new shot; subtracting half the window moves it backwards.
assert.deepEqual(cutsOf(signatures, times, 3).cuts, [0, 10, 20]);
const picks = referenceTimes(signatures, times, 6);
for (const boundary of [0, 2, 4]) assert.ok(picks.includes(boundary), `keep shot start ${boundary}: ${picks}`);
assert.ok(picks.every((t, i) => t >= 0 && t < 6 && (!i || t > picks[i - 1])));
assert.ok(picks.length <= 20);
for (const start of [0, 2, 4]) assert.ok(picks.some((t) => t >= start + 0.6 && t < start + 2), `keep settled view of shot ${start}: ${picks}`);
assert.deepEqual(cutsOf(times.map(() => new Float32Array([0.5])), times, 3).cuts, [0]);
assert.deepEqual(referenceTimes([], [], 6), []);
const longTimes = Array.from({ length: 60 }, (_, i) => i * 0.2);
const longSignatures = longTimes.map((_, i) => new Float32Array([Math.floor(i / 20) % 2]));
const longPicks = referenceTimes(longSignatures, longTimes, 12);
assert.ok(longPicks.length < 20, "fixture exercises gap filling below the cap");
const coverage = [0, ...longPicks, 12];
assert.ok(coverage.every((t, i) => !i || t - coverage[i - 1] < 2), `long gaps filled despite boundary/settled pairs: ${longPicks}`);
const rapidTimes = Array.from({ length: 480 }, (_, i) => i * 0.2);
const rapid = rapidTimes.map((_, i) => new Float32Array([Math.floor(i / 5) % 2]));
const limited = referenceTimes(rapid, rapidTimes, 96);
assert.ok(limited.length <= 20);
assert.equal(limited[0], 0);
assert.ok(limited.every((t, i) => t < 96 && (!i || t > limited[i - 1])));
console.log("PASS reference hard-cut boundaries, static video, pacing samples, sorted unique times and 20-frame limit");
