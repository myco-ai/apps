import assert from "node:assert/strict";
import { build } from "esbuild";
const timers = new Map(), frames = new Map(); let nextID = 0, focus = true;
const events = new EventTarget(), winEvents = new EventTarget();
globalThis.document = Object.assign(events, { visibilityState: "visible", hasFocus: () => focus });
globalThis.window = { setInterval: fn => { timers.set(++nextID, fn); return nextID; }, clearInterval: id => timers.delete(id), addEventListener: (...a) => winEvents.addEventListener(...a), removeEventListener: (...a) => winEvents.removeEventListener(...a) };
globalThis.requestAnimationFrame = fn => { frames.set(++nextID, fn); return nextID; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
class Node {
  connected = false;
  connect() { this.connected = true; } disconnect() { this.connected = false; }
}
class Context {
  currentTime = 0; state = "suspended"; destination = {}; onstatechange = null; tones = []; gains = [];
  async resume() { this.state = "running"; this.onstatechange?.(); }
  async close() { this.state = "closed"; }
  createGain() { const n = new Node(); n.values = []; n.gain = { setValueAtTime: (...a) => n.values.push(a), exponentialRampToValueAtTime: (...a) => n.values.push(a) }; this.gains.push(n); return n; }
  createOscillator() {
    const n = new Node(); n.frequency = { setValueAtTime: (value, at) => { n.hz = value; n.frequencyAt = at; } };
    n.start = at => { n.startAt = at; }; n.stop = at => { n.endAt = at ?? this.currentTime; };
    this.tones.push(n); return n;
  }
  advance(at) {
    this.currentTime = at;
    for (const t of this.tones) if (t.onended && t.endAt <= at) { const f = t.onended; t.onended = null; f(); }
    for (const callback of [...timers.values()]) callback();
    const painting = [...frames.values()]; frames.clear(); for (const callback of painting) callback();
  }
}
const result = await build({ entryPoints: [new URL("./src/metronome/audio.ts", import.meta.url).pathname], bundle: true, write: false, format: "esm", platform: "node" });
const { AudioRunner } = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
const preset = { title: "Demo", note: "", count_in: 0, segments: [{ id: "a", title: "Stage", bpm: 120, beats: 4, unit: 4, bars: 1, subdivision: 2, accents: [2, 1, 0, 1] }] };
const ctx = new Context(), stopped = [], seen = [];
let started = 0;
const runner = new AudioRunner({ running: () => started++, tick: tick => seen.push(tick), stopped: reason => stopped.push(reason) }, () => ctx);
await runner.start(preset);
assert.equal(started, 1); assert.equal(ctx.tones.length, 1);
assert(Math.abs(ctx.tones[0].startAt - .06) < 1e-10, "first sound is scheduled on the audio timeline, not triggered by a JS timer");
assert.equal(ctx.tones[0].hz, 1350);
ctx.advance(.06); assert.equal(seen[0].beat, 0);
ctx.advance(.18); ctx.advance(.24);
assert.equal(ctx.tones.length, 2); assert.equal(ctx.tones[1].hz, 550);
assert(Math.abs(ctx.tones[1].startAt - .31) < 1e-10, "subdivision timing survives irregular timer callbacks");
runner.setVolume(1); assert.equal(ctx.gains[0].values.at(-1)[0], .5, "volume has a hard ceiling");
ctx.advance(.7);
assert.equal(stopped.at(-1), "late"); assert.equal(ctx.tones.length, 2, "a late callback cannot produce a catch-up burst");
assert.equal(timers.size, 0); assert.equal(frames.size, 0);
assert(ctx.tones.every(t => !t.connected)); assert(ctx.gains.slice(1).every(g => !g.connected));

await runner.start(preset); document.visibilityState = "hidden"; events.dispatchEvent(new Event("visibilitychange"));
assert.equal(stopped.at(-1), "background"); assert.equal(timers.size, 0);
document.visibilityState = "visible";
await runner.start(preset); winEvents.dispatchEvent(new Event("blur"));
assert.equal(stopped.at(-1), "background"); assert.equal(frames.size, 0);
await runner.start(preset); ctx.state = "suspended"; ctx.onstatechange();
assert.equal(stopped.at(-1), "interrupted");

let resume;
const waiting = new Context(); waiting.resume = () => new Promise(resolve => { resume = () => { waiting.state = "running"; resolve(); }; });
const cancelled = new AudioRunner({ running: () => assert.fail("cancelled resume cannot start"), tick: () => {}, stopped: () => {} }, () => waiting);
const start = cancelled.start(preset); cancelled.stop(); resume(); await start;
assert.equal(waiting.tones.length, 0); assert.equal(timers.size, 0); assert.equal(frames.size, 0);
cancelled.dispose();

const next = new Context(); const ended = [], ticks = [];
const complete = new AudioRunner({ running: () => {}, tick: tick => ticks.push(tick), stopped: reason => ended.push(reason) }, () => next);
await complete.start(preset);
for (let at = .02; at <= 2.1; at += .02) next.advance(at);
assert.equal(ended.at(-1), "finished"); assert.equal(timers.size, 0); assert.equal(frames.size, 0);
assert.equal(next.tones.length, 6, "rest and its subdivision are silent");
assert.equal(ticks.at(-1).beat, 3);
complete.dispose(); runner.dispose();
assert.equal(ctx.state, "closed"); assert.equal(next.state, "closed");

focus = false; const hidden = new Context(), hiddenReasons = [];
const blocked = new AudioRunner({ running: () => assert.fail("unfocused start"), tick: () => {}, stopped: reason => hiddenReasons.push(reason) }, () => hidden);
await blocked.start(preset); assert.equal(hiddenReasons.at(-1), "background"); assert.equal(hidden.tones.length, 0); blocked.dispose();
console.log("PASS audio-clock scheduling, lookahead, subdivision/rests, volume, late-stop, visibility/focus loss, interrupted/cancelled resume and resource cleanup");
