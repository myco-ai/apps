export type Segment = { id: string; title: string; bpm: number; beats: number; unit: 4 | 8; bars: number; subdivision: 1 | 2 | 3 | 4; accents: number[] };
export type Preset = { title: string; note: string; segments: Segment[]; count_in: number };
export const MAX_SEGMENTS = 12;
const integer = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && Number(n) >= lo && Number(n) <= hi;
const keys = (object: object, allowed: string[]) => Object.keys(object).every(k => allowed.includes(k));
export function readPreset(value: unknown): Preset {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("invalid_preset");
  const p = value as Preset;
  if (!keys(p, ["title", "note", "segments", "count_in"]) || typeof p.title !== "string" || !p.title.trim() || p.title.length > 100 ||
    typeof p.note !== "string" || p.note.length > 2000 || !integer(p.count_in, 0, 4) || !Array.isArray(p.segments) || p.segments.length < 1 || p.segments.length > MAX_SEGMENTS) throw Error("invalid_preset");
  const ids = new Set<string>();
  for (const s of p.segments) {
    if (!s || !keys(s, ["id", "title", "bpm", "beats", "unit", "bars", "subdivision", "accents"]) ||
      typeof s.id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(s.id) || ids.has(s.id) ||
      typeof s.title !== "string" || !s.title.trim() || s.title.length > 80 || !integer(s.bpm, 30, 240) || !integer(s.beats, 1, 12) ||
      ![4, 8].includes(s.unit) || !integer(s.bars, 1, 128) || !integer(s.subdivision, 1, 4) ||
      !Array.isArray(s.accents) || s.accents.length !== s.beats || s.accents.some(a => !integer(a, 0, 2))) throw Error("invalid_segment");
    ids.add(s.id);
  }
  if (duration(p) > 3600) throw Error("duration_limit");
  return JSON.parse(JSON.stringify(p));
}
export const duration = (p: Preset) => p.segments.reduce((sum, s) => sum + 60 / s.bpm * s.beats * s.bars, 0) + p.count_in * p.segments[0].beats * 60 / p.segments[0].bpm;
export const segment = (id: string, title: string): Segment => ({ id, title, bpm: 80, beats: 4, unit: 4, bars: 8, subdivision: 1, accents: [2, 1, 1, 1] });
export const setBeats = (s: Segment, beats: number): Segment => ({ ...s, beats, accents: Array.from({ length: beats }, (_, i) => s.accents[i] ?? (i ? 1 : 2)) });
export type Tick = { at: number; segment: number; bar: number; beat: number; subdivision: number; accent: number; countIn: boolean; bpm: number };
/** A finite deterministic musical timeline, independent of JavaScript timers.
 * BPM is per written beat (the signature denominator), including 6/8. */
export class Timeline {
  private stage = 0; private bar = 0; private beat = 0; private sub = 0; private at = 0;
  private prep: number;
  readonly preset: Preset;
  constructor(preset: Preset) { this.preset = readPreset(preset); this.prep = preset.count_in; }
  next(): Tick | null {
    if (this.stage >= this.preset.segments.length) return null;
    const s = this.preset.segments[this.stage];
    const tick = { at: this.at, segment: this.stage, bar: this.bar, beat: this.beat, subdivision: this.sub, accent: s.accents[this.beat] === 0 ? 0 : this.sub ? 1 : s.accents[this.beat], countIn: this.prep > 0, bpm: s.bpm };
    this.at += 60 / s.bpm / s.subdivision;
    if (++this.sub === s.subdivision) {
      this.sub = 0;
      if (++this.beat === s.beats) {
        this.beat = 0;
        if (this.prep > 0) this.prep--;
        else if (++this.bar === s.bars) { this.bar = 0; this.stage++; }
      }
    }
    return tick;
  }
}
/** Last few deliberate taps, not the browser's repeat/key-repeat stream. */
export function tappedBPM(times: number[]): number | null {
  const t = times.slice(-6);
  if (t.length < 3) return null;
  const intervals = t.slice(1).map((at, i) => at - t[i]);
  if (intervals.some(ms => !Number.isFinite(ms) || ms < 250 || ms > 2000)) return null;
  return Math.max(30, Math.min(240, Math.round(60000 / (intervals.reduce((a, b) => a + b) / intervals.length))));
}
