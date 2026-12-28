// When the markets and festivals are there (fairs.json, laid out by pipeline pack/fairs.py from
// data/curated/seasonal.*.yaml): the days of the year they stand and the hours they are open. Shared by the
// drawing, the simulation and the panels; no three.js, no DOM.
import { pragueParts } from './clock';

export type FairKind =
  'xmas' | 'easter' | 'market' | 'beer' | 'wine' | 'food' | 'garden' | 'circus' | 'carp' | 'party';

/** Schedule of a fair or of the street lights; days of the year as "MM-DD". */
export interface Schedule {
  from?: string;
  to?: string;
  /** First and last day, counted from Easter Sunday. */
  easter?: [number, number];
  /** On the `days` of the week nearest this date. */
  near?: string;
  /** Days of the week, 1 Monday … 7 Sunday (all when missing). */
  days?: number[];
  /** Opening hours; past 24: into the next morning. */
  hours: [number, number];
  /** Other hours on some days. */
  special?: Record<string, [number, number]>;
  /** Rarer ones on the same ground (settle): on their days this one does not come. */
  over?: readonly Schedule[];
}

export interface Fair extends Schedule {
  id: string;
  kind: FairKind;
  name: { cs: string; en: string };
  x: number;
  z: number;
  /** People there at its busiest (curated, mostly an estimate). */
  crowd: number;
  /** Share of the people there who do not live in the city (curated, an estimate). */
  visitors?: number;
  /** x, z, the way it faces (radians), per stall and per table. */
  stalls?: number[];
  tables?: number[];
  /** x, z, height (m). */
  tree?: [number, number, number];
  stage?: [number, number, number][];
  tops?: [number, number, number][];
  /** The ground one can walk on there, packed (render/fairs/walk-grid.ts). */
  walk?: number[];
  /** Grapes are picked in the vineyard beside it from … to (h; render/fairs/harvest.ts). */
  harvest?: [number, number];
  /** Places people stand at a party (x, z). */
  stand?: number[];
}

export interface Garlands extends Schedule {
  colours: string[];
  /** From wall to wall: x0, z0, x1, z1, height over the street, form (0 bulbs, 1 canopy, 2 motif), colour. */
  rows: number[][];
  /** Street trees wound with lights: x, z, height, colour. */
  trees: number[][];
}

export interface FairsFile {
  version: 1;
  fairs: Fair[];
  garlands: Garlands | null;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Easter Sunday of a year as days since 1970 (Gregorian computus). */
export function easterDay(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Math.floor(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1) / DAY_MS);
}

const dayOf = (year: number, md: string): number =>
  Math.floor(Date.UTC(year, Number(md.slice(0, 2)) - 1, Number(md.slice(3))) / DAY_MS);

/** 1 Monday … 7 Sunday of a day since 1970 (a Thursday). */
export const weekday = (day: number): number => ((day + 3) % 7) + 1;

/** Shorter ones are not shown while the days rush by. */
const FAST_DAYS = 6;

/** First to last day of its season. */
function spanDays(s: Schedule, year: number): number {
  if (s.easter) return s.easter[1] - s.easter[0] + 1;
  if (s.near) return 1;
  if (!s.from || !s.to) return 366;
  const n = dayOf(year, s.to) - dayOf(year, s.from) + 1;
  return n > 0 ? n : n + 365;
}

/**
 * Whether the fair is held on `day` (days since 1970) of `year`. `fast`: a day goes by in about a second (the flight
 * through the year): what comes on some days of the week stands through its season, what is there for a few days does
 * not come at all, or the stalls would blink.
 */
export function heldOn(s: Schedule, year: number, day: number, fast = false): boolean {
  if (fast && spanDays(s, year) < FAST_DAYS) return false;
  if (s.over) for (const o of s.over) if (heldOn(o, year, day, fast)) return false;
  if (!fast && s.days && !s.days.includes(weekday(day))) return false;
  if (s.easter) {
    const e = easterDay(year);
    return day >= e + s.easter[0] && day <= e + s.easter[1];
  }
  if (s.near) return Math.abs(day - dayOf(year, s.near)) <= 3;
  if (!s.from || !s.to) return true;
  const a = dayOf(year, s.from);
  const b = dayOf(year, s.to);
  return a <= b ? day >= a && day <= b : day >= a || day <= b;
}

/** Days of a common year on which it is held. */
function daysHeld(s: Schedule): number {
  const first = Math.floor(Date.UTC(2027, 0, 1) / DAY_MS);
  let n = 0;
  for (let d = 0; d < 365; d++) if (heldOn(s, 2027, first + d)) n++;
  return n;
}

