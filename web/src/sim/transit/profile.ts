// What is told of a tram, bus, metro or train (M9 part 3): its delay against the timetable, and how many people are
// likely inside.
import { KIND, isPedKind } from '../kinds';
import type { TransitData } from '../data/transit';

export interface TransitProfile {
  type: 'transit';
  id: number;
  kind: number;
  mode: number;
  /** Indices into transitNames.json: the line, the next stop, the last stop. */
  route: number;
  next: number;
  last: number;
  /** Seconds of driving to the next stop; it stands at one now. */
  secs: number;
  atStop: boolean;
  /** Seconds behind the timetable (0: on time). */
  late: number;
  /** Seconds it has been held, and what by (i18n `waits.why.*`), 0 while it drives. */
  stood: number;
  why: number;
  /** People inside (estimate), and how many fit. */
  people: number;
  room: number;
  x: number;
  z: number;
  way: number[];
  goal: { x: number; z: number; kind: number } | null;
}

/**
 * Seconds after the start of its trip at which the timetable has it `s` metres along: driving, or at a stop the
 * moment it leaves. The turn-round of timetable.ts distAt.
 */
export function timeAt(d: TransitData, profile: number, s: number): number {
  const k0 = d.profStart[profile]!;
  const n = d.profStart[profile + 1]! - k0;
  const p0 = d.patStart[d.profPattern[profile]!]!;
  let k = 0;
  while (k < n - 1 && d.patDist[p0 + k + 1]! <= s) k++;
  if (k >= n - 1) return d.arr[k0 + n - 1]!;
  const a = d.patDist[p0 + k]!;
  const f = Math.min(1, Math.max(0, (s - a) / Math.max(1e-6, d.patDist[p0 + k + 1]! - a)));
  // x² (3 − 2x) = f
  let [lo, hi] = [0, 1];
  for (let q = 0; q < 20; q++) {
    const x = (lo + hi) / 2;
    if (x * x * (3 - 2 * x) < f) lo = x;
    else hi = x;
  }
  return d.dep[k0 + k]! + lo * (d.arr[k0 + k + 1]! - d.dep[k0 + k]!);
}

/** People one section holds, seats and standing room (estimates from the makers' round figures). */
const ROOM: Record<number, number> = {
  [KIND.tram]: 60,
  [KIND.tramHead]: 60,
  [KIND.tramTail]: 60,
  [KIND.tramT3]: 110,
  [KIND.tram52]: 40,
  [KIND.tram52Head]: 40,
  [KIND.tram52Tail]: 40,
  [KIND.tramT6]: 110,
  [KIND.tram14]: 34,
  [KIND.tram14Head]: 34,
  [KIND.tram14Tail]: 34,
  [KIND.bus]: 90,
  [KIND.trolleybus]: 90,
  [KIND.train]: 130,
  [KIND.trainHead]: 100,
  [KIND.trainTail]: 100,
  [KIND.funicular]: 90,
  [KIND.ferry]: 12,
};
const METRO_CAR = 280;

export function roomOf(kind: number): number {
  if (isPedKind(kind)) return 0;
  return ROOM[kind] ?? (kind >= KIND.metroA && kind <= KIND.metroC + 2 ? METRO_CAR : 0);
}

/** How full they run by the hour on a working day and at the weekend (share of the room; estimates). */
const WORKDAY = [
  0.12, 0.1, 0.1, 0.1, 0.12, 0.2, 0.36, 0.58, 0.55, 0.38, 0.32, 0.33, 0.35, 0.37, 0.43, 0.52, 0.56, 0.52,
  0.42, 0.33, 0.27, 0.24, 0.21, 0.16,
];
const WEEKEND = [
  0.2, 0.18, 0.15, 0.12, 0.12, 0.12, 0.13, 0.16, 0.2, 0.26, 0.32, 0.35, 0.35, 0.35, 0.36, 0.38, 0.38, 0.36,
  0.34, 0.3, 0.26, 0.24, 0.23, 0.22,
];
const FULLEST = 0.95;

/**
 * People inside: the hour's share of the room, more or less by the trip, and fewer near both ends of the line.
 * `along`: 0–1 of its way. It changes at stops only (`along` is that of the last one passed).
 */
export function peopleInside(
  room: number,
  hour: number,
  weekend: boolean,
  trip: number,
  along: number,
): number {
  const by = weekend ? WEEKEND : WORKDAY;
  const h = Math.floor(hour) % 24;
  const share = by[h]! + (by[(h + 1) % 24]! - by[h]!) * (hour - Math.floor(hour));
  const own = 0.65 + 0.7 * ((Math.imul(trip + 1, 0x9e3779b1) >>> 0) / 4294967296);
  const ends = 0.35 + 0.95 * Math.sin(Math.PI * Math.min(1, Math.max(0, along)));
  return Math.round(room * Math.min(FULLEST, share * own * ends));
}
