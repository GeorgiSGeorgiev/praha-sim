// Birds of the centre by place, month and hour (data/curated/birds.B1.yaml: places, months, sizes and flight
// speeds are sourced; how many are drawn and what they do when are estimates of the game). A flock rests at
// its place (on the water, on a weir, on the paving) and flies up now and then, or it lives in the air. No
// three.js: drawn by render/birds.
import type { AnimalPlace } from './animals';
import { wgs84ToLocal } from './coords';
import { Rng } from './rng';
import { crossing, HORIZON_DEG, solarNoon } from './sun-moments';

export const SPECIES = ['gull', 'swan', 'mallard', 'coot', 'cormorant', 'heron', 'pigeon', 'rook', 'jackdaw', 'swift', 'martin', 'kestrel', 'blackbird'] as const; // prettier-ignore
export type Species = (typeof SPECIES)[number];

/** Length and wingspan (m), speed in the air (m/s), wing beats a second. */
export const BIRD: Record<Species, { length: number; span: number; ms: number; beat: number }> = {
  gull: { length: 0.37, span: 1.04, ms: 11.9, beat: 3 },
  swan: { length: 1.5, span: 2.32, ms: 16.2, beat: 3.2 },
  mallard: { length: 0.55, span: 0.88, ms: 18.5, beat: 8 },
  coot: { length: 0.4, span: 0.7, ms: 13, beat: 7 },
  cormorant: { length: 0.87, span: 1.45, ms: 15.2, beat: 4.5 },
  heron: { length: 0.93, span: 1.65, ms: 12.5, beat: 2.3 },
  pigeon: { length: 0.32, span: 0.68, ms: 15, beat: 6.5 },
  rook: { length: 0.46, span: 0.88, ms: 11.5, beat: 3.8 },
  jackdaw: { length: 0.36, span: 0.7, ms: 12.5, beat: 5 },
  swift: { length: 0.17, span: 0.45, ms: 9.7, beat: 7 },
  martin: { length: 0.14, span: 0.28, ms: 9.7, beat: 6 },
  kestrel: { length: 0.31, span: 0.68, ms: 10.1, beat: 5 },
  blackbird: { length: 0.25, span: 0.36, ms: 11, beat: 8 },
};

/** `water`: the river, `pond`: standing water of a park. */
export type Rest = 'water' | 'pond' | 'weir' | 'ground' | 'none';
export interface FlockSpec {
  id: string;
  species: Species;
  x: number;
  z: number;
  rest: Rest;
  /** They rest within r (m); they circle within `air` (m) at `high` (m over the river or the ground there). */
  r: number;
  air: number;
  high: number;
  /** Drawn at the most, and the share by month. */
  n: number;
  month: readonly number[];
  /** Hours of the day (by the sun: rise and set are 0 and 1) they are there; seconds between flights (0: never). */
  day: readonly [number, number];
  every: number;
  /** Places worked out before (animals.json): x, z … */
  spots?: readonly number[];
}

const ALL = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
const WINTER = [1, 0.9, 0.5, 0.15, 0.05, 0.05, 0.05, 0.1, 0.2, 0.4, 0.8, 1];
const RESIDENT = [1, 0.9, 0.7, 0.4, 0.3, 0.3, 0.3, 0.3, 0.4, 0.5, 0.7, 1];
const PARK = [0.7, 0.8, 1, 1, 0.9, 0.9, 1, 1, 1, 1, 0.9, 0.8];
const SWIFT = [0, 0, 0, 0.15, 1, 1, 0.9, 0.08, 0, 0, 0, 0];
const MARTIN = [0, 0, 0, 0.4, 1, 1, 1, 1, 0.5, 0.05, 0, 0];
const ROOK = [1, 1, 0.4, 0, 0, 0, 0, 0, 0, 0.4, 1, 1];

