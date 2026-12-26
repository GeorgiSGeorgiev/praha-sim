// The signal program of every junction (M9 round 1, traffic step 3), worked out from who meets whom: the ways of the
// cars (signal-paths.ts), the trams' tracks and the crossings for people. The rules:
// - Ways that cross or merge never have green together. So where cars turn left from a shared lane, one direction goes
//   by itself (straight, right and left) and then the opposite one; where both have a left lane of their own and
//   their left turns pass each other, both go straight and right together, then both turn left.
// - People never have green across cars that go straight on, or across a tram. Cars that turn may share it; they wait.
// - Every way, every track and every crossing has its turn in each cycle.
// Prague's real programs are not published: the lengths are estimates.
import { AMBER_S, MOST_STAGES, SignalStages } from './signal-stages';
import { STEP_M, type Way } from './signal-paths';

export const CAR = 0;
export const TRAM = 1;
export const WALK = 2;

/** Middle lines of two bodies nearer than this meet (m): cars, a tram and a car, two trams. */
const MEET_M = [2.2, 2.55, 2.65] as const;
/** Headings within this of each other: side by side or behind one another, not across (rad). */
const SAME_RAD = 0.35;
/** A car that has turned by more than this before a crossing gives way to people on it (rad). */
const TURNED_RAD = 0.75;
/** Green of a stage (s): least, and on average; the cycle is not longer than this unless the least greens ask it. */
const GREEN_MIN_S = 8;
const GREEN_MEAN_S = 19;
const CYCLE_MOST_S = 110;
/** People start for at least this long (s) and walk this fast (m/s). */
const START_S = 6;
export const WALK_MPS = 1.25;
/** Clearing the junction: speed of the last car (m/s), and how long the next ones need to get there (s). */
const CLEAR_MPS = 8;
const SETOFF_S = 2;
const ALL_RED_MIN_S = 1.5;
const ALL_RED_MAX_S = 5;

/** Someone with a light. */
export interface Item {
  readonly c: number;
  readonly type: number;
  readonly ways: readonly Way[];
  /** Approach (cars) or -1. */
  readonly from: number;
  /** How much of the cycle it asks for. */
  readonly weight: number;
  /** Crossings: their lines (ax, az, bx, bz) and the metres walked in one go. */
  readonly lines?: readonly (readonly number[])[];
  readonly walk?: number;
  /** The stages it goes in. */
  mask: number;
}

const turnOf = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** The metres along `a` at which it last meets `b`, or -1: they never meet. */
export function meets(a: Way, b: Way, near: number): number {
  if (a.box[0] - near > b.box[2] || b.box[0] - near > a.box[2]) return -1;
  if (a.box[1] - near > b.box[3] || b.box[1] - near > a.box[3]) return -1;
  const n2 = near * near;
  let last = -1;
  for (let i = 0; i < a.out; i++) {
    const [x, z, h] = [a.p[3 * i]!, a.p[3 * i + 1]!, a.p[3 * i + 2]!];
    for (let j = 0; j < b.out; j++) {
      const dx = b.p[3 * j]! - x;
      const dz = b.p[3 * j + 1]! - z;
      if (dx * dx + dz * dz < n2 && turnOf(h, b.p[3 * j + 2]!) > SAME_RAD) {
        last = i * STEP_M;
        break;
      }
    }
  }
  if (last >= 0) return last;
  // into one lane, or onto one track, from two sides
  if (a.link >= 0 && a.link === b.link && a.lane === b.lane) return a.out * STEP_M;
  if (a.link < 0 && b.link < 0) {
    const [i, j] = [a.p.length - 3, b.p.length - 3];
    const ends = Math.hypot(a.p[i]! - b.p[j]!, a.p[i + 1]! - b.p[j + 1]!);
    if (ends < 1.2 && Math.hypot(a.p[0]! - b.p[0]!, a.p[1]! - b.p[1]!) > 2.5) return a.out * STEP_M;
  }
  return -1;
}

/** Whether way `a` goes over the crossing `z`; the angle it has turned by then in `turned`. */
export let turned = 0;
export function goesOver(a: Way, z: readonly number[]): boolean {
  const [ax, az, bx, bz] = z as [number, number, number, number];
  const [rx, rz] = [bx - ax, bz - az];
  for (let i = 0; i + 5 < a.p.length; i += 3) {
    const [px, pz] = [a.p[i]!, a.p[i + 1]!];
    const [sx, sz] = [a.p[i + 3]! - px, a.p[i + 4]! - pz];
    const den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-6) continue;
    const t = ((px - ax) * sz - (pz - az) * sx) / den;
    const u = ((px - ax) * rz - (pz - az) * rx) / den;
    if (t < -0.05 || t > 1.05 || u < 0 || u > 1) continue;
    turned = turnOf(a.p[i + 2]!, a.h);
    return true;
  }
  return false;
}

/** Whether any way of `m` goes over the crossing with these lines. */
export function over(m: Item, lines: readonly (readonly number[])[]): boolean {
  return m.ways.some((q) => lines.some((z) => goesOver(q, z)));
}

