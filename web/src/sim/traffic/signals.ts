// Fixed-time traffic signals (ARCHITECTURE §8: fixed-time signals). OSM tags the lights where they
// stand: in Prague mostly one node on each approach's stop line, a few metres before the junction,
// not the junction node itself. Every signal node belongs to a controller: the junction cluster of
// the nearest junction node within CONTROLLER_M. A controller runs a program of stages (signal-program.ts),
// worked out from the ways of its cars, trams and people; each has its own offset (from its id), so there is
// no false green wave. Every arm of a signalled junction gets the light, tagged or not (signal-plan.ts).
import { NODE_SIGNAL, type NetworkData } from '../data/network';
import type { Links } from './links';
import { AMBER, GREEN, RED, SignalStages } from './signal-stages';
import { ARROW_L, ARROW_R, Movements } from './movements';
import { Junctions, TURN_BACK, TURN_LEFT, TURN_RIGHT } from './junctions';
import { TurnPath } from './path';
import { LEFT, MAIN, RIGHT, way, waysOf, type Way } from './signal-paths';
import { CAR, conflict, type Item, over, program, TRAM, WALK } from './signal-program';
import { loneCrossings, mergeControllers } from './signal-merge';
import { addUnmarked, approach } from './signal-plan';

/** nearby() looks this far (m); a controller's radius is capped at RADIUS_MAX_M. */
const NEAR_M = 60;
const RADIUS_MIN_M = 6;
const RADIUS_MAX_M = 30;
/** Controller lookup grid: GRID × GRID cells of CELL_M (wrapping, so any extent works). */
const GRID = 64;
const CELL_M = 80;
const GRID_MASK = GRID - 1; // GRID is a power of two: & wraps negative cells as the modulo did
function bucket(c: number, r: number): number {
  return (c & GRID_MASK) * GRID + (r & GRID_MASK);
}
function cell(x: number, z: number): number {
  return bucket(Math.floor(x / CELL_M), Math.floor(z / CELL_M));
}
/** A signal node farther than this from its controller's centre is on one approach (m). */
const LEAVING_M = 4;
/** A signal node this close to a junction node is one of that junction's lights (m). */
const CONTROLLER_M = 35;

/** Offsets are spread over this many seconds. */
const OFFSET_S = 80;
/** Tram ways whose ends lie this near each other are one (m). */
const ONE_TRACK_M = 3;
/** `group` of a link with no light, and of one inside a signalled junction: who is on it has had its green. */
export const NO_LIGHT = 255;
export const INSIDE = 254;

export { AMBER, GREEN, RED };

/** Controller power (M6 outage, events/outage.ts): lit, dark, or directed by a police officer. */
export const POWER_ON = 0;
export const POWER_DARK = 1;
export const POWER_OFFICER = 2;
/** An officer runs longer phases than the lights (estimate): the cycle at this rate, 80 s → 133 s. */
const OFFICER_RATE = 0.6;

/** What the signals need of the junctions (traffic/junctions.ts). */
export interface JunctionNodes {
  isJunction: Uint8Array;
  cluster: Int32Array;
}

