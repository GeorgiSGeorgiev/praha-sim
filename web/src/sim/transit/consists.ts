// What a PID trip runs with: the sections of its vehicle, head first. Trams come in the Prague
// types by fleet share (data/curated/tram_fleet.yaml, as of 2026-11-16): Tatra T3 alone or as a coupled pair, the
// three-section Škoda 15T, the five-section Škoda 14T and 52T, and now and then a retired pair of Tatra T6A5. The type is fixed per
// trip by a hash of its index (deterministic, no RNG state). Section lengths come from the kinds'
// looks (kinds.ts); `gap` is the space between two bodies along the track (bellows, a coupler).
import { KIND, kindLook, METRO_LINE_COLORS } from '../kinds';
import { MODE } from '../data/transit';
import type { Body } from './track-conflicts';

export interface Consist {
  /** Section kinds, head first. */
  readonly kinds: readonly number[];
  /** Clear distance between two sections along the track (m). */
  readonly gap: number;
}

export const MAX_SECTIONS = 5;

const c = (kinds: number[], gap = 0): Consist => ({ kinds, gap });

export const TRAM_15T = c([KIND.tramHead, KIND.tram, KIND.tramTail], 0.4);
export const TRAM_T3 = c([KIND.tramT3]);
/** Two T3 cars run as a set: the coupler between them is about 1.2 m (15.2 m over couplers, 14 m body). */
export const TRAM_T3_PAIR = c([KIND.tramT3, KIND.tramT3], 1.2);
export const TRAM_52T = c([KIND.tram52Head, KIND.tram52, KIND.tram52, KIND.tram52, KIND.tram52Tail], 0.12);
/** Two T6A5 cars run as a set. */
export const TRAM_T6_PAIR = c([KIND.tramT6, KIND.tramT6], 1.0);
export const TRAM_14T = c([KIND.tram14Head, KIND.tram14, KIND.tram14, KIND.tram14, KIND.tram14Tail], 0.12);
const METRO = METRO_LINE_COLORS.map((_, line) => {
  const k = KIND.metroA + 3 * line;
  return c([k, k + 1, k + 1, k + 1, k + 2], 0.6); // M1: five cars
});
const TRAIN = c([KIND.trainHead, KIND.train, KIND.train, KIND.trainTail], 0.6);
const SINGLE = new Map<number, Consist>(
  [KIND.bus, KIND.trolleybus, KIND.funicular, KIND.ferry].map((k) => [k, c([k])]),
);

/** Fleet counts (tram_fleet.yaml): T3 379 (of which we run about half as pairs, estimate), 15T 249, 14T 55, 52T 34. */
const FLEET = 379 + 249 + 55 + 34;
const T3_SHARE = 379 / FLEET;
const T15_SHARE = 249 / FLEET;
const T14_SHARE = 55 / FLEET;
/** T6A5: out of regular service since June 2021, two cars kept. One trip in so many, as a rare guest (for the game). */
const T6_ONE_IN = 150;
/** Share of T3 trips run as a coupled pair (estimate: pairs are common by day, singles at night). */
const T3_PAIR_SHARE = 0.5;

/** A stable value in [0, 1) per trip index (integer hash). */
function unit(trip: number, salt: number): number {
  let h = Math.imul(trip ^ salt, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** The tram type of a trip. */
export function tramConsist(trip: number): Consist {
  if (unit(trip, 0x6a5) * T6_ONE_IN < 1) return TRAM_T6_PAIR;
  const u = unit(trip, 0x7a3);
  if (u < T3_SHARE) return unit(trip, 0x51) < T3_PAIR_SHARE ? TRAM_T3_PAIR : TRAM_T3;
  if (u < T3_SHARE + T15_SHARE) return TRAM_15T;
  return u < T3_SHARE + T15_SHARE + T14_SHARE ? TRAM_14T : TRAM_52T;
}

/** A tram's or bus's length over its sections, and its body for the track conflicts. */
export interface TramSize {
  readonly body: Body;
  readonly len: number;
}
const sizes = new Map<Consist, TramSize>();
export function tramSize(c: Consist): TramSize {
  let s = sizes.get(c);
  if (!s) {
    const looks = c.kinds.map((k) => kindLook(k));
    const len = Math.max(...looks.map((l) => l.length));
    const half = Math.max(...looks.map((l) => l.width)) / 2;
    // (trams with sections of one size share an id, and with it what was worked out for them)
    const same = [...sizes.values()].find((o) => o.body.len === len && o.body.half === half);
    const id = same ? same.body.id : new Set([...sizes.values()].map((o) => o.body.id)).size;
    s = {
      body: { id, len, half },
      len: looks.reduce((a, l) => a + l.length, 0) + c.gap * (c.kinds.length - 1),
    };
    sizes.set(c, s);
  }
  return s;
}

/** The vehicle of a trip of GTFS `mode` (metro: of line 0–2). Shared objects, no allocation. */
export function consistOf(mode: number, trip: number, metroLine = 0): Consist {
  if (mode === MODE.tram) return tramConsist(trip);
  if (mode === MODE.metro) return METRO[metroLine] ?? METRO[0]!;
  if (mode === MODE.rail) return TRAIN;
  if (mode === MODE.funicular) return SINGLE.get(KIND.funicular)!;
  if (mode === MODE.ferry) return SINGLE.get(KIND.ferry)!;
  if (mode === MODE.trolleybus) return SINGLE.get(KIND.trolleybus)!;
  return SINGLE.get(KIND.bus)!;
}
