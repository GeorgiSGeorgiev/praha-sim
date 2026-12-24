// Where the signal heads stand (sim/lights.ts draws them): one per signalled approach on its right kerb,
// one per track and direction at the trams' stop lines, and one at each end of a signalled crossing, however
// many pieces the crossing has in the pedestrian net. One light is one head: a second one for the same
// movement beside it is left out, and heads close together share a pole (user 2026-12-24: "doubled even
// tripled traffic lights"). A head belongs to the level of the street it serves: at a stop line on a bridge
// it stands on the bridge, never on the ground or in the river under it.
import type { PedData } from './data/peds';
import type { NetworkData } from './data/network';
import type { Junctions } from './traffic/junctions';
import { linkDir } from './traffic/junctions';
import { linkPoint, type Links } from './traffic/links';
import { inCarriageway, rightKerb, stepNear, stepOff } from './traffic/carriageway';
import { ARROW_L, ARROW_R } from './traffic/movements';
import type { Signals } from './traffic/signals';
import type { RailSignals } from './transit/rail-signals';
import type { CrossingSignals } from './peds/crossing-signals';
import { zebraLines } from './peds/zebra-lines';
import { DeckPlaces } from './deck-places';
import { SWEPT_ALL, SWEPT_CAR, SWEPT_TRANSIT, type SweptPaths } from './swept';
import { WallsBetween } from './walls-between';

export const CAR = 0;
export const TRAM = 1;
export const PED = 2;
/** Heads with an arrow, on the pole of the main head: the movement has a lane and a light of its own. */
export const LEFT = 3;
export const RIGHT = 4;

/** Poles stand this far beyond the kerb line (m); tram heads this far right of the track's middle. */
const KERB_OUT_M = 0.6;
const TRAM_SIDE_M = 2.2;
/** A car pole is moved up to this far back from the stop line to stand off every carriageway (m). */
const POLE_BACK_M = 8;
/** … and up to this far further out from the kerb, off the bodies turning over the corner (m). */
const POLE_OUT_M = 3;
/** Tram and pedestrian heads move up to this far sideways / outwards to the same end (m). */
const TRAM_OFF_M = 10;
const PED_OFF_M = 6;
/** … and where there is no place that way either, the nearest free one within this (m; an island, a corner). */
const NEAR_M = 14;
/** A pole keeps this far from any carriageway's edge (m). */
const POLE_MARGIN_M = 0.3;
/** … and this far from any body passing (the pole's own half width and a little air, m). */
const BODY_MARGIN_M = 0.35;
/** … and from a retaining wall (m). */
const WALL_MARGIN_M = 0.4;
/** Off every body; where there is no such place, a lorry's tail may cut the corner over the pole. */
const TIERS = [SWEPT_ALL, SWEPT_TRANSIT | SWEPT_CAR];
/** Heads facing within this of each other (cosine: 45°) face the same way. */
export const SAME_COS = 0.7;
/** Two heads of one kind facing the same way within this far are one light (m): cars, trams, people. */
export const SAME_M = [8, 8, 4.5] as const;
/** Trams of one junction on one track stop at lines up to this far apart, by route: one head (m). */
const TRACK_ALONG_M = 30;
const TRACK_ASIDE_M = 1.8;
/** A pedestrian head this near another pole goes onto it (m). */
const SHARE_M = 2.5;

export interface Heads {
  x: number[];
  z: number[];
  /** Heading (the head faces it). */
  h: number[];
  /** Height on a deck (m), NaN on the ground (draped). */
  y: number[];
  type: number[];
  /** Car and tram heads: the link or the stop line they show; pedestrian heads: the crossing edge. */
  ref: number[];
  /** Heads with no place, by type: car, tram, pedestrian. */
  skipped: [number, number, number];
}

export interface HeadSources {
  net: NetworkData;
  L: Links;
  J: Junctions | null;
  sig: Signals;
  rail: RailSignals | null;
  xsig: CrossingSignals | null;
  peds: PedData | null;
  swept: SweptPaths;
}

