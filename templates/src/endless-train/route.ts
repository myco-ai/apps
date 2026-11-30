export const CHUNK = 128;
export const BEHIND = 2;
export const AHEAD = 6;
export const DEFAULT_SPEED = 72;
export const MAX_SPEED = 144;

export type View = "exterior" | "window" | "front";
export type Light = "day" | "night";
export type Region = "ridge" | "forest" | "inlet";

export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let bits = Math.imul(seed ^ (seed >>> 15), seed | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

export function routeX(distance: number) {
  return 26 * Math.sin(distance / 210) + 13 * Math.sin(distance / 83);
}

export function routeY(distance: number) {
  return 0.6 + 0.65 * Math.sin(distance / 112) + 0.35 * Math.sin(distance / 39);
}

export function regionAt(distance: number): Region {
  const regions: Region[] = ["inlet", "ridge", "forest"];
  const index = Math.floor((distance + 144) / 360);
  const cycle = Math.floor(index / regions.length);
  const shift = cycle === 0 ? 0 : Math.floor(seeded(cycle)() * regions.length);
  return regions[((index + shift) % regions.length + regions.length) % regions.length];
}

function blend(a: number, b: number, t: number) {
  return a + (b - a) * t * t * (3 - 2 * t);
}

export function terrainY(offset: number, distance: number) {
  const width = Math.abs(offset);
  const shoulder = Math.min(1, Math.max(0, (width - 3) / 38));
  const undulation = Math.sin(distance / 31 + offset / 15) * 1.8 + Math.sin(distance / 11 - offset / 22) * 0.8;
  const ridge = 16 + 15 * Math.sin(distance / 112 + 0.6) ** 2;
  const cliff = (offset < 0 ? 2.2 : 0.9) * Math.max(0, Math.sin(width / 49) + 0.3) * ridge;
  const cell = Math.floor((distance + 144) / 360) * 360 - 144;
  const local = (distance - cell) / 360;
  const strength = (at: number) => regionAt(at) === "inlet" ? 0.94 : 0.16;
  const inlet = local < 0.5
    ? blend(strength(cell - 1), strength(cell + 1), local + 0.5)
    : blend(strength(cell + 1), strength(cell + 361), local - 0.5);
  const land = offset > 0 ? cliff * (1 - inlet) - 8 * inlet : cliff;
  return routeY(distance) - 0.2 + shoulder * (land + undulation);
}

export function approachSpeed(speed: number, target: number, seconds: number) {
  const change = (target > speed ? 18 : 28) * seconds;
  return speed + Math.max(-change, Math.min(change, target - speed));
}