/** How far into the junction `a` still meets `b` (m), or -1: they may go together. */
export function conflict(a: Item, b: Item): number {
  if (a.type === WALK && b.type === WALK) return -1;
  if (a.type === WALK || b.type === WALK) {
    const [w, v] = a.type === WALK ? [a, b] : [b, a];
    for (const q of v.ways)
      for (const z of w.lines!)
        if (goesOver(q, z) && (v.type === TRAM || turned < TURNED_RAD)) return q.out * STEP_M;
    return -1;
  }
  if (a.from >= 0 && a.from === b.from) return -1;
  const near = MEET_M[(a.type === TRAM ? 1 : 0) + (b.type === TRAM ? 1 : 0)]!;
  let last = -1;
  for (const p of a.ways) for (const q of b.ways) last = Math.max(last, meets(p, q, near));
  return last;
}

/** Works out the stages of controller `c` for its items and lays them. */
export function program(stages: SignalStages, c: number, items: readonly Item[]): void {
  const move = items.filter((i) => i.type !== WALK);
  const walks = items.filter((i) => i.type === WALK);
  const n = move.length;
  const far = move.map((a) => move.map((b) => (a === b ? -1 : conflict(a, b))));
  const bad = (i: number, j: number): boolean => far[i]![j]! >= 0 || far[j]![i]! >= 0;
  const head = (i: number): number => move[i]!.ways[0]?.h ?? 0;

  /** Stages from the seed on; `both`: the opposite direction rather than the own left lane. */
  const plan = (first: number, both: boolean): number[][] => {
    const out: number[][] = [];
    const left = new Set(move.keys());
    let seed = first;
    while (left.size) {
      const stage = [seed];
      const rank = (i: number): number => {
        const d = Math.cos(head(i) - head(seed));
        const own = move[i]!.from >= 0 && move[i]!.from === move[seed]!.from;
        const near = own ? (both ? 2 : 0) : d > 0.8 ? 1 : d < -0.8 ? 1.5 : 3;
        return near + (left.has(i) ? 0 : 10) + (move[i]!.type === TRAM ? 0.2 : 0);
      };
      const order = [...move.keys()].filter((i) => i !== seed).sort((i, j) => rank(i) - rank(j) || i - j);
      for (const i of order) if (stage.every((j) => !bad(i, j))) stage.push(i);
      for (const i of stage) left.delete(i);
      out.push(stage);
      // next the opposite direction, then whoever is left; cars before trams
      let best = Infinity;
      const was = head(seed);
      for (const i of left) {
        const r = Math.cos(head(i) - was) + (move[i]!.type === TRAM ? 3 : 0) + i * 1e-4;
        if (r < best) [best, seed] = [r, i];
      }
    }
    return out;
  };
  let best: number[][] = [];
  let score = Infinity;
  for (const both of [true, false])
    for (let i = 0; i < n; i++) {
      const p = plan(i, both);
      const v = p.length * 100 - p.reduce((s, q) => s + q.length, 0);
      if (v < score) [best, score] = [p, v];
    }
  const sets = best.slice(0, MOST_STAGES - 1).map((s) => s.map((i) => move[i]!));

  // people: in every stage whose ways leave their crossing alone; those left get a stage of their own
  const ok = (w: Item, s: readonly Item[]): boolean => s.every((m) => conflict(w, m) < 0);
  const alone = walks.filter((w) => !sets.some((s) => ok(w, s)));
  if (alone.length) {
    const go: number[] = [];
    move.forEach((m, i) => {
      if (alone.every((w) => conflict(w, m) < 0) && go.every((j) => !bad(i, j))) go.push(i);
    });
    sets.push(go.map((i) => move[i]!));
  }
  for (const m of items) m.mask = 0;
  sets.forEach((s, k) => {
    for (const m of s) m.mask |= 1 << k;
    for (const w of walks) if (ok(w, s)) w.mask |= 1 << k;
  });
  // where cars only turn over a crossing, people stand once a cycle too, or the cars would never get over
  const every = (1 << sets.length) - 1;
  for (const w of walks)
    if (sets.length > 1 && w.mask === every) {
      const k = sets.findIndex((s) => s.some((m) => over(m, w.lines!)));
      if (k >= 0) w.mask &= ~(1 << k);
    }

  // the time the last one needs to be out of the way of the next
  let deep = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) deep = Math.max(deep, far[i]![j]!);
  const clear = (deep + 5) / CLEAR_MPS - SETOFF_S;
  const allRed = Math.round(2 * Math.min(ALL_RED_MAX_S, Math.max(ALL_RED_MIN_S, clear))) / 2;
  const between = AMBER_S + allRed;

  const least = sets.map(() => GREEN_MIN_S);
  // a crossing is walked in one of its stages from edge to edge
  for (const w of walks) {
    const need = START_S + Math.max(0, w.walk! / WALK_MPS - between);
    const mine = sets.map((_, k) => k).filter((k) => (w.mask >> k) & 1);
    if (!mine.length || mine.some((k) => least[k]! >= need)) continue;
    const k = mine.reduce((a, b) => (least[b]! > least[a]! ? b : a));
    least[k] = need;
  }
  const ask = sets.map((s) => Math.max(0.5, ...s.filter((m) => single(m.mask)).map((m) => m.weight)));
  const mean = Math.min(GREEN_MEAN_S, CYCLE_MOST_S / Math.max(1, sets.length) - between);
  const all = ask.reduce((a, b) => a + b, 0);
  const greens = sets.map((_, k) => Math.round(Math.max(least[k]!, (mean * sets.length * ask[k]!) / all)));
  stages.lay(c, greens, allRed);
}

const single = (mask: number): boolean => (mask & (mask - 1)) === 0;
