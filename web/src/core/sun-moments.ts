// Moments of a day by where the sun stands, found from its real position in Prague (never fixed hours):
// used by the light presets of the debug panel and the comparison pictures.
import { pragueParts } from './clock';
import { sunAt } from './sun';

export const MOMENTS = ['morning', 'noon', 'golden', 'dusk'] as const;
export type Moment = (typeof MOMENTS)[number];

/** The sun's upper edge meets the horizon at this elevation of its centre (suncalc's elevation is as seen:
 * it has the refraction of the air in it already). */
export const HORIZON_DEG = -0.349;
const MIN = 60_000;

/** Solar noon of a UTC calendar day (epoch ms): the highest sun. */
export function solarNoon(year: number, month: number, day: number): number {
  let t = Date.UTC(year, month - 1, day, 11, 0);
  for (let step = 32 * MIN; step >= 1000; step /= 2) {
    const h = (x: number) => sunAt(new Date(x)).altitudeDeg;
    while (h(t + step) > h(t)) t += step;
    while (h(t - step) > h(t)) t -= step;
  }
  return t;
}

/** When the sun passes `el` degrees, before (`side` −1) or after (+1) solar noon. */
export function crossing(noon: number, el: number, side: -1 | 1): number {
  let a = noon;
  let b = noon + side * 12 * 60 * MIN;
  for (let i = 0; i < 32; i++) {
    const m = (a + b) / 2;
    if (sunAt(new Date(m)).altitudeDeg > el) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/** One hour after sunrise, solar noon, the sun at 5° before sunset, 20 minutes after sunset. */
export function momentTime(year: number, month: number, day: number, m: Moment): number {
  const noon = solarNoon(year, month, day);
  if (m === 'noon') return noon;
  if (m === 'morning') return crossing(noon, HORIZON_DEG, -1) + 60 * MIN;
  if (m === 'golden') return crossing(noon, 5, 1);
  return crossing(noon, HORIZON_DEG, 1) + 20 * MIN;
}

/** Epoch time of a Prague wall-clock moment "YYYY-MM-DD", keeping `hours`; null if malformed. */
export function pragueDate(iso: string, hours: number): number | null {
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!p) return null;
  const [y, m, d] = [Number(p[1]), Number(p[2]), Number(p[3])];
  const noon = Date.UTC(y, m - 1, d, 11);
  const back = new Date(noon);
  if (back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return noon + (hours - pragueParts(noon).hours) * 3_600_000;
}