function flock(
  id: string,
  species: Species,
  lat: number,
  lon: number,
  rest: Rest,
  [r, air, high]: readonly [number, number, number],
  n: number,
  month: readonly number[],
  every: number,
  day: readonly [number, number] = [0, 1],
): FlockSpec {
  const p = wgs84ToLocal(lat, lon);
  return { id, species, x: p.x, z: p.z, rest, r, air, high, n, month, every, day };
}

export const FLOCKS: readonly FlockSpec[] = [
  flock(
    'gulls-old-town-weir',
    'gull',
    50.0846752,
    14.410955,
    'water',
    [45, 70, 16],
    70,
    WINTER,
    70,
    [0.02, 1.06],
  ),
  flock('gulls-cihelna', 'gull', 50.0880789, 14.4106309, 'water', [28, 40, 23], 30, WINTER, 50),
  flock('gulls-detsky', 'gull', 50.0783844, 14.4090773, 'water', [35, 60, 15], 30, WINTER, 80, [0.6, 1.1]),
  flock(
    'gulls-stvanice',
    'gull',
    50.0950849,
    14.4313272,
    'water',
    [40, 70, 16],
    40,
    WINTER,
    75,
    [0.02, 1.06],
  ),
  flock('swans-vyton', 'swan', 50.07, 14.4142, 'water', [45, 0, 0], 40, RESIDENT, 0, [-0.5, 1.5]),
  flock('swans-cihelna', 'swan', 50.0880789, 14.4106309, 'water', [22, 0, 0], 18, RESIDENT, 0, [-0.5, 1.5]),
  flock('swans-kampa', 'swan', 50.0852, 14.4092, 'water', [30, 0, 0], 8, RESIDENT, 0, [-0.5, 1.5]),
  flock('swans-frantisek', 'swan', 50.093, 14.423, 'water', [48, 0, 0], 8, RESIDENT, 0, [-0.5, 1.5]),
  flock('mallards-vyton', 'mallard', 50.07, 14.4142, 'water', [60, 60, 14], 34, RESIDENT, 240, [-0.5, 1.5]),
  flock(
    'mallards-weir',
    'mallard',
    50.0846752,
    14.410955,
    'water',
    [40, 60, 13],
    20,
    RESIDENT,
    260,
    [-0.5, 1.5],
  ),
  flock(
    'mallards-detsky',
    'mallard',
    50.0783844,
    14.4090773,
    'water',
    [30, 50, 12],
    16,
    RESIDENT,
    300,
    [-0.5, 1.5],
  ),
  flock('coots-vyton', 'coot', 50.07, 14.4142, 'water', [50, 0, 0], 16, WINTER, 0, [-0.5, 1.5]),
  flock('coots-bridge', 'coot', 50.0862, 14.4112, 'water', [40, 0, 0], 12, WINTER, 0, [-0.5, 1.5]),
  flock('cormorants-old-town-weir', 'cormorant', 50.0846752, 14.410955, 'weir', [70, 90, 9], 14, WINTER, 300),
  flock('cormorants-sitkov', 'cormorant', 50.076155, 14.4119284, 'weir', [70, 90, 9], 8, WINTER, 330),
  flock('herons-sitkov', 'heron', 50.076155, 14.4119284, 'weir', [60, 80, 12], 2, ALL, 420),
  flock('heron-old-town-weir', 'heron', 50.0846752, 14.410955, 'weir', [60, 80, 12], 1, ALL, 480),
  flock('pigeons-old-town-square', 'pigeon', 50.0874453, 14.4209714, 'ground', [11, 32, 13], 45, ALL, 95),
  flock('pigeons-marianske', 'pigeon', 50.0868, 14.4177, 'ground', [8, 17, 42], 24, ALL, 130),
  flock('jackdaws-strahov', 'jackdaw', 50.0855, 14.392, 'none', [0, 110, 45], 40, WINTER, 0),
  flock('jackdaws-bridge', 'jackdaw', 50.0862, 14.4112, 'none', [0, 55, 22], 9, ALL, 0),
  flock('rooks-petrin', 'rook', 50.078473, 14.3945757, 'none', [0, 220, 70], 90, ROOK, 0, [0.88, 1.08]),
  flock('swifts-old-town', 'swift', 50.0874453, 14.4209714, 'none', [0, 60, 62], 36, SWIFT, 0, [0.05, 1.03]),
  flock('swifts-petrin', 'swift', 50.078473, 14.3945757, 'none', [0, 120, 40], 24, SWIFT, 0, [0.05, 1.03]),
  flock('martins-stvanice', 'martin', 50.0950849, 14.4313272, 'none', [0, 70, 11], 20, MARTIN, 0),
  // the ponds of Stromovka (that there are ducks, coots and swans on them, and how many, is an estimate: the city's page
  // names only the rare guests) and the blackbirds on its lawns
  flock('mallards-rudolf', 'mallard', 50.106838, 14.421005, 'pond', [38, 55, 13], 18, PARK, 210, [-0.5, 1.5]),
  flock(
    'mallards-srpecek',
    'mallard',
    50.106321,
    14.417708,
    'pond',
    [26, 50, 13],
    12,
    PARK,
    260,
    [-0.5, 1.5],
  ),
  flock('mallards-zeleny', 'mallard', 50.10569, 14.418871, 'pond', [22, 50, 13], 9, PARK, 310, [-0.5, 1.5]),
  flock('coots-slunecnice', 'coot', 50.106627, 14.417109, 'pond', [22, 0, 0], 5, PARK, 0, [-0.5, 1.5]),
  flock('coots-rudolf', 'coot', 50.106838, 14.421005, 'pond', [40, 0, 0], 6, PARK, 0, [-0.5, 1.5]),
  flock('swans-rudolf', 'swan', 50.106838, 14.421005, 'pond', [30, 0, 0], 2, ALL, 0, [-0.5, 1.5]),
  flock('heron-srpecek', 'heron', 50.106321, 14.417708, 'pond', [26, 70, 14], 1, ALL, 500),
  flock('blackbirds-ponds', 'blackbird', 50.1062, 14.4184, 'ground', [70, 45, 6], 10, ALL, 55),
  flock('blackbirds-letohradek', 'blackbird', 50.1052, 14.4152, 'ground', [70, 30, 12], 8, ALL, 70),
  flock('blackbirds-planetarium', 'blackbird', 50.1058, 14.4255, 'ground', [70, 45, 6], 8, ALL, 65),
  flock('kestrel-tyn', 'kestrel', 50.0877207, 14.422695, 'none', [0, 48, 95], 1, ALL, 0),
];