export class Signals {
  /** Per link: 0 when it ends at a light, INSIDE or NO_LIGHT. */
  readonly group: Uint8Array;
  /** Per node: its controller (a node index, the junction cluster root), or -1 without a signal. */
  readonly ctrl: Int32Array;
  /** Per controller node: cycle offset (s). */
  private readonly offset: Float32Array;
  /** Per controller node: its stages (signal-stages.ts). */
  readonly stages: SignalStages;
  /** Per link: ARROW_L / ARROW_R where that movement has a lane and a light (arrow) of its own. */
  readonly own: Uint8Array;
  /** Who has a light: cars per approach and light, tracks, crossings; and per link 3 of them (MAIN, LEFT, RIGHT). */
  readonly items: Item[] = [];
  private readonly linkItem: Int32Array;
  private readonly byCtrl = new Map<number, number[]>();
  private readonly apprL: number[];
  /** Counts up whenever programs change. */
  rev = 0;
  /** The stop lines and lanes lie where they stay (traffic/index.ts): crossings may be laid. */
  settled = false;
  readonly J: Junctions;
  readonly M: Movements;
  readonly path: TurnPath;
  /** Controllers: node ids and centres (the mean of their signal nodes), in a grid for lookups. */
  readonly ctrlList: Int32Array;
  readonly ctrlX: Float32Array;
  readonly ctrlZ: Float32Array;
  /** Per controller (as ctrlList): the radius of its junction (m, its farthest node from the centre). */
  readonly ctrlR: Float32Array;
  private readonly gridStart: Int32Array;
  private readonly gridList: Int32Array;
  /** Approaches that got the junction's light without a signal node of their own (addUnmarked). */
  added: Int32Array<ArrayBufferLike> = new Int32Array(0);
  /** Agent time (s) of the traffic system, which drives the cycles (set each traffic tick). */
  t = 0;
  /** Per controller node: POWER_ON, POWER_DARK (no lights: priority rules) or POWER_OFFICER. */
  readonly power: Uint8Array;
  /** Controllers not POWER_ON (0: the lights everywhere, no lookups in the hot path). */
  unpowered = 0;

  /** A tram track lies within r m of (x, z), once the tracks are known (traffic/index.ts); `groundRev` counts that. */
  nearTrack: ((x: number, z: number, r: number) => boolean) | null = null;
  /** The shift that takes a point off a track running along heading h (keep-clear.ts besideTrack). */
  besideTrack: ((x: number, z: number, h: number, r: number, out: Float64Array) => boolean) | null = null;
  groundRev = 0;

