// Crowded junctions from random seeds (M9 round 1): a handful of vehicles of all kinds comes to one junction from every
// side, bound every way, while its exits are blocked for a while, so that they come to stand in each other's way.
// Bodies are watched by the check of the tests (tests/lib/overlaps.ts), not by the driving code.
import { Rng } from '../../../src/core/rng';
import { KIND } from '../../../src/sim/kinds';
import { halfLen, halfWid } from '../../../src/sim/traffic/drive-plan';
import { LANE_W } from '../../../src/sim/traffic/link-geometry';
import { OverlapCheck } from '../../lib/overlaps';
import { townsfolk, type Folk } from './townsfolk';
import { town, X, Z, type Town } from './town';

const WAYS = [[-1, 0], [0, 1], [1, 0], [0, -1]] as const; // prettier-ignore
const KINDS = [KIND.car, KIND.car, KIND.car, KIND.van, KIND.taxi, KIND.truck, KIND.truck18, KIND.car];

export interface Crowd {
  t: Town;
  /** Seconds until all were through; the most asked for when they never were. */
  secs: number;
  over: boolean;
  /** The longest any of them stood after the exits were open again (s). */
  stood: number;
  /** The deepest two bodies reached into each other (m), and which. */
  deep: number;
  pair: string;
  bad: string;
  /** The deepest a person was in a vehicle that moved or stood (m), and the longest one stood waiting (s). */
  person: number;
  waited: number;
  /** The longest a vehicle stood with a corner on the pavement (s), the deepest one was on it (m), and who. */
  kerbT: number;
  kerbM: number;
  kerbNote: string;
}

/** The kerbs of a corner are round, of this radius (m). */
const CORNER_R = 6;
/** How far (x, z) from the junction's middle lies on the pavement at a corner (m), streets `half` wide each side. */
export function onCorner(x: number, z: number, half: number): number {
  const [a, b] = [Math.abs(x) - half, Math.abs(z) - half];
  if (a <= 0 || b <= 0) return 0;
  if (a >= CORNER_R || b >= CORNER_R) return Math.min(a, b);
  return Math.max(0, CORNER_R - Math.hypot(CORNER_R - a, CORNER_R - b));
}

export interface CrowdSpec {
  /** People about to cross. */
  people?: number;
  seed: number;
  lanes?: number;
  lights?: boolean;
  narrow?: boolean;
  /** Vehicles on each street, at most. */
  each?: number;
  /** The exits are blocked until then (s). */
  shut?: number;
  /** ... and it lasts at most so long (s). */
  most?: number;
  watch?: (t: Town, secs: number, folk: Folk | null) => void;
}

