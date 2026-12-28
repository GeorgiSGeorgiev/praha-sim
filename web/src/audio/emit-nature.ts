// Weather, water, trees, birds and insects, people about: beds that lie all round, and single voices each at its
// place (a tree, a flock, a walker in the snow). Months, places and hours of the birds: data/curated/birds.B1.yaml.
import type { Species } from '../core/birds';
import { wgs84ToLocal } from '../core/coords';
import { Rng } from '../core/rng';
import { isPedKind } from '../sim/kinds';
import { oneOf, type BirdName } from './bird-calls';
import { snowOf } from './mix';
import { heightOf, ramp, type Ear, type Found, type SoundWorld } from './scene';
import type { RecordedName } from './recordings';

const CALL: Partial<Record<Species, [BirdName, number, number]>> = {
  gull: ['gull', 0.42, 9],
  mallard: ['duck', 0.3, 16],
  pigeon: ['pigeon', 0.2, 13],
  rook: ['rook', 0.42, 7],
  jackdaw: ['jackdaw', 0.34, 8],
  swift: ['swift', 0.3, 6],
};
/** The call of a kind of bird: [sound, loudness at 6 m, seconds between calls of a flock of ten]. */
export const birdCall = (s: Species): [BirdName, number, number] | null => CALL[s] ?? null;

/** Leaves on the trees by month, and how loudly they rustle: the dry ones of October the most. */
const LEAVES = [0, 0, 0, 0.15, 0.6, 0.7, 0.7, 0.7, 0.75, 1, 0.6, 0.05];
/** The dawn chorus and the song of a spring day by month. */
const SPRING = [0, 0.3, 0.7, 1, 1, 0.7, 0.3, 0, 0, 0, 0, 0];

interface Singer {
  sound: 'blackbird' | 'tit' | 'nightingale' | 'reedwarbler';
  /** By month; which part of the day (the sun's way); seconds from song to song of one bird; one tree in so many. */
  month: readonly number[];
  when: (sun: number) => number;
  every: number;
  trees: number;
  gain: number;
  /** Only within r metres of this place. */
  at?: { x: number; z: number; r: number };
}
const dawnAndDusk = (s: number): number => Math.max(ramp(s, -0.1, -0.03) * ramp(s, 0.3, 0.12), ramp(s, 0.8, 0.92) * ramp(s, 1.07, 1.02)); // prettier-ignore
const near = (lat: number, lon: number, r: number) => ({ ...wgs84ToLocal(lat, lon), r });
export const SINGERS: readonly Singer[] = [
  { sound: 'blackbird', month: [0, 0, 0.8, 1, 1, 1, 0.5, 0, 0, 0, 0, 0], when: (s) => 0.12 * +(s > 0 && s < 1) + dawnAndDusk(s), every: 9, trees: 13, gain: 0.3 }, // prettier-ignore
  { sound: 'tit', month: [0.3, 0.8, 1, 1, 0.8, 0.4, 0.1, 0.05, 0.15, 0.15, 0.1, 0.1], when: (s) => ramp(s, 0, 0.06) * ramp(s, 0.95, 0.7), every: 12, trees: 17, gain: 0.24 }, // prettier-ignore
  // three males sang in the Kinský garden in 2020; mostly heard at night, when the rest is quiet
  { sound: 'nightingale', month: [0, 0, 0, 0.4, 1, 0.5, 0, 0, 0, 0, 0, 0], when: (s) => (s < 0.1 || s > 0.97 ? 1 : 0.15), every: 7, trees: 29, gain: 0.32, at: near(50.078473, 14.3945757, 420) }, // prettier-ignore
  // recorded by the ponds of the Royal Game Reserve (the place in the park is an estimate)
  { sound: 'reedwarbler', month: [0, 0, 0, 0, 1, 1, 0.3, 0, 0, 0, 0, 0], when: (s) => ramp(s, -0.06, 0.02) * ramp(s, 1.06, 1), every: 8, trees: 11, gain: 0.3, at: near(50.1068, 14.4187, 260) }, // prettier-ignore
];

/** A step in snow every so many metres; heard this near (m); at most so many walkers. */
const STEP_M = 0.72;
const STEPS_M = 13;
const WALKERS = 3;
/** From so many people on they murmur (within CROWD_M of the listener). */
export const CROWD_N = 8;
const CROWD_M = 55;
/** One hears those within this distance fully (m), and it is as loud as it gets with so many of them. */
const TALK_M = 14;
const CROWD_FULL = 38;
const WALK_S = 5;

/** What is sung or talked at a fair, by its kind. */
const FAIR: Readonly<Record<string, [RecordedName, number]>> = {
  xmas: ['market', 0.24],
  easter: ['market', 0.17],
  carp: ['market', 0.05],
  market: ['market', 0.08],
};