  constructor(
    readonly net: NetworkData,
    readonly links: Links,
    junc?: Junctions,
    moves?: Movements,
    path?: TurnPath,
  ) {
    this.J = junc ?? new Junctions(net, links);
    this.M = moves ?? new Movements(net, links, this.J);
    this.path = path ?? new TurnPath(net, links, this.J);
    const N = net.nodeX.length;
    this.group = new Uint8Array(links.n).fill(NO_LIGHT);
    this.ctrl = new Int32Array(N).fill(-1);
    this.power = new Uint8Array(N);
    this.offset = new Float32Array(N);
    const juncs: number[] = [];
    /** Per signal node: the junction cluster it was matched to (-1 none). */
    const matched = new Int32Array(N).fill(-1);
    if (junc) for (let n = 0; n < N; n++) if (junc.isJunction[n]) juncs.push(n);
    for (let node = 0; node < N; node++) {
      if (!(net.nodeFlags[node]! & NODE_SIGNAL)) continue;
      let c = node;
      if (junc) {
        let best = CONTROLLER_M * CONTROLLER_M;
        for (const j of juncs) {
          const dx = net.nodeX[j]! - net.nodeX[node]!;
          const dz = net.nodeZ[j]! - net.nodeZ[node]!;
          const d = dx * dx + dz * dz;
          if (d < best) {
            best = d;
            c = junc.cluster[j]!;
            matched[node] = c;
          }
        }
      }
      this.ctrl[node] = c;
    }
    if (junc) loneCrossings(net, links, junc, this.ctrl, matched);
    for (let node = 0; node < N; node++) {
      const c = this.ctrl[node]!;
      if (c >= 0) this.offset[c] = (Math.imul(net.nodeId[c]!, 2654435761) >>> 0) % OFFSET_S;
    }
    mergeControllers(net, links, this.ctrl, matched, junc);
    // controller centres: the mean of their signal nodes
    const sx = new Float64Array(N);
    const sz = new Float64Array(N);
    const cnt = new Int32Array(N);
    for (let node = 0; node < N; node++) {
      const c = this.ctrl[node]!;
      if (c < 0) continue;
      sx[c] = sx[c]! + net.nodeX[node]!;
      sz[c] = sz[c]! + net.nodeZ[node]!;
      cnt[c] = cnt[c]! + 1;
    }
    const list: number[] = [];
    for (let c = 0; c < N; c++) if (cnt[c]) list.push(c);
    this.ctrlList = Int32Array.from(list);
    this.ctrlX = Float32Array.from(list, (c) => sx[c]! / cnt[c]!);
    this.ctrlZ = Float32Array.from(list, (c) => sz[c]! / cnt[c]!);
    // the approaches each controller governs (a light applies to traffic towards the junction, not to
    // traffic leaving it: OSM tags one node for both ways, and cars that crossed on green stopped at
    // the exit and blocked the junction)
    const apprL: number[] = [];
    for (let node = 0; node < N; node++) {
      const c = this.ctrl[node]!;
      if (c < 0) continue;
      for (let k = links.inStart[node]!; k < links.inStart[node + 1]!; k++) {
        const l = links.inList[k]!;
        const [dx, dz] = approach(net, l);
        const tx = sx[c]! / cnt[c]! - net.nodeX[node]!;
        const tz = sz[c]! / cnt[c]! - net.nodeZ[node]!;
        const away = Math.hypot(tx, tz);
        if (away > LEAVING_M && dx * tx + dz * tz < -0.3 * away) continue;
        apprL.push(l);
      }
    }
    if (junc) this.added = addUnmarked(links, junc, this.ctrl, matched, apprL);
    this.apprL = apprL;
    this.own = new Uint8Array(links.n);
    this.linkItem = new Int32Array(3 * links.n).fill(-1);
    this.stages = new SignalStages(N);
    this.trace();
    // each controller's radius: its farthest signal or joined junction node from its centre
    const idx = new Int32Array(N).fill(-1);
    for (let k = 0; k < list.length; k++) idx[list[k]!] = k;
    this.ctrlR = new Float32Array(list.length).fill(RADIUS_MIN_M);
    for (let node = 0; node < N; node++) {
      const k = this.ctrl[node]! >= 0 ? idx[this.ctrl[node]!]! : -1;
      if (k < 0) continue;
      const r = Math.hypot(net.nodeX[node]! - this.ctrlX[k]!, net.nodeZ[node]! - this.ctrlZ[k]!);
      this.ctrlR[k] = Math.min(RADIUS_MAX_M, Math.max(this.ctrlR[k]!, r));
    }
    this.gridStart = new Int32Array(GRID * GRID + 1);
    for (let k = 0; k < list.length; k++) this.gridStart[cell(this.ctrlX[k]!, this.ctrlZ[k]!) + 1]!++;
    for (let g = 0; g < GRID * GRID; g++) this.gridStart[g + 1]! += this.gridStart[g]!;
    const fill = this.gridStart.slice(0, GRID * GRID);
    this.gridList = new Int32Array(list.length);
    for (let k = 0; k < list.length; k++) this.gridList[fill[cell(this.ctrlX[k]!, this.ctrlZ[k]!)]!++] = k;
  }

  /** The ways of the cars, and every program anew (again once the lanes have moved for trams and zebras). */
  trace(): void {
    const { net, links: L, J, M, path, apprL, linkItem } = this;
    const others = this.items.filter((i) => i.type !== CAR);
    const at = new Map(others.map((o) => [this.items.indexOf(o), o]));
    for (const l of apprL) this.group[l] = 0;
    const inner = new Set<number>();
    const ways = apprL.map((l) => waysOf(net, L, J, M, path, this.ctrl, l, (m) => inner.add(m)));
    for (const m of inner) this.group[m] = INSIDE;
    let k = 0;
    const put = (item: Item): number => {
      while (at.has(k)) k++;
      this.items[k] = item;
      return k++;
    };
    linkItem.fill(-1);
    apprL.forEach((l, q) => {
      if (this.group[l] === INSIDE) return;
      const lanes = 1 + 0.25 * (L.lanes[l]! - 1);
      const weight = (L.cls[l]! <= 3 ? 1.5 : L.cls[l]! <= 5 ? 1.1 : 0.8) * lanes;
      const c = this.ctrl[L.to[l]!]!;
      for (const g of [MAIN, LEFT, RIGHT]) {
        if (!ways[q]![g]!.length) continue;
        const w = g === MAIN ? weight : 0.7 * weight;
        linkItem[3 * l + g] = put({ c, type: CAR, ways: ways[q]![g]!, from: l, weight: w, mask: 0 });
      }
    });
    this.byCtrl.clear();
    this.items.forEach((i, n) => this.join(i.c, n));
    this.lay(this.ctrlList);
  }