export function placeHeads(src: HeadSources): Heads {
  const { net, L, J, sig, rail, xsig, peds, swept } = src;
  const out: Heads = { x: [], z: [], h: [], y: [], type: [], ref: [], skipped: [0, 0, 0] };
  const decks = new DeckPlaces(net, L, peds, sig);
  const at = new Float64Array(2);
  const pt = new Float64Array(5);
  const d = new Float64Array(2);
  let bits = SWEPT_ALL;
  /** The level the head being placed stands on: a deck's height, or NaN on the ground. */
  let level = NaN;
  /** The street the head serves (its edge) or a point of it: no retaining wall may stand between the two. */
  let edge = -1;
  let sx = 0;
  let sz = 0;
  const walls = new WallsBetween(net);
  const sameSide = (x: number, z: number): boolean => {
    if (edge >= 0) [sx, sz] = nearestOnEdge(net, edge, x, z);
    const w = WALL_MARGIN_M;
    return !walls.cross(sx, sz, x, z) && !walls.cross(x - w, z, x + w, z) && !walls.cross(x, z - w, x, z + w);
  };
  const free = (x: number, z: number): boolean =>
    !inCarriageway(net, L, x, z, POLE_MARGIN_M) &&
    !swept.hit(x, z, BODY_MARGIN_M, bits) &&
    decks.stands(x, z, level) &&
    (!Number.isNaN(level) || sameSide(x, z));
  /** at[] moved off along (ux, uz): clear of every body if it can be, else of all but lorries. */
  const off = (ux: number, uz: number, maxM: number): boolean => {
    for (bits of TIERS) if (stepOff(free, at, ux, uz, maxM)) return true;
    return false;
  };
  const near = (): boolean => {
    for (bits of TIERS) if (stepNear(free, at, NEAR_M)) return true;
    return false;
  };
  const heads = new HeadGrid(out);
  const put = (type: number, h: number, ref: number): void => {
    out.x.push(at[0]!);
    out.z.push(at[1]!);
    out.h.push(h);
    out.y.push(Number.isNaN(level) ? NaN : decks.height(at[0]!, at[1]!, level));
    out.type.push(type);
    out.ref.push(ref);
    heads.add(out.x.length - 1);
  };

  for (let l = 0; l < L.n; l++) {
    if (!L.valid[l] || sig.group[l] === 255) continue;
    // at the stop line (before the junction box), on the right kerb of its own carriageway: a pole
    // at the node itself stood in the crossing street (user 2026-12-18); still on a carriageway
    // (a slip lane, the other road's bell mouth): stepped further back along the approach
    const s0 = Math.max(0, L.length[l]! - (J ? J.stopBack[l]! : 1) - 1);
    const kerb = rightKerb(L, l) + KERB_OUT_M;
    edge = l >> 1;
    const place = (): boolean => {
      for (bits of TIERS)
        for (let back = 0; back <= POLE_BACK_M; back += 1) {
          const s = Math.max(0, s0 - back);
          for (let more = 0; more <= POLE_OUT_M; more += 1) {
            linkPoint(net, L, l, s, kerb + more, 0, pt);
            at[0] = pt[0]!;
            at[1] = pt[2]!;
            level = pt[1]!;
            if (free(at[0]!, at[1]!)) return true;
          }
          if (s === 0) break;
        }
      linkPoint(net, L, l, s0, kerb, 0, pt);
      at[0] = pt[0]!;
      at[1] = pt[2]!;
      level = pt[1]!;
      return near();
    };
    if (!place()) {
      out.skipped[CAR]++;
      continue;
    }
    linkDir(net, l, true, d);
    const face = Math.atan2(-d[1]!, -d[0]!);
    if (heads.twin(CAR, at[0]!, at[1]!, face)) continue;
    for (const type of [CAR, LEFT, RIGHT])
      if (type === CAR || sig.own[l]! & (type === LEFT ? ARROW_L : ARROW_R)) put(type, face, l);
  }

  edge = -1;
  // tram heads at the trams' own stop lines (transit/rail-signals.ts), one per track and direction
  if (rail)
    for (const i of trackLines(rail)) {
      const ux = rail.dx[i]!;
      const uz = rail.dz[i]!;
      level = rail.y[i]!;
      [sx, sz] = [rail.x[i]!, rail.z[i]!];
      // beside the track, then further right until off every carriageway (a track in the street
      // has car lanes beside it: a head 2.2 m off the rails stood in one), else on its left
      const place = (): boolean => {
        for (const side of [1, -1]) {
          at[0] = rail.x[i]! - side * uz * TRAM_SIDE_M;
          at[1] = rail.z[i]! + side * ux * TRAM_SIDE_M;
          if (off(-side * uz, side * ux, TRAM_OFF_M)) return true;
        }
        return near();
      };
      if (!place()) {
        out.skipped[TRAM]++;
        continue;
      }
      const face = Math.atan2(-uz, -ux);
      if (!heads.twin(TRAM, at[0]!, at[1]!, face)) put(TRAM, face, i);
    }

  if (xsig && peds) {
    for (const c of crossingEnds(peds.net, xsig)) {
      [sx, sz] = [c.x, c.z];
      at[0] = c.x;
      at[1] = c.z;
      level = c.y;
      // facing the people about to cross, stepped back onto the pavement if the end lies on a carriageway
      if (!off(c.ox, c.oz, PED_OFF_M) && !near()) {
        out.skipped[PED]++;
        continue;
      }
      const face = Math.atan2(c.oz, c.ox);
      if (heads.twin(PED, at[0]!, at[1]!, face)) continue;
      const pole = heads.pole(at[0]!, at[1]!, level);
      if (pole >= 0 && !walls.cross(sx, sz, out.x[pole]!, out.z[pole]!)) {
        at[0] = out.x[pole]!;
        at[1] = out.z[pole]!;
        if (heads.twin(PED, at[0]!, at[1]!, face)) continue;
      }
      put(PED, face, c.edge);
    }
  }
  return out;
}

