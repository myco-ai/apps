import { duration, readPreset, Timeline, type Preset, type Tick } from "./domain";
export type StopReason = "stopped" | "finished" | "background" | "late" | "audio_unavailable" | "interrupted";
type Callbacks = { tick: (tick: Tick) => void; stopped: (reason: StopReason) => void; running: () => void };
/** AudioContext time is the only beat clock. A short JS timer just fills a
 * bounded scheduling window; late work stops rather than firing a catch-up burst. */
export class AudioRunner {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private voices = new Map<OscillatorNode, GainNode>();
  private generation = 0;
  private timer = 0; private frame = 0;
  private base = 0; private end = 0;
  private timeline: Timeline | null = null;
  private next: Tick | null = null;
  private visible: Tick[] = [];
  private lastPulse = 0;
  private active = false;
  private volume = .2;
  constructor(private callbacks: Callbacks, private factory: () => AudioContext = () => new AudioContext()) {}
  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(.5, value));
    if (this.gain && this.context) this.gain.gain.setValueAtTime(this.volume, this.context.currentTime);
  }
  async start(preset: Preset) {
    const clean = readPreset(preset); this.stop();
    const generation = ++this.generation; this.active = true;
    try {
      if (!this.context || this.context.state === "closed") {
        this.context = this.factory(); this.gain = this.context.createGain(); this.gain.connect(this.context.destination);
        this.context.onstatechange = () => { if (this.active && this.context?.state !== "running") this.stop("interrupted"); };
      }
      await this.context.resume();
      if (generation !== this.generation || !this.active) return;
      if (document.visibilityState === "hidden" || !document.hasFocus()) { this.stop("background"); return; }
      if (this.context.state !== "running") throw Error("audio_unavailable");
      this.gain!.gain.setValueAtTime(this.volume, this.context.currentTime);
      this.timeline = new Timeline(clean); this.next = this.timeline.next();
      this.base = this.context.currentTime + .06; this.end = this.base + duration(clean); this.lastPulse = this.context.currentTime;
      document.addEventListener("visibilitychange", this.visibility); window.addEventListener("blur", this.background); window.addEventListener("pagehide", this.background);
      this.callbacks.running(); this.pulse();
      if (!this.active || generation !== this.generation) return;
      this.timer = window.setInterval(this.pulse, 20);
      this.frame = requestAnimationFrame(this.paint);
    } catch { if (generation === this.generation) this.stop("audio_unavailable"); }
  }
  private tone(tick: Tick, when: number) {
    if (!tick.accent || !this.context || !this.gain) return;
    const context = this.context, tone = context.createOscillator(), envelope = context.createGain();
    tone.type = "sine"; tone.frequency.setValueAtTime(tick.subdivision ? 550 : tick.accent === 2 ? 1350 : 850, when);
    envelope.gain.setValueAtTime(.001, when); envelope.gain.exponentialRampToValueAtTime(tick.subdivision ? .35 : .8, when + .002); envelope.gain.exponentialRampToValueAtTime(.001, when + .035);
    tone.connect(envelope); envelope.connect(this.gain); this.voices.set(tone, envelope);
    tone.onended = () => { this.voices.delete(tone); tone.disconnect(); envelope.disconnect(); };
    tone.start(when); tone.stop(when + .04);
  }
  private pulse = () => {
    if (!this.active || !this.context || !this.timeline) return;
    const now = this.context.currentTime;
    if (now - this.lastPulse > .2 || this.next && this.base + this.next.at < now - .025) { this.stop("late"); return; }
    this.lastPulse = now;
    while (this.next && this.base + this.next.at <= now + .08) {
      const tick = this.next; this.tone(tick, this.base + tick.at); this.visible.push(tick); this.next = this.timeline.next();
    }
    if (!this.next && now >= this.end) this.stop("finished");
  };
  private paint = () => {
    if (!this.active || !this.context) return;
    const elapsed = this.context.currentTime - this.base;
    let current: Tick | undefined;
    while (this.visible[0]?.at <= elapsed) current = this.visible.shift();
    if (current) this.callbacks.tick(current);
    if (this.active) this.frame = requestAnimationFrame(this.paint);
  };
  private visibility = () => { if (document.visibilityState === "hidden") this.stop("background"); };
  private background = () => this.stop("background");
  stop(reason: StopReason = "stopped") {
    const wasActive = this.active;
    this.active = false; this.generation++; window.clearInterval(this.timer); cancelAnimationFrame(this.frame);
    this.timer = 0; this.frame = 0; this.visible = []; this.next = null; this.timeline = null;
    document.removeEventListener("visibilitychange", this.visibility); window.removeEventListener("blur", this.background); window.removeEventListener("pagehide", this.background);
    for (const [voice, envelope] of this.voices) { voice.onended = null; try { voice.stop(); } catch { /* already ended */ } voice.disconnect(); envelope.disconnect(); }
    this.voices.clear();
    if (wasActive) this.callbacks.stopped(reason);
  }
  dispose() { this.stop(); if (this.context) { this.context.onstatechange = null; void this.context.close().catch(() => {}); } this.context = null; this.gain = null; }
}
