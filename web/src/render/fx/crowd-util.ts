// Steady pseudo-random values and thinning by distance for the crowds at a race or a rally.

/** A steady value in [0, 1) for (i, k). */
export function hash(i: number, k: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 17, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** 0–1, slowly up and down. */
export function wave(u: number): number {
  return 0.5 + 0.5 * Math.sin(u) * Math.cos(u * 0.37 + 1.3);
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** People are drawn this near the camera (m); all of them nearer than FULL_M, fewer and fewer beyond. */
export const PEOPLE_M = 340;
const FULL_M = 110;

/**
 * How much of person `r` (their steady value in [0, 1)) is drawn at `d` metres from the camera: each has a
 * distance of their own at which they dissolve, so nobody vanishes at a stroke and there is no edge.
 */
export function shownAt(d: number, r: number): number {
  if (d <= FULL_M) return 1;
  const dens = 1 - (d - FULL_M) / (PEOPLE_M - FULL_M);
  return clamp01((dens * dens * 1.12 - r) / 0.12);
}