  private join(c: number, n: number): void {
    const list = this.byCtrl.get(c);
    if (list) list.push(n);
    else this.byCtrl.set(c, [n]);
  }

  /** Works out the programs of these controllers. */
  private lay(ctrls: Iterable<number>): void {
    this.rev++;
    for (const c of ctrls) {
      const own = (this.byCtrl.get(c) ?? []).map((n) => this.items[n]!);
      program(this.stages, c, own);
      for (const i of own) {
        if (i.type !== CAR) continue;
        // (an arrow only where it shows something else than the light beside it)
        const o = 3 * i.from;
        const main = this.linkItem[o + MAIN]!;
        const differs = (g: number): boolean =>
          this.linkItem[o + g]! >= 0 &&
          (main < 0 || this.items[this.linkItem[o + g]!]!.mask !== this.items[main]!.mask);
        this.own[i.from] = (differs(LEFT) ? ARROW_L : 0) | (differs(RIGHT) ? ARROW_R : 0);
      }
    }
  }

  /** The tracks through the junctions: controller and points (x, z, heading) each; the item of each. */
  addTrams(list: readonly { c: number; p: readonly number[] }[]): Int32Array {
    const out = new Int32Array(list.length);
    const near = (a: Way, b: Way, at: number, bt: number): boolean =>
      Math.hypot(a.p[at]! - b.p[bt]!, a.p[at + 1]! - b.p[bt + 1]!) < ONE_TRACK_M;
    const dirty = new Set<number>();
    list.forEach(({ c, p }, q) => {
      const w = way(p, p.length / 3, -1, -1);
      const same = (this.byCtrl.get(c) ?? []).find((n) => {
        const i = this.items[n]!;
        return (
          i.type === TRAM &&
          near(i.ways[0]!, w, 0, 0) &&
          near(i.ways[0]!, w, i.ways[0]!.p.length - 3, p.length - 3)
        );
      });
      out[q] = same ?? this.add({ c, type: TRAM, ways: [w], from: -1, weight: 0.6, mask: 0 });
      dirty.add(c);
    });
    this.lay(dirty);
    return out;
  }

  /** The crossings for people: controller, lines (ax, az, bx, bz) and metres walked in one go; the item of each. */
  addWalks(list: readonly { c: number; lines: readonly (readonly number[])[]; walk: number }[]): Int32Array {
    const out = Int32Array.from(list, ({ c, lines, walk }) =>
      this.add({ c, type: WALK, ways: [], from: -1, weight: 0, lines, walk, mask: 0 }),
    );
    this.lay(new Set(list.map((i) => i.c)));
    return out;
  }

  /** Whether any car or tram of controller c goes over a crossing with these lines. */
  goOver(c: number, lines: readonly (readonly number[])[]): boolean {
    return (this.byCtrl.get(c) ?? []).some((n) => over(this.items[n]!, lines));
  }

  private add(i: Item): number {
    const n = this.items.push(i) - 1;
    this.join(i.c, n);
    return n;
  }

