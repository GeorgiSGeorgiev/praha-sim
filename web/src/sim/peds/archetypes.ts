// Pedestrian archetypes (ARCHITECTURE §7.6): who is out at which hour, how fast they walk, which
// places draw them and what they do there. All numbers are estimates for a central European city
// (no Prague-specific survey is used); the mix shapes the scene, not any statistic shown to the user.
import { KIND } from '../kinds';
import { SPOT, SPOT_KINDS } from '../data/peds';

export const ARCH = {
  tourist: 0,
  student: 1,
  office: 2,
  police: 3,
  jogger: 4,
  dog: 5,
  pram: 6,
  elderly: 7,
  /** Out shopping, carrying bags. */
  shopper: 8,
  /** On a bicycle on the cycle paths, or pushing it elsewhere (cyclists.ts). */
  cyclist: 9,
  /** Without a home (street-life.ts): an ordinary passer-by who carries their things. */
  homeless: 10,
  /** On the way home from a bar at night (street-life.ts). */
  drunk: 11,
  /** Playing in the street (street-life.ts). */
  busker: 12,
  /** A child of a school class on an outing (school-groups.ts). */
  pupil: 13,
} as const;
/** The archetypes of the hourly mix (MIX rows); the others come by their own rules. */
const MIXED = 9;
export const ARCH_COUNT = 14;

/** Agent kind of an archetype (kinds.ts: ped kinds 20–33). */
export function archKind(a: number): number {
  return KIND.ped + a;
}

/** Poses (snapshot flag bits 5–6, see protocol POSE_SHIFT). */
export const POSE = { walk: 0, stand: 1, sit: 2, photo: 3 } as const;

/** Walking speed (m/s). */
export const SPEED = [1.05, 1.4, 1.45, 1.15, 2.9, 1.0, 1.1, 0.85, 1.15, 4.6, 1.0, 1.0, 1.25, 1.05];

/** Weight of each archetype by hour of day (estimates). */
const MIX: number[][] = [
  // 0     2     4     6     8    10    12    14    16    18    20    22
  [
    0.3, 0.1, 0.05, 0.05, 0.05, 0.1, 0.3, 0.6, 1.4, 2.4, 3, 3.2, 3.2, 3.2, 3.2, 3.2, 3, 2.8, 2.6, 2.2, 1.8,
    1.3, 0.9, 0.5,
  ],
  [
    0.2, 0.1, 0.02, 0.02, 0.02, 0.05, 0.3, 1.4, 1.8, 1.2, 1, 1.2, 1.4, 1.2, 1.2, 1.4, 1.2, 0.9, 0.7, 0.6, 0.5,
    0.5, 0.4, 0.3,
  ],
  [
    0.05, 0.02, 0.02, 0.02, 0.05, 0.2, 0.9, 2.2, 2.6, 1, 0.7, 0.9, 1.8, 1.2, 0.7, 0.8, 1.6, 1.9, 1, 0.5, 0.3,
    0.2, 0.1, 0.05,
  ],
  [
    0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08, 0.1, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12,
    0.12, 0.12, 0.1, 0.1, 0.1, 0.08,
  ],
  [
    0.02, 0, 0, 0, 0.02, 0.15, 0.4, 0.4, 0.2, 0.1, 0.08, 0.08, 0.1, 0.08, 0.08, 0.1, 0.2, 0.35, 0.4, 0.3,
    0.15, 0.08, 0.04, 0.02,
  ],
  [
    0.1, 0.02, 0, 0, 0.05, 0.3, 0.6, 0.5, 0.25, 0.15, 0.12, 0.15, 0.2, 0.15, 0.12, 0.15, 0.3, 0.5, 0.6, 0.6,
    0.5, 0.4, 0.3, 0.15,
  ],
  // parents with a pram (fewer than first set: they looked too common in the old town)
  [
    0, 0, 0, 0, 0, 0, 0.01, 0.06, 0.15, 0.24, 0.3, 0.3, 0.24, 0.24, 0.3, 0.3, 0.27, 0.18, 0.09, 0.03, 0.01, 0,
    0, 0,
  ],
  [
    0.02, 0, 0, 0, 0, 0.05, 0.2, 0.5, 0.8, 1, 1.1, 1, 0.9, 0.9, 0.9, 0.8, 0.6, 0.4, 0.3, 0.2, 0.1, 0.05, 0.02,
    0,
  ], // shoppers: shops open about 9–20 (estimate)
  [0, 0, 0, 0, 0, 0, 0, 0.05, 0.2, 0.5, 0.8, 1, 1.1, 1, 1, 1.1, 1.2, 1.2, 1, 0.6, 0.25, 0.05, 0, 0],
];

/** Share of the daily peak of people out on foot, by hour (estimate). */
export const HOURLY = (() => {
  const out = new Float32Array(24);
  let max = 0;
  for (let h = 0; h < 24; h++) {
    let t = 0;
    for (let a = 0; a < MIXED; a++) t += MIX[a]![h]!;
    out[h] = t;
    max = Math.max(max, t);
  }
  for (let h = 0; h < 24; h++) out[h] = out[h]! / max;
  return out;
})();