function nearestOnEdge(net: NetworkData, e: number, x: number, z: number): [number, number] {
  let best = Infinity;
  let at: [number, number] = [x, z];
  for (let v = net.vertStart[e]!; v < net.vertStart[e + 1]! - 1; v++) {
    const [ax, az] = [net.vx[v]!, net.vz[v]!];
    const [dx, dz] = [net.vx[v + 1]! - ax, net.vz[v + 1]! - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const m = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (m < best) [best, at] = [m, [ax + t * dx, az + t * dz]];
  }
  return at;
}

interface CrossingEnd {
  x: number;
  z: number;
  y: number;
  /** Outwards, away from the street. */
  ox: number;
  oz: number;
  edge: number;
}

/** The two ends of every signalled crossing: the pieces its line has in the net are one crossing. */
function crossingEnds(net: NetworkData, xsig: CrossingSignals): CrossingEnd[] {
  const lit = new Set<number>(xsig.list);
  const out: CrossingEnd[] = [];
  for (const z of zebraLines(net)) {
    // the pieces in order along the line; the signalled one nearest to each end gives its head the light
    const on = z.edges.filter((e) => lit.has(e));
    if (!on.length || !z.pieces.length) continue;
    const a = z.pieces[0]!;
    const b = z.pieces[z.pieces.length - 1]!;
    for (const [x, zz, y, tx, tz] of [
      [a.ax, a.az, a.ya, a.bx, a.bz],
      [b.bx, b.bz, b.yb, b.ax, b.az],
    ] as const) {
      const len = Math.hypot(x - tx, zz - tz) || 1;
      let edge = on[0]!;
      let best = Infinity;
      for (const e of on)
        for (const v of [net.vertStart[e]!, net.vertStart[e + 1]! - 1]) {
          const q = Math.hypot(net.vx[v]! - x, net.vz[v]! - zz);
          if (q < best) [best, edge] = [q, e];
        }
      out.push({ x, z: zz, y, ox: (x - tx) / len, oz: (zz - tz) / len, edge });
    }
  }
  return out;
}

/** One stop line per junction, track and direction: the routes on a track stop a little apart. */
function trackLines(rail: RailSignals): number[] {
  const byCtrl = new Map<number, number[]>();
  for (let i = 0; i < rail.x.length; i++) {
    const list = byCtrl.get(rail.ctrl[i]!);
    if (list) list.push(i);
    else byCtrl.set(rail.ctrl[i]!, [i]);
  }
  const out: number[] = [];
  for (const list of byCtrl.values()) {
    const kept: number[] = [];
    // the light for going straight on before a left arrow's, then the line met first
    list.sort((a, b) => rail.grp[a]! - rail.grp[b]! || a - b);
    for (const i of list) {
      const same = kept.some((k) => {
        const dx = rail.x[i]! - rail.x[k]!;
        const dz = rail.z[i]! - rail.z[k]!;
        const along = dx * rail.dx[k]! + dz * rail.dz[k]!;
        const aside = -dx * rail.dz[k]! + dz * rail.dx[k]!;
        const turn = rail.dx[i]! * rail.dx[k]! + rail.dz[i]! * rail.dz[k]!;
        return turn > 0.85 && Math.abs(aside) < TRACK_ASIDE_M && Math.abs(along) < TRACK_ALONG_M;
      });
      if (!same) kept.push(i);
    }
    out.push(...kept);
  }
  return out;
}

const CELL_M = 10;
/** The heads placed so far, by place. */
class HeadGrid {
  private readonly cells = new Map<number, number[]>();
  constructor(private readonly heads: Heads) {}

  private static key(c: number, r: number): number {
    return (c + 32768) * 65536 + (r + 32768);
  }

  add(i: number): void {
    const k = HeadGrid.key(Math.floor(this.heads.x[i]! / CELL_M), Math.floor(this.heads.z[i]! / CELL_M));
    const list = this.cells.get(k);
    if (list) list.push(i);
    else this.cells.set(k, [i]);
  }

  private nearest(x: number, z: number, maxM: number, ok: (i: number) => boolean): number {
    const c = Math.floor(x / CELL_M);
    const r = Math.floor(z / CELL_M);
    let best = maxM;
    let hit = -1;
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++)
        for (const i of this.cells.get(HeadGrid.key(c + dc, r + dr)) ?? []) {
          const m = Math.hypot(this.heads.x[i]! - x, this.heads.z[i]! - z);
          if (m < best && ok(i)) [best, hit] = [m, i];
        }
    return hit;
  }

  /** Does a head of this kind facing the same way stand here already? */
  twin(type: number, x: number, z: number, face: number): boolean {
    const H = this.heads;
    return (
      this.nearest(x, z, SAME_M[type]!, (i) => H.type[i] === type && Math.cos(H.h[i]! - face) > SAME_COS) >= 0
    );
  }

  /** A pole near enough for a pedestrian head to go onto, on the same level; not a tram's. */
  pole(x: number, z: number, level: number): number {
    const H = this.heads;
    return this.nearest(
      x,
      z,
      SHARE_M,
      (i) =>
        H.type[i] !== TRAM && (Number.isNaN(level) ? Number.isNaN(H.y[i]!) : Math.abs(H.y[i]! - level) < 1),
    );
  }
}
