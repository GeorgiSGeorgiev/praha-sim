// A flood's course over time (M6b Part 5): the discharge at Chuchle as a function of the hours since
// the warning, in the shape of June 2013: about two days' rise, a day at the peak, three days' fall
// (game estimates; the peaks are the published ones, data/curated/flood.yaml). Pure functions.

/** The Vltava on an ordinary day (m³/s): the mean flow at Chuchle, about 150. */
export const BASE_Q = 150;
/** Hours: warning before the water rises, the rise, the peak, the fall, and the clearing up after it. */
export const WARN_H = 12;
export const RISE_H = 48;
export const PEAK_H = 24;
export const FALL_H = 72;
export const AFTER_H = 24;
export const COURSE_H = WARN_H + RISE_H + PEAK_H + FALL_H + AFTER_H;

export const PHASE = { none: 0, warning: 1, rising: 2, peak: 3, falling: 4, after: 5 } as const;

/** Discharge `h` hours after the warning, for a flood of `peak` m³/s. */
export function courseQ(peak: number, h: number): number {
  const over = peak - BASE_Q;
  const r = h - WARN_H;
  if (r <= 0) return BASE_Q;
  if (r < RISE_H) return BASE_Q + over * (0.5 - 0.5 * Math.cos((Math.PI * r) / RISE_H));
  if (r < RISE_H + PEAK_H) return peak;
  const f = (r - RISE_H - PEAK_H) / FALL_H;
  if (f >= 1) return BASE_Q;
  // the fall: fast at first, then a long tail
  return BASE_Q + over * (1 - f) ** 2;
}

export function phaseAt(h: number): number {
  if (h < WARN_H) return PHASE.warning;
  if (h < WARN_H + RISE_H) return PHASE.rising;
  if (h < WARN_H + RISE_H + PEAK_H) return PHASE.peak;
  if (h < WARN_H + RISE_H + PEAK_H + FALL_H) return PHASE.falling;
  return PHASE.after;
}