  /** Controllers (indices into ctrlList) whose centres lie within NEAR_M of (x, z), appended to out. */
  nearby(x: number, z: number, out: number[]): void {
    const c0 = Math.floor((x - NEAR_M) / CELL_M);
    const c1 = Math.floor((x + NEAR_M) / CELL_M);
    const r0 = Math.floor((z - NEAR_M) / CELL_M);
    const r1 = Math.floor((z + NEAR_M) / CELL_M);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const g = bucket(c, r);
        for (let k = this.gridStart[g]!; k < this.gridStart[g + 1]!; k++) {
          const q = this.gridList[k]!;
          if (Math.hypot(this.ctrlX[q]! - x, this.ctrlZ[q]! - z) < NEAR_M) out.push(q);
        }
      }
  }

  /**
   * Tools (`simQuery('signals')`): pairs that go in one stage though they meet, and who never goes, as
   * [x, z, item, item]; how many controllers have how many stages; approaches without a tagged light.
   */
  audit(): { cross: number[][]; never: number[][]; controllers: number; stages: number[]; added: number[] } {
    const [cross, never, stages]: [number[][], number[][], number[]] = [[], [], []];
    this.ctrlList.forEach((c, k) => {
      const at = [Math.round(this.ctrlX[k]!), Math.round(this.ctrlZ[k]!)];
      const own = this.byCtrl.get(c) ?? [];
      const n = this.stages.count[c]!;
      stages[n] = (stages[n] ?? 0) + 1;
      own.forEach((a, i) => {
        if (n && !this.items[a]!.mask) never.push([...at, a, a]);
        for (const b of own.slice(i + 1))
          if (this.items[a]!.mask & this.items[b]!.mask && conflict(this.items[a]!, this.items[b]!) >= 0)
            cross.push([...at, a, b]);
      });
    });
    return { cross, never, controllers: this.ctrlList.length, stages, added: Array.from(this.added) };
  }

  /** Second of controller c's cycle at agent time t. */
  cycleAt(c: number, t: number): number {
    return (
      ((this.unpowered && this.power[c] === POWER_OFFICER ? t * OFFICER_RATE : t) + this.offset[c]!) %
      this.stages.cycle[c]!
    );
  }

  /** GREEN, AMBER or RED for item n at agent time t (s). */
  phase(n: number, t: number): number {
    const i = this.items[n]!;
    return this.stages.state(i.c, i.mask, this.cycleAt(i.c, t));
  }

  /** Seconds of green item n has left at agent time t (0: none). */
  left(n: number, t: number): number {
    const i = this.items[n]!;
    return this.stages.left(i.c, i.mask, this.cycleAt(i.c, t));
  }

  /** The item vehicles on link l making movement `turn` (TURN_*) obey, or -1. */
  itemOf(l: number, turn: number): number {
    const o = 3 * l;
    const g = turn === TURN_LEFT || turn === TURN_BACK ? LEFT : turn === TURN_RIGHT ? RIGHT : MAIN;
    const own = this.linkItem[o + g]!;
    if (own >= 0) return own;
    // (no way of its own: with the others)
    const main = this.linkItem[o + MAIN]!;
    return main >= 0 ? main : Math.max(this.linkItem[o + LEFT]!, this.linkItem[o + RIGHT]!);
  }

  /** GREEN, AMBER or RED for a vehicle on link l making `turn` at its end node at agent time t (s). */
  state(l: number, t: number, turn = 0): number {
    if (this.group[l]! >= INSIDE) return GREEN;
    const n = this.itemOf(l, turn);
    return n < 0 ? GREEN : this.phase(n, t);
  }

  /** Whether link l ends at a working light (signalled and not dark): else the priority rules apply. */
  on(links: Links, l: number): boolean {
    if (this.group[l] === NO_LIGHT) return false;
    return !this.unpowered || this.power[this.ctrl[links.to[l]!]!] !== POWER_DARK;
  }

  /** Sets controller c's power (an outage, an officer); returns whether it changed. */
  setPower(c: number, p: number): boolean {
    const was = this.power[c]!;
    if (was === p) return false;
    this.power[c] = p;
    this.unpowered += (p !== POWER_ON ? 1 : 0) - (was !== POWER_ON ? 1 : 0);
    return true;
  }
}