export class Nature {
  private readonly rng = new Rng(1911);
  private readonly walk = new Map<number, [x: number, z: number, gone: number, t: number]>();
  private readonly up = new Map<string, number>();
  private readonly crowd = { x: NaN, z: 0, n: 0, near: 0 };
  private t = 0;

  look(w: SoundWorld, ear: Ear, dt: number, out: Found): void {
    this.t += dt;
    const low = 1 / (1 + (ear.over / 90) ** 1.4);
    this.weather(w, ear, low, out);
    const wood = Math.min(1, w.woods / 14) * low;
    const dry = ramp(w.rain, 1.2, 0.2);
    // (a gentle rustle from a light wind on; dry leaves hiss, wet ones do not)
    out.bed('leaves', 0.15 * wood * LEAVES[w.month - 1]! * ramp(w.wind, 1, 9) * (0.4 + 0.6 * dry), 2.5);
    const sunny = ramp(w.sun, -0.06, 0.03) * ramp(w.sun, 1.02, 0.9);
    const chorus = 0.55 + 0.45 * ramp(w.sun, 0.3, 0.1);
    out.bed('spring', 0.17 * wood * SPRING[w.month - 1]! * sunny * chorus * dry * ramp(w.wind, 11, 6), 3);
    const night = w.sun < -0.03 || w.sun > 1.03;
    const chirp = w.month >= 7 && w.month <= 9 && night && w.green ? ramp(w.temp, 11, 17) * dry : 0;
    out.bed('crickets', 0.07 * chirp * low, 3);
    this.trees(w, ear, dt, dry, out);
    this.flocks(w, ear, dt, out);
    this.people(w, ear, dt, out);
  }

  private weather(w: SoundWorld, ear: Ear, low: number, out: Found): void {
    const heavy = Math.min(1, w.rain / 8);
    out.bed('drizzle', w.rain > 0.05 ? 0.2 * Math.min(1, 0.35 + w.rain / 2) * (1 - 0.7 * heavy) * low : 0);
    out.bed('rain', w.rain > 0.05 ? 0.34 * heavy ** 0.7 * (0.35 + 0.65 * low) : 0);
    // the wind comes in slow gusts, deeper ones when it is strong
    const gust = 0.5 * Math.sin(this.t * 0.37) + 0.3 * Math.sin(this.t * 0.91 + 1) + 0.2 * Math.sin(this.t * 0.13 + 2); // prettier-ignore
    const blow = 1 + gust * (0.12 + 0.28 * ramp(w.wind, 4, 14));
    const strong = ramp(w.wind, 8, 16);
    const high = Math.min(0.24, ear.over / 1400);
    out.bed('wind', 0.22 * (ramp(w.wind, 2.5, 15) * (1 - 0.4 * strong) + high) * blow, 1.2);
    out.bed('storm', 0.32 * strong * blow, 1.5);
  }

  /** Sparrows in one tree, and singers that each keep to theirs. */
  private trees(w: SoundWorld, ear: Ear, dt: number, dry: number, out: Found): void {
    const T = w.trees;
    if (ear.over > 150 || !T.length) return;
    let sparrows = -1;
    for (let i = 0; i + 2 < T.length; i += 3) {
      // (each tree always gets the same number)
      const n = Math.abs(Math.imul(Math.round(T[i]!), 73856093) ^ Math.imul(Math.round(T[i + 2]!), 19349663)) >>> 0; // prettier-ignore
      if (sparrows < 0 && n % 5 === 0) sparrows = i;
      for (const s of SINGERS) {
        if (n % s.trees !== 0) continue;
        if (s.at && Math.hypot(T[i]! - s.at.x, T[i + 2]! - s.at.z) > s.at.r) continue;
        const much = s.month[w.month - 1]! * s.when(w.sun) * dry * ramp(w.wind, 11, 6);
        if (this.rng.next() > (dt * much) / s.every) continue;
        out.once(oneOf(s.sound, this.rng.next()), T[i]!, T[i + 1]!, T[i + 2]!, s.gain * this.rng.range(0.7, 1), 7, this.rng.range(0.96, 1.05)); // prettier-ignore
      }
    }
    if (sparrows >= 0 && w.day)
      out.add('sparrows', 'sparrows', T[sparrows]!, T[sparrows + 1]!, T[sparrows + 2]!, 0.13 * dry * ramp(w.sun, 0, 0.08) * ramp(w.sun, 1, 0.9), 6); // prettier-ignore
  }