/** The ground a fair's things take: x, z, radius (m). */
function things(f: Fair): number[] {
  const out: number[] = [];
  const S = f.stalls ?? [];
  for (let k = 0; k < S.length; k += 3) out.push(S[k]!, S[k + 1]!, 1.6);
  const T = f.tables ?? [];
  for (let k = 0; k < T.length; k += 3) out.push(T[k]!, T[k + 1]!, 1.3);
  for (const [x, z] of f.stage ?? []) out.push(x, z, 4);
  for (const [x, z] of f.tops ?? []) out.push(x, z, 12);
  if (f.tree && f.kind !== 'party') out.push(f.tree[0], f.tree[1], Math.max(1, 0.24 * f.tree[2]));
  return out;
}

/** True where a thing of one stands on the ground of a thing of the other. */
export function overlap(a: Fair, b: Fair): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > 900) return false;
  const [A, B] = [things(a), things(b)];
  for (let i = 0; i < A.length; i += 3)
    for (let k = 0; k < B.length; k += 3)
      if (Math.hypot(A[i]! - B[k]!, A[i + 1]! - B[k + 1]!) < A[i + 2]! + B[k + 2]!) return true;
  return false;
}

/**
 * Two fairs whose stalls would stand in each other are never there on the same day: the rarer one has the
 * ground (user 2026-12-24: the beer festival and the Saturday market on Náplavka). Once per loaded file.
 */
export function settle(fairs: readonly Fair[]): void {
  const days = fairs.map(daysHeld);
  fairs.forEach((f, k) => {
    // (a carp stand beside a market drives nobody out)
    const over = fairs.filter(
      (o, i) =>
        (o.stalls?.length ?? 0) > 6 &&
        (days[i]! < days[k]! || (days[i] === days[k] && i < k)) &&
        overlap(f, o),
    );
    if (over.length) f.over = over;
  });
}

/** Stalls that come for the day are put up and cleared within this time (h). */
const SETUP_H = 1;

export interface FairState {
  /** Its stalls stand there. */
  stands: boolean;
  open: boolean;
  /** Hours since it opened, and until it closes (while open). */
  since: number;
  left: number;
}

/** The state of a schedule at a moment. Fairs held day after day stay up overnight. */
export function fairAt(s: Schedule, epochMs: number, out: FairState, fast = false): FairState {
  const p = pragueParts(epochMs);
  const today = Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
  const stays = fast || (!s.days && !s.near);
  out.stands = out.open = false;
  out.since = out.left = 0;
  for (const back of [0, 1]) {
    const day = today - back;
    if (!heldOn(s, back && p.month === 1 && p.day === 1 ? p.year - 1 : p.year, day, fast)) continue;
    const md = `${String(new Date(day * DAY_MS).getUTCMonth() + 1).padStart(2, '0')}-${String(new Date(day * DAY_MS).getUTCDate()).padStart(2, '0')}`;
    const [a, b0] = s.special?.[md] ?? s.hours;
    const b = b0 <= a ? b0 + 24 : b0;
    const h = p.hours + 24 * back;
    if (h >= a && h < b) {
      out.open = true;
      out.since = h - a;
      out.left = b - h;
    }
    if (h >= a - SETUP_H && h < b + SETUP_H) out.stands = true;
    if (stays && back === 0) out.stands = true;
  }
  return out;
}

/** How busy it is, 0 – 1: fills over its first two hours, busiest in the late afternoon, thins at the end. */
export function busyAt(s: Schedule, st: FairState, hour: number): number {
  if (!st.open) return 0;
  const long = st.since + st.left;
  const ends = Math.min(1, st.since / Math.min(2, long / 3), st.left / Math.min(1, long / 4));
  const peak = s.days && long < 8 ? 10.5 : 18;
  return Math.max(0, ends) * (0.45 + 0.55 * Math.exp(-(((hour - peak) / 3.5) ** 2)));
}

/** The next moment (epoch ms, on the hour) it is open within a year, or null. */
export function nextOpen(s: Schedule, epochMs: number): number | null {
  const st: FairState = { stands: false, open: false, since: 0, left: 0 };
  if (fairAt(s, epochMs, st).open) return epochMs;
  const hour = Math.ceil(epochMs / HOUR_MS) * HOUR_MS;
  for (let d = 0; d < 367; d++) {
    const p = pragueParts(hour + d * DAY_MS);
    if (!heldOn(s, p.year, Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS))) continue;
    const midnight = hour + d * DAY_MS - Math.floor(p.hours) * HOUR_MS;
    for (let h = 0; h < 24; h++) {
      const t = midnight + h * HOUR_MS;
      if (t >= epochMs && fairAt(s, t, st).open) return t;
    }
  }
  return null;
}

/** The busiest whole hour of the opening that begins at `openMs`. */
export function bestTime(s: Schedule, openMs: number): number {
  const st: FairState = { stands: false, open: false, since: 0, left: 0 };
  let best = openMs;
  let most = -1;
  for (let h = 0; h < 24; h++) {
    const t = openMs + h * HOUR_MS;
    if (!fairAt(s, t, st).open) break;
    const b = busyAt(s, st, pragueParts(t).hours);
    if (b > most) [best, most] = [t, b];
  }
  return best;
}