/** The pigeons of a square (animals.json): they walk about it and now and then fly a round over the roofs. */
export function pigeonFlock(p: AnimalPlace): FlockSpec {
  const n = p.spots!.length / 2;
  // each square in its own time (s)
  const every = 90 + (Math.abs(Math.round(p.x * 7 + p.z * 13)) % 110);
  return { id: p.id, species: 'pigeon', x: p.x, z: p.z, rest: 'ground', r: p.r, air: 17, high: p.high ?? 30, n, month: ALL, every, day: [0, 1], spots: p.spots! }; // prettier-ignore
}

let dayOf = NaN;
let noonOf = 0;
let halfOf = 1;
/** The sun's way through the day: 0 at sunrise, 1 at sunset, beyond by the same measure. */
export function dayShare(time: number): number {
  const day = Math.floor(time / 86_400_000);
  if (day !== dayOf) {
    dayOf = day;
    const d = new Date(time);
    noonOf = solarNoon(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    halfOf = crossing(noonOf, HORIZON_DEG, 1) - noonOf;
  }
  return 0.5 + (time - noonOf) / (2 * halfOf);
}

export interface BirdConditions {
  month: number;
  day: number;
  /** 0–1: how far the ponds are frozen over. */
  ice?: number;
  /** mm/h, m/s, m³/s. */
  rain: number;
  wind: number;
  q: number;
}

/** How many of a flock are there. */
export function birdsAt(f: FlockSpec, c: BirdConditions): number {
  if (c.day < f.day[0] || c.day > f.day[1]) return 0;
  if (c.q > 0 && (f.rest === 'water' || f.rest === 'weir')) return 0; // no resting on a river in flood
  const inAir = f.rest === 'none';
  if (f.rest === 'pond' && (c.ice ?? 0) > 0.5) return 0;
  const wet = inAir ? Math.max(0, 1 - c.rain / 3) * Math.max(0, 1 - Math.max(0, c.wind - 9) / 8) : 1;
  const n = f.n * f.month[c.month - 1]! * wet;
  return f.n <= 2 ? (n >= 0.3 ? f.n : 0) : Math.round(n);
}

/** A bird's place, heading and what its wings do. */
export interface BirdPose {
  x: number;
  y: number;
  z: number;
  h: number;
  /** 0 folded … 1 spread; how hard it beats (0: gliding). */
  open: number;
  beat: number;
  bank: number;
}

/** Seconds a flight lasts, and to rise or to come down. */
const FLIGHT_S = 26;
const RISE_S = 5;
const ease = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

/** One flock with a fixed resting place for each bird. */
export class Flock {
  /** Resting places (x, y, z), each bird's own numbers (0–1): phase, radius, height, pace. */
  readonly rest: Float32Array;
  readonly own: Float32Array;
  /** 0–1 per bird: there or not. */
  readonly up: Float32Array;
  /** Resting places found (until then nothing of the flock is drawn). */
  placed: boolean;
  /** Height the flock's air is measured from. */
  base = NaN;
  /** The middle of its flights: over the birds at rest. */
  x: number;
  z: number;
  private t: number;

  constructor(
    readonly f: FlockSpec,
    seed: number,
  ) {
    this.x = f.x;
    this.z = f.z;
    const rng = new Rng(seed);
    this.rest = new Float32Array(f.n * 3);
    this.own = new Float32Array(f.n * 4);
    for (let i = 0; i < this.own.length; i++) this.own[i] = rng.next();
    this.up = new Float32Array(f.n);
    this.placed = false;
    this.t = rng.next() * Math.max(1, f.every);
  }

  /** Finds each bird a place: `find` says the height at (x, z) where it may rest, or NaN. */
  place(find: (x: number, z: number) => number, base: number, seed: number): void {
    const rng = new Rng(seed);
    const { f, rest } = this;
    this.base = base;
    this.placed = true;
    if (f.rest === 'none') return;
    if (f.spots) {
      for (let i = 0; i < f.n; i++) {
        const [x, z] = [f.spots[2 * i]!, f.spots[2 * i + 1]!];
        rest.set([x, find(x, z), z], 3 * i);
      }
      return;
    }
    let [cx, cz, n] = [0, 0, 0];
    const gap = BIRD[f.species].length * 1.6;
    for (let i = 0; i < f.n; i++) {
      rest[3 * i + 1] = NaN;
      const tries = f.rest === 'weir' ? 400 : 120;
      for (let k = 0; k < tries; k++) {
        const a = rng.next() * 2 * Math.PI;
        const d = f.r * (1 + k / tries) * Math.sqrt(rng.next()); // farther out if the place is full
        const x = f.x + d * Math.cos(a);
        const z = f.z + d * Math.sin(a);
        const y = find(x, z);
        if (Number.isNaN(y)) continue;
        let free = true;
        for (let j = 0; j < i && free; j++)
          free = Math.hypot(rest[3 * j]! - x, rest[3 * j + 2]! - z) > gap || Number.isNaN(rest[3 * j + 1]!);
        if (!free) continue;
        rest.set([x, y, z], 3 * i);
        cx += x;
        cz += z;
        n++;
        break;
      }
    }
    if (n) [this.x, this.z] = [cx / n, cz / n];
  }

  /** Clears the places (another ground level, a tile that came): they are looked for again. */
  forget(): void {
    this.placed = false;
  }

  /** `dt` seconds as birds move, `real` for the fades. */
  step(dt: number, real: number, want: number): void {
    this.t += dt;
    for (let i = 0; i < this.up.length; i++) {
      const to = i < want ? 1 : 0;
      this.up[i]! += Math.sign(to - this.up[i]!) * Math.min(Math.abs(to - this.up[i]!), real / 2.5);
    }
  }

  /** Bird i now; false if it has no place. */
  pose(i: number, out: BirdPose): boolean {
    const { f, own, rest } = this;
    const [p, q, r, s] = [own[4 * i]!, own[4 * i + 1]!, own[4 * i + 2]!, own[4 * i + 3]!];
    const B = BIRD[f.species];
    let air = 1;
    if (f.rest !== 'none') {
      if (Number.isNaN(rest[3 * i + 1]!)) return false;
      const cycle = f.every + FLIGHT_S + 2 * RISE_S;
      const t = f.every > 0 ? (this.t % cycle) - f.every - p * 2.5 : -1;
      air = t <= 0 ? 0 : Math.min(ease(t / RISE_S), ease((FLIGHT_S + 1.5 * RISE_S - t) / RISE_S));
    }
    if (air < 1) {
      // on the water they drift a little, on the ground they walk a few steps and stand
      const wet = f.rest === 'water' || f.rest === 'pond';
      const roam = f.rest === 'pond' ? 3.2 : wet ? 0.9 : f.rest === 'ground' ? 0.5 : 0;
      const w = wet ? 0.05 : 0.22;
      const a = this.t * w * (0.6 + 0.8 * s) + p * 6.283;
      const step = f.rest === 'ground' ? a + 0.9 * Math.sin(a * 3) : a;
      out.x = rest[3 * i]! + roam * Math.cos(step);
      out.z = rest[3 * i + 2]! + roam * Math.sin(step);
      out.y = rest[3 * i + 1]! + (wet ? 0.02 * Math.sin(this.t * 1.7 + p * 9) : 0);
      out.h = f.rest === 'weir' ? q * 6.283 : step + Math.PI / 2;
      // a cormorant holds its wings open to dry
      out.open = f.species === 'cormorant' && q > 0.6 ? 0.85 : 0;
      out.beat = 0;
      out.bank = 0;
      if (air <= 0) return true;
    }
    // rounds with an own middle, width and height; the flock's round drifts so it never repeats exactly
    const R = f.air * (0.45 + 0.35 * r);
    const w = (B.ms * (0.9 + 0.2 * s)) / R;
    const a = this.t * w + p * (f.n > 30 ? 2.6 : 1.6);
    const mx = this.x + f.air * 0.2 * Math.sin(this.t * 0.05 + 2 * q);
    const mz = this.z + f.air * 0.2 * Math.cos(this.t * 0.037 + 2 * q);
    const x = mx + R * Math.cos(a);
    const z = mz + R * Math.sin(a) * 0.8;
    const y = this.base + f.high * (0.85 + 0.35 * q) + f.high * 0.08 * Math.sin(this.t * 0.4 + p * 6);
    const h = Math.atan2(0.8 * Math.cos(a), -Math.sin(a));
    const glide = Math.sin(this.t * 0.7 + p * 20) > (f.species === 'gull' || f.species === 'swift' ? 0 : 0.7);
    if (air >= 1) {
      out.x = x;
      out.y = y;
      out.z = z;
      out.h = h;
    } else {
      const d = Math.atan2(z - out.z, x - out.x);
      // up before across, and down last: near a high bank they clear its edge
      out.x += (x - out.x) * air * air;
      out.y += (y - out.y) * air * (2 - air);
      out.z += (z - out.z) * air * air;
      out.h = d;
    }
    out.open = Math.max(out.open, Math.min(1, air * 6));
    out.beat = air < 1 ? 1.25 : glide ? 0.12 : 1;
    out.bank = air < 1 ? 0 : 0.35;
    return true;
  }
}