/** Cumulative archetype weights per hour, for sampling with one random number. */
const CUM = (() => {
  const out = new Float32Array(24 * MIXED);
  for (let h = 0; h < 24; h++) {
    let t = 0;
    for (let a = 0; a < MIXED; a++) t += MIX[a]![h]!;
    let c = 0;
    for (let a = 0; a < MIXED; a++) {
      c += MIX[a]![h]! / t;
      out[h * MIXED + a] = c;
    }
  }
  return out;
})();

/** The tourist share of the mix at hour h relative to its daily peak (0–1). */
/** The largest tourist share of the hourly mix (for touristHour). */
const TOURIST_PEAK = Math.max(1e-6, ...Array.from({ length: 24 }, (_, h) => CUM[h * MIXED] ?? 0));

export function touristHour(h: number): number {
  return (CUM[(Math.floor(h) % 24) * MIXED] ?? 0) / TOURIST_PEAK;
}

/**
 * An archetype for a person on an edge whose tourist share (footfall data) is t at the peak:
 * a tourist with t × the hour's relative tourist presence, else one of the others in their mix.
 */
export function sampleArchAt(h: number, t: number, r1: number, r2: number): number {
  if (r1 < t * touristHour(h)) return ARCH.tourist;
  const o = (Math.floor(h) % 24) * MIXED;
  const t0 = CUM[o]!;
  // the others: r2 spread over the mix above the tourist share
  return sampleArch(h, t0 + r2 * (1 - t0));
}

export function sampleArch(h: number, r: number): number {
  const o = (Math.floor(h) % 24) * MIXED;
  for (let a = 0; a < MIXED - 1; a++) if (r < CUM[o + a]!) return a;
  return MIXED - 1;
}

/** How much each spot kind draws an archetype (row: archetype, column: spot kind 0–9). */
const PULL: number[][] = [
  //    -  food shop sch  off  sight bench park stop church
  [0, 2, 1.5, 0, 0, 6, 0.5, 1, 0.5, 3],
  [0, 2, 1, 5, 0, 0.3, 0.5, 1, 2, 0],
  [0, 2, 1, 0, 6, 0, 0.2, 0.3, 3, 0],
  [0, 0, 0, 0, 0, 1, 0, 0.5, 1, 0],
  [0, 0, 0, 0, 0, 0, 0, 3, 0, 0],
  [0, 0, 0.3, 0, 0, 0, 0.5, 6, 0, 0],
  [0, 0.5, 1.5, 0, 0, 0.2, 1, 4, 0.5, 0],
  [0, 1, 2, 0, 0, 0.2, 3, 2, 1.5, 2],
  [0, 1.5, 8, 0, 0, 0.3, 0.5, 0.3, 2, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0.2, 0.2, 0, 0, 0, 5, 4, 1.5, 0.3],
  [0, 1.5, 0, 0, 0, 0, 1, 0, 4, 0],
  [0, 0.5, 0.3, 0, 0, 0, 0.5, 0, 4, 0],
  [0, 0, 0, 4, 0, 8, 0, 4, 1, 1],
];

export function pull(a: number, kind: number): number {
  // (the metro draws people as a stop does)
  return kind > 0 && kind < SPOT_KINDS ? PULL[a]![kind === SPOT.metro ? SPOT.stop : kind]! : 0;
}

/** Spot kinds people go into (a door: they leave the street there, fading out). */
export function indoor(kind: number): boolean {
  return (
    kind === SPOT.food ||
    kind === SPOT.shop ||
    kind === SPOT.school ||
    kind === SPOT.office ||
    kind === SPOT.metro ||
    kind === SPOT.church
  );
}

/** Pose and seconds spent at an outdoor spot (or at a random goal: kind 0), by archetype. */
export function stayAt(a: number, kind: number, r: number): [pose: number, seconds: number] {
  if (a === ARCH.jogger) return [POSE.stand, r < 0.2 ? 10 + 20 * r : 0];
  if (a === ARCH.homeless)
    return kind === SPOT.bench ? [POSE.sit, 240 + 600 * r] : [POSE.stand, r < 0.5 ? 20 + 60 * r : 0];
  if (a === ARCH.drunk) return [kind === SPOT.bench ? POSE.sit : POSE.stand, r < 0.5 ? 8 + 30 * r : 0];
  if (kind === SPOT.bench) return [POSE.sit, 60 + 240 * r];
  if (a === ARCH.tourist && (kind === SPOT.sight || r < 0.25)) return [POSE.photo, 8 + 25 * r];
  if (a === ARCH.police) return [POSE.stand, 30 + 120 * r];
  if (a === ARCH.dog) return [POSE.stand, 10 + 50 * r];
  if (kind === SPOT.sight || kind === SPOT.park) return [POSE.stand, 15 + 60 * r];
  return [POSE.stand, r < 0.3 ? 5 + 20 * r : 0];
}

/** Goal radius (m): how far an archetype heads for its next goal. */
export const REACH = [350, 450, 400, 300, 700, 300, 300, 200, 350, 900, 400, 400, 400, 500];

/** How many goals a person visits before going in somewhere (or out of the window). */
export const GOALS = [6, 3, 2, 12, 20, 6, 4, 3, 4, 200, 10, 2, 2, 5];
