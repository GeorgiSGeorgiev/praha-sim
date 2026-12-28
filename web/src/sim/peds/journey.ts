// What the simulation knows of one person on the street (M8 part 8): what they do now, where they are going
// and the very way they will walk there (routes.ts), and whether a vehicle has made them step aside.
import type { PedData } from '../data/peds';
import { linkPoint, type Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { ARCH, POSE } from './archetypes';
import { ROLE } from './gather';
import type { PedSpots } from './spots';
import type { Walkers } from './walkers';

export type Doing = 'walk' | 'cross' | 'stand' | 'sit' | 'photo' | 'ride';

export interface Journey {
  id: number;
  arch: number;
  /** At an event (ROLE): 0 none. */
  role: number;
  x: number;
  z: number;
  bornX: number;
  bornZ: number;
  doing: Doing;
  /** Where they are going: the kind of place (SPOT; 0 a street) and its point. None: a cyclist, or staying. */
  goal: { kind: number; x: number; z: number } | null;
  /** The way there from where they are, x, y (0: on the ground) and z of its points (m), and its length. */
  way: number[];
  metres: number;
  /** Seconds at this crossing; seconds since a vehicle last had them step aside (-1: none has). */
  waited: number;
  asideAgo: number;
}

/** Points along a link are taken this far apart (m). */
const STEP_M = 6;

export function journeyOf(
  w: SimWorld,
  id: number,
  P: Walkers,
  d: PedData,
  L: Links,
  spots: PedSpots,
  sideOf: (link: number, sign: number) => number,
): Journey | null {
  let i = -1;
  for (let k = 0; k < P.n && i < 0; k++) if (P.alive[k] && w.agents.id[P.slot[k]!] === id) i = k;
  if (i < 0) return null;
  const slot = P.slot[i]!;
  const [x, z] = [w.agents.pos[slot * 4]!, w.agents.pos[slot * 4 + 2]!];
  const bike = P.arch[i] === ARCH.cyclist;
  const stays = P.timer[i]! > 0;
  const nudge = w.agents.nudge[slot]!;
  const out: Journey = {
    id,
    arch: P.arch[i]!,
    role: P.role[i]!,
    x,
    z,
    bornX: P.bornX[i]!,
    bornZ: P.bornZ[i]!,
    doing: bike
      ? 'ride'
      : P.pose[i] === POSE.sit
        ? 'sit'
        : P.pose[i] === POSE.photo
          ? 'photo'
          : stays
            ? 'stand'
            : P.waitT[i]! > 0
              ? 'cross'
              : 'walk',
    goal: null,
    way: [],
    metres: 0,
    waited: stays ? 0 : P.waitT[i]!,
    asideAgo: P.room[i] === 1 ? 0 : nudge > 0 ? (w.tick - nudge) / 10 : -1,
  };
  if (bike || stays || P.goalEdge[i]! < 0 || P.role[i] === ROLE.officer) return out;
  walk(out, P, i, d, L, spots.routes?.ahead(P, i, id) ?? [], w, sideOf);
  return out;
}

/** The goal and the points of the way: the rest of the link they are on, the links ahead, the last to the goal. */
function walk(
  out: Journey,
  P: Walkers,
  i: number,
  d: PedData,
  L: Links,
  ahead: number[],
  w: SimWorld,
  sideOf: (link: number, sign: number) => number,
): void {
  const goal = P.goalEdge[i]!;
  const pt = new Float64Array(4);
  const way = [out.x, w.agents.pos[P.slot[i]! * 4 + 1]! || 0, out.z]; // (NaN: on the ground)
  const all = [P.link[i]!, ...ahead];
  // (the way ends on the goal's street; where none leads there, at its nearest point)
  for (let k = 0; k < all.length; k++) {
    const l = all[k]!;
    const e = l >> 1;
    const len = L.length[l]!;
    // (the side of the street nearest where the last one ended, as people take it: state.ts nearSide)
    let sign = P.sign[i]!;
    if (k && d.side[e]) {
      let best = Infinity;
      for (const s of [1, -1]) {
        linkPoint(d.net, L, l, 0, d.side[e]! * s, 0, pt);
        const far = Math.hypot(pt[0]! - way[way.length - 3]!, pt[2]! - way[way.length - 1]!);
        if (far < best) [best, sign] = [far, s];
      }
      sign = sideOf(l, sign);
    }
    const from = k ? 0 : Math.min(P.s[i]!, len);
    const to = k === all.length - 1 && e === goal ? (l & 1 ? len - P.goalS[i]! : P.goalS[i]!) : len;
    const n = Math.max(1, Math.ceil(Math.abs(to - from) / STEP_M));
    for (let q = 1; q <= n; q++) {
      linkPoint(d.net, L, l, from + ((to - from) * q) / n, d.side[e]! * sign, 0, pt);
      way.push(pt[0]!, Number.isNaN(pt[1]!) ? 0 : pt[1]!, pt[2]!);
    }
    out.metres += Math.abs(to - from);
  }
  const spot = P.goalSpot[i]!;
  const reached = all[all.length - 1]! >> 1 === goal;
  const at = spot >= 0 && reached;
  out.goal = {
    kind: at ? d.spotKind[spot]! : 0,
    x: at ? d.spotX[spot]! : way[way.length - 3]!,
    z: at ? d.spotZ[spot]! : way[way.length - 1]!,
  };
  out.way = way.map((v) => Math.round(v * 10) / 10);
}
