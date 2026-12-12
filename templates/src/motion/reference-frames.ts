const MAX_FRAMES = 20;

/** Where the shots change: the difference between each sample and the one
 *  `win` samples before (so a fade over half a second counts as much as a
 *  cut), its peaks above what is usual for this video, at least `gap`
 *  seconds apart. Returns the sample indexes where a new shot has begun. */
export function cutsOf(sigs: Float32Array[], times: number[], win = 1, gap = 0.8, max = 20): { cuts: number[]; diffs: number[] } {
  const n = sigs.length;
  if (n < 3) return { cuts: [0], diffs: sigs.map(() => 0) };
  const dist = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
  const diffs = sigs.map((s, i) => (i >= win ? dist(s, sigs[i - win]) : i > 0 ? dist(s, sigs[0]) : 0));
  const sorted = [...diffs].sort((a, b) => a - b);
  const med = sorted[Math.floor(n / 2)];
  const mad = sorted.map((d) => Math.abs(d - med)).sort((a, b) => a - b)[Math.floor(n / 2)];
  const limit = Math.max(0.03, med + 5 * mad);
  // the peaks, strongest first, each keeping others `gap` away
  const peaks = diffs.map((d, i) => ({ d, i })).filter((p) => p.d > limit && (p.i === 0 || p.d >= diffs[p.i - 1]) && (p.i === n - 1 || p.d >= diffs[p.i + 1]))
    .sort((a, b) => b.d - a.d);
  const out = [0];
  for (const p of peaks) {
    // A hard cut stays high for `win` samples. Locate the actual change
    // inside that window rather than shifting its first peak backwards.
    let at = Math.max(1, p.i - win + 1), strongest = -1;
    for (let i = at; i <= p.i; i++) {
      const change = dist(sigs[i], sigs[i - 1]);
      if (change > strongest) { strongest = change; at = i; }
    }
    if (out.length < max && out.every((j) => Math.abs(times[j] - times[at]) >= gap)) out.push(at);
  }
  return { cuts: out.sort((a, b) => a - b), diffs };
}

/** Keep shot starts first; extra frames reveal pacing within long shots. */
export function referenceTimes(sigs: Float32Array[], times: number[], duration: number): number[] {
  if (!times.length) return [];
  const step = Math.max(0.2, duration / 480);
  const { cuts, diffs } = cutsOf(sigs, times, Math.max(1, Math.round(0.6 / step)), 0.8, MAX_FRAMES);
  const picks = cuts.map((i) => times[i]);
  // Keep settled views too: the beginning of an animated scene can be
  // blank. Boundaries take priority when the 20-frame budget is full.
  for (let k = 0; k < cuts.length && picks.length < MAX_FRAMES; k++) {
    const start = cuts[k], end = cuts[k + 1] ?? times.length;
    let best = start, bestScore = Infinity;
    for (let i = start; i < end; i++) {
      if (times[i] < times[start] + 0.3 && end - start > 3) continue;
      const score = (diffs[i] + (diffs[i + 1] ?? diffs[i])) / 2 - (i - start) * 1e-4;
      if (score <= bestScore) { bestScore = score; best = i; }
    }
    if (!picks.includes(times[best])) picks.push(times[best]);
  }
  // Boundary and settled pairs can already exceed the old target count
  // while leaving a long unsampled gap. Fill by time coverage, up to the cap.
  while (picks.length < MAX_FRAMES) {
    const all = [0, ...picks, duration].sort((a, b) => a - b);
    let gap = 0, at = 0;
    for (let i = 1; i < all.length; i++) if (all[i] - all[i - 1] > gap) {
      gap = all[i] - all[i - 1]; at = (all[i] + all[i - 1]) / 2;
    }
    if (gap < 2) break;
    picks.push(at);
  }
  return picks.sort((a, b) => a - b);
}