export function crowd(o: CrowdSpec): Crowd {
  const rng = new Rng(o.seed * 7919 + 13);
  const lanes = o.lanes ?? 1;
  const t = town(o.narrow, lanes, o.lights);
  const { V, w } = t;
  const shut = o.shut ?? 0;
  const stops: number[] = [];
  WAYS.forEach(([dx, dz], k) => {
    for (let lane = 0; lane < lanes; lane++) {
      let s = 250 - t.sys['junctions']!.stopBack[t.link(dx, dz)]! - rng.next() * 14;
      const n = Math.floor(rng.next() * ((o.each ?? 3) + 1));
      for (let q = 0; q < n; q++) {
        const to = WAYS[(k + 1 + Math.floor(rng.next() * 3)) % 4]!;
        const i = t.add(
          t.link(dx, dz),
          s,
          t.link(to[0], to[1], true),
          KINDS[Math.floor(rng.next() * KINDS.length)],
          lane,
        );
        s -= V.len[i]! + 2 + rng.next() * 6;
      }
      // a queue ends just past the junction
      // (not where the street is one lane wide for both ways: it would stand among those who come)
      if (shut > 0 && rng.next() < 0.7 && !(o.narrow && dx === 1)) {
        const i = t.add(t.link(dx, dz, true), 9 + rng.next() * 12, -1, KIND.car, lane);
        V.hold[i] = V.s[i]!;
        stops.push(i);
      }
    }
  });
  const folk = o.people ? townsfolk(t, lanes, o.lights) : null;
  for (let q = 0; folk && q < o.people!; q++)
    folk.add(Math.floor(rng.next() * 4), 1 + rng.next() * 25, rng.next() - 0.5, rng.next() < 0.5);
  const check = new OverlapCheck();
  const box = [X - 120, Z - 120, X + 120, Z + 120] as const;
  const seen: Crowd = {
    t,
    secs: 0,
    over: false,
    stood: 0,
    deep: 0,
    pair: '',
    bad: '',
    person: 0,
    waited: 0,
    kerbT: 0,
    kerbM: 0,
    kerbNote: '',
  };
  const up = new Map<number, number>();
  const still = new Map<number, number>();
  const most = o.most ?? 180;
  const gone = (i: number, id: number): boolean => {
    if (!V.alive[i] || w.agents.id[V.slot[i]!] !== id) return true;
    const p = V.slot[i]! * 4;
    return (
      Math.max(Math.abs(w.agents.pos[p]! - X), Math.abs(w.agents.pos[p + 2]! - Z)) > 60 &&
      t.L.from[V.link[i]!] !== undefined &&
      out(t, i)
    );
  };
  let k = 0;
  t.until(() => {
    const secs = k++ / 10;
    if (secs >= shut) while (stops.length) V.hold[stops.pop()!] = Infinity;
    o.watch?.(t, secs, folk);
    const A = w.agents;
    const f = k > 1 ? check.find(A, box, (s) => s, 0.05) : { vehicles: [], people: [] };
    for (const p of f.people) seen.person = Math.max(seen.person, p.depth);
    if (folk)
      for (const i of folk.who)
        seen.waited = Math.max(seen.waited, folk.sys.P!.alive[i] ? folk.sys.P!.waitT[i]! : 0);
    for (const p of f.vehicles)
      if (p.depth > seen.deep) {
        seen.deep = p.depth;
        seen.pair = `${secs}s ${A.id[p.a]}(${A.kind[p.a]}) ${A.id[p.b]}(${A.kind[p.b]}) ${A.pos[p.a * 4]!.toFixed(1)},${A.pos[p.a * 4 + 2]!.toFixed(1)}`;
      }
    let all = true;
    for (const m of t.mine) {
      if (gone(m.i, m.id)) continue;
      all = false;
      const p = V.slot[m.i]! * 4;
      if (Math.max(Math.abs(A.pos[p]! - X), Math.abs(A.pos[p + 2]! - Z)) > 60) continue;
      let deep = 0;
      const [c, n] = [Math.cos(A.pos[p + 3]!), Math.sin(A.pos[p + 3]!)];
      const [hl, hw] = [halfLen(V, m.i), halfWid(V, m.i)];
      for (const [a, b] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ] as const)
        // prettier-ignore
        deep = Math.max(
          deep,
          onCorner(A.pos[p]! - X + a * hl * c - b * hw * n, A.pos[p + 2]! - Z + a * hl * n + b * hw * c, lanes * LANE_W),
        );
      seen.kerbM = Math.max(seen.kerbM, deep);
      const u = deep > 0.4 && A.vel[V.slot[m.i]!]! < 0.2 ? (up.get(m.id) ?? 0) + 0.1 : 0;
      up.set(m.id, u);
      if (u > seen.kerbT) {
        seen.kerbT = u;
        seen.kerbNote = `${m.id}(${V.kind[m.i]}) ${deep.toFixed(1)}m ${secs}s man${V.man[m.i]} by${V.whySlot[m.i]}`;
      }
      const v = secs > shut && A.vel[V.slot[m.i]!]! < 0.2 ? (still.get(m.id) ?? 0) + 0.1 : 0;
      still.set(m.id, v);
      seen.stood = Math.max(seen.stood, v);
    }
    seen.secs = secs;
    return (seen.over = all && secs >= shut);
  }, most);
  seen.bad = t.bad();
  return seen;
}

/** Vehicle i drives away from the junction. */
function out(t: Town, i: number): boolean {
  const P = t.w.agents.pos;
  const o = t.V.slot[i]! * 4;
  return (P[o]! - X) * Math.cos(P[o + 3]!) + (P[o + 2]! - Z) * Math.sin(P[o + 3]!) > 0;
}