  /** Flocks call now and then; pigeons that take off clap their wings. */
  private flocks(w: SoundWorld, ear: Ear, dt: number, out: Found): void {
    for (const F of w.flocks) {
      if (!F.placed || !w.day) continue;
      const d = Math.hypot(F.x - ear.x, F.z - ear.z);
      if (d > 260) continue;
      const o = { x: 0, y: 0, z: 0, h: 0, open: 0, beat: 0, bank: 0 };
      if (F.f.species === 'pigeon' && F.pose(0, o)) {
        if (o.open > 0.5 && (this.up.get(F.f.id) ?? 1) <= 0.5 && F.up[0]! > 0.5)
          out.once('wings', o.x, o.y, o.z, 0.3, 8, this.rng.range(0.95, 1.06));
        this.up.set(F.f.id, o.open);
      }
      const c = birdCall(F.f.species);
      if (!c) continue;
      let n = 0;
      for (const u of F.up) if (u > 0.5) n++;
      if (n === 0 || this.rng.next() > (dt * Math.min(3, n / 10)) / c[2]) continue;
      if (F.pose(this.rng.int(0, n), o))
        out.once(oneOf(c[0], this.rng.next()), o.x, o.y, o.z, c[1] * this.rng.range(0.5, 1), 6, this.rng.range(0.95, 1.06)); // prettier-ignore
    }
  }

  /** Fairs and crowds murmur softly (can be turned off); steps creak in the snow. */
  private people(w: SoundWorld, ear: Ear, dt: number, out: Found): void {
    let fair = Infinity;
    if (w.murmur)
      for (const f of w.fairs) {
        const y = w.ground(f.x, f.z) + 1.7;
        if (f.busy <= 0 || Number.isNaN(y)) continue;
        fair = Math.min(fair, Math.hypot(f.x - ear.x, f.z - ear.z));
        const [sound, gain] = FAIR[f.kind] ?? ['beergarden', 0.09];
        out.add(`talk-${f.id}`, sound, f.x, y, f.z, gain * Math.sqrt(f.busy), 14);
      }
    const A = w.agents;
    const snowy = w.snow > 2;
    const steps: [d: number, slot: number][] = [];
    let [n, sx, sz, close] = [0, 0, 0, 0];
    if (ear.over < 90)
      for (let s = 0; s < A.n; s++) {
        if (!A.id[s] || !isPedKind(A.kind[s]!) || A.presence[s]! < 0.3) continue;
        const [x, z] = [A.pos[4 * s]!, A.pos[4 * s + 2]!];
        const d = Math.max(Math.abs(x - ear.x), Math.abs(z - ear.z));
        if (d > CROWD_M) continue;
        n++;
        close += 1 / (1 + ((x - ear.x) ** 2 + (z - ear.z) ** 2 + ear.over ** 2) / TALK_M ** 2);
        sx += x;
        sz += z;
        if (snowy && d < STEPS_M) steps.push([Math.hypot(x - ear.x, heightOf(w, s) - ear.y, z - ear.z), s]);
      }
    const C = this.crowd;
    const k = Math.min(1, dt / 2.5);
    if (n > 0) [C.x, C.z] = Number.isNaN(C.x) ? [sx / n, sz / n] : [C.x + (sx / n - C.x) * k, C.z + (sz / n - C.z) * k]; // prettier-ignore
    C.n += (n - C.n) * k;
    C.near += (close - C.near) * k;
    if (w.murmur && C.n >= CROWD_N && fair > 60) {
      // everyone adds to it by their own distance; it comes from the side where most of them are, but from all round
      // when one stands among them
      const g =
        0.17 *
        Math.sqrt(Math.min(1, C.near / CROWD_FULL)) *
        ramp(C.n, CROWD_N - 2, 20) *
        ramp(ear.over, 90, 45);
      const pull = Math.min(1, 9 / Math.max(1, Math.hypot(C.x - ear.x, C.z - ear.z)));
      out.add('crowd', 'crowd', ear.x + (C.x - ear.x) * pull, ear.y, ear.z + (C.z - ear.z) * pull, g, 14);
    }
    if (steps.length) this.snow(w, steps, out);
    if (this.walk.size > 60)
      for (const [id, p] of this.walk) if (this.t - p[3] > WALK_S) this.walk.delete(id);
  }

  private snow(w: SoundWorld, steps: [number, number][], out: Found): void {
    const A = w.agents;
    steps.sort((a, b) => a[0] - b[0]);
    for (const [d, s] of steps.slice(0, WALKERS)) {
      if (d > STEPS_M) break;
      const id = A.id[s]!;
      const [x, y, z] = [A.pos[4 * s]!, heightOf(w, s), A.pos[4 * s + 2]!];
      const p = this.walk.get(id);
      if (!p || this.t - p[3] > 1) {
        this.walk.set(id, [x, z, this.rng.range(0, STEP_M), this.t]);
        continue;
      }
      p[2] += Math.min(2, Math.hypot(x - p[0], z - p[1]));
      [p[0], p[1], p[3]] = [x, z, this.t];
      if (p[2] < STEP_M) continue;
      p[2] %= STEP_M;
      out.once(oneOf('snowstep', this.rng.next()), x, y + 0.1, z, 0.1 * snowOf(w.snow) * this.rng.range(0.6, 1), 2.5, this.rng.range(0.9, 1.1)); // prettier-ignore
    }
  }
}
