// Fixed-time traffic signals (ARCHITECTURE §8: fixed-time signals). OSM tags the lights where they
// stand: in Prague mostly one node on each approach's stop line, a few metres before the junction,
// not the junction node itself. Every signal node belongs to a controller: the junction cluster of
// the nearest junction node within CONTROLLER_M (since 2026-12-03; before, each approach node ran its
// own cycle from its own offset, so crossing approaches of one junction could be green together and
// the junction reservations deadlocked). A controller splits its approaches into phase groups by
// axis (signal-plan.ts: two, or three at a skewed junction); the groups take turns on an 80 s cycle
// with amber and all-red (signal-stages.ts: left-arrow stages too), and each controller has its own offset (from its id), so there is no false
// green wave. Every arm of a signalled junction gets the light, tagged or not (signal-plan.ts).
import { NODE_SIGNAL, type NetworkData } from '../data/network';
import { linkPoint, type Links } from './links';
import { AMBER, CYCLE_S, GREEN, LEFT0, RED, RIGHT0, SignalStages } from './signal-stages';
import { ARROW_L, ARROW_R, ARROW_S, type Movements } from './movements';
import { TURN_BACK, TURN_LEFT, TURN_RIGHT } from './junctions';
import { addUnmarked, approach, phaseAxes } from './signal-plan';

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
/** Controllers whose centres are this close are one junction's (m). */
const MERGE_M = 30;

export { AMBER, CYCLE_S, GREEN, RED };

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
  /** Per link: phase group at its end node (0 A, 1 B, 2 C), or 255 when the end node has no signal. */
  readonly group: Uint8Array;
  /** Per node: its controller (a node index, the junction cluster root), or -1 without a signal. */
  readonly ctrl: Int32Array;
  /** Per controller node: cycle offset (s). */
  private readonly offset: Float32Array;
  /** Per controller node: phase axes A, B, C (unit x, z at 6c … 6c + 5; signal-plan.ts). */
  readonly axes: Float32Array;
  /** Per controller node: its phase groups, 2 or 3 (a skewed junction runs three phases). */
  readonly groups: Uint8Array;
  /** Per controller node: its stages (signal-stages.ts). */
  readonly stages: SignalStages;
  /** Per link: ARROW_L / ARROW_R where that movement has a lane and a light (arrow) of its own. */
  readonly own: Uint8Array;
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
  private readonly pt = new Float64Array(5);

  /** Unit direction of travel of link l at s metres along it. */
  dirAt(l: number, s: number, out: Float64Array): void {
    linkPoint(this.net, this.links, l, s, 0, 0, this.pt);
    out[0] = Math.cos(this.pt[3]!);
    out[1] = Math.sin(this.pt[3]!);
  }

  constructor(
    readonly net: NetworkData,
    readonly links: Links,
    junc?: JunctionNodes,
    moves?: Movements,
  ) {
    const N = net.nodeX.length;
    this.group = new Uint8Array(links.n).fill(255);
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
      this.offset[c] = (Math.imul(net.nodeId[c]!, 2654435761) >>> 0) % CYCLE_S;
    }
    mergeControllers(net, this.ctrl);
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
    const plan = phaseAxes(net, links, this.ctrl, apprL);
    this.axes = plan.axes;
    this.groups = plan.groups;
    for (const l of apprL) {
      const [dx, dz] = approach(net, l);
      this.group[l] = this.axisGroup(this.ctrl[links.to[l]!]!, dx, dz);
    }
    this.own = new Uint8Array(links.n);
    this.stages = new SignalStages(N, this.groups);
    const left = moves ? this.arrows(net, links, moves, apprL) : new Uint8Array(N);
    for (const c of list) this.stages.lay(c, left[c]!);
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

  /**
   * Which approaches get arrows (`own`), and per controller the axes with a left stage (bits): a left
   * lane of its own whose turn crosses traffic coming the other way.
   */
  private arrows(net: NetworkData, links: Links, M: Movements, apprL: readonly number[]): Uint8Array {
    const left = new Uint8Array(this.ctrl.length);
    for (const l of apprL) {
      if (!M.ownLane(l, ARROW_L)) continue;
      const c = this.ctrl[links.to[l]!]!;
      const [dx, dz] = approach(net, l);
      for (const m of apprL) {
        if (m === l || this.ctrl[links.to[m]!] !== c || this.group[m] !== this.group[l]) continue;
        if (!(M.ways[m]! & (ARROW_S | ARROW_R))) continue;
        const [ex, ez] = approach(net, m);
        if (dx * ex + dz * ez > -0.7) continue;
        this.own[l] = ARROW_L;
        left[c] = left[c]! | (1 << this.group[l]!);
        break;
      }
    }
    for (const l of apprL) {
      const c = this.ctrl[links.to[l]!]!;
      // (a right arrow only where another axis has a left stage: else it would show what the light shows)
      if (left[c]! & ~(1 << this.group[l]!) && M.ownLane(l, ARROW_R)) this.own[l] = this.own[l]! | ARROW_R;
    }
    return left;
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
   * Tools (`simQuery('signals')`): approaches of one controller that cross each other (40°–140°) yet
   * share a phase group (green together), and pairs of controllers whose centres lie within 40 m (one
   * junction run by two unsynchronised cycles). [controller, x, z, link a, link b, angle °] and
   * [x1, z1, x2, z2, distance].
   */
  audit(
    net: NetworkData,
    links: Links,
  ): { cross: number[][]; near: number[][]; controllers: number; added: number[]; three: number } {
    const byCtrl = new Map<number, number[]>();
    for (let l = 0; l < links.n; l++) {
      if (this.group[l] === 255) continue;
      const c = this.ctrl[links.to[l]!]!;
      const a = byCtrl.get(c) ?? [];
      a.push(l);
      byCtrl.set(c, a);
    }
    const cross: number[][] = [];
    for (const [c, ls] of byCtrl)
      for (let i = 0; i < ls.length; i++)
        for (let j = i + 1; j < ls.length; j++) {
          if (this.group[ls[i]!] !== this.group[ls[j]!]) continue;
          const [ax, az] = approach(net, ls[i]!);
          const [bx, bz] = approach(net, ls[j]!);
          const cos = Math.abs(ax * bx + az * bz);
          if (cos < Math.cos((40 * Math.PI) / 180)) {
            const k = this.ctrlList.indexOf(c);
            cross.push([
              c,
              Math.round(this.ctrlX[k]!),
              Math.round(this.ctrlZ[k]!),
              ls[i]!,
              ls[j]!,
              Math.round((Math.acos(cos) * 180) / Math.PI),
            ]);
          }
        }
    const near: number[][] = [];
    for (let i = 0; i < this.ctrlList.length; i++)
      for (let j = i + 1; j < this.ctrlList.length; j++) {
        const d = Math.hypot(this.ctrlX[i]! - this.ctrlX[j]!, this.ctrlZ[i]! - this.ctrlZ[j]!);
        if (d < 40)
          near.push([
            Math.round(this.ctrlX[i]!),
            Math.round(this.ctrlZ[i]!),
            Math.round(this.ctrlX[j]!),
            Math.round(this.ctrlZ[j]!),
            Math.round(d),
          ]);
      }
    return {
      cross,
      near,
      controllers: this.ctrlList.length,
      added: Array.from(this.added),
      three: this.ctrlList.filter((c) => this.groups[c] === 3).length,
    };
  }

  /** Phase group (0 A, 1 B, 2 C) of a movement along (dx, dz) at controller c. */
  axisGroup(c: number, dx: number, dz: number): number {
    const o = 6 * c;
    const ax = this.axes;
    const a = Math.abs(dx * ax[o]! + dz * ax[o + 1]!);
    const b = Math.abs(dx * ax[o + 2]! + dz * ax[o + 3]!);
    const g = a >= b ? 0 : 1;
    if (this.groups[c] !== 3) return g;
    return Math.abs(dx * ax[o + 4]! + dz * ax[o + 5]!) > Math.max(a, b) ? 2 : g;
  }

  /** Second of controller c's cycle at agent time t. */
  cycleAt(c: number, t: number): number {
    return (
      ((this.unpowered && this.power[c] === POWER_OFFICER ? t * OFFICER_RATE : t) + this.offset[c]!) %
      this.stages.cycle[c]!
    );
  }

  /** GREEN, AMBER or RED of light `g` (signal-stages.ts codes) at controller c at agent time t (s). */
  phase(c: number, g: number, t: number): number {
    return this.stages.state(c, g, this.cycleAt(c, t));
  }

  /** The light vehicles on link l making movement `turn` (TURN_*) obey: its axis, or its own arrow. */
  codeOf(l: number, turn: number): number {
    const g = this.group[l]!;
    const own = this.own[l]!;
    if (!own) return g;
    if (own & ARROW_L && (turn === TURN_LEFT || turn === TURN_BACK)) return LEFT0 + g;
    if (own & ARROW_R && turn === TURN_RIGHT) return RIGHT0 + g;
    return g;
  }

  /** GREEN, AMBER or RED for a vehicle on link l making `turn` at its end node at agent time t (s). */
  state(links: Links, l: number, t: number, turn = 0): number {
    if (this.group[l] === 255) return GREEN;
    return this.phase(this.ctrl[links.to[l]!]!, this.codeOf(l, turn), t);
  }

  /** Whether link l ends at a working light (signalled and not dark): else the priority rules apply. */
  on(links: Links, l: number): boolean {
    if (this.group[l] === 255) return false;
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

/**
 * One junction, one controller: controllers whose centres (the mean of their signal nodes) lie within
 * MERGE_M of each other are joined (union by the lower node). A junction whose lights were nearest to
 * different junction nodes ran two cycles with their own offsets, so its crossing approaches were
 * sometimes green together (user 2026-12-09: "green for all sides").
 */
function mergeControllers(net: NetworkData, ctrl: Int32Array): void {
  const N = ctrl.length;
  const sx = new Float64Array(N);
  const sz = new Float64Array(N);
  const cnt = new Int32Array(N);
  for (let n = 0; n < N; n++) {
    const c = ctrl[n]!;
    if (c < 0) continue;
    sx[c] = sx[c]! + net.nodeX[n]!;
    sz[c] = sz[c]! + net.nodeZ[n]!;
    cnt[c] = cnt[c]! + 1;
  }
  const list: number[] = [];
  for (let c = 0; c < N; c++) if (cnt[c]) list.push(c);
  const parent = list.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const m2 = MERGE_M * MERGE_M;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const dx = sx[a]! / cnt[a]! - sx[b]! / cnt[b]!;
      const dz = sz[a]! / cnt[a]! - sz[b]! / cnt[b]!;
      if (dx * dx + dz * dz > m2) continue;
      const ra = root(i);
      const rb = root(j);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }
  }
  const to = new Int32Array(N).fill(-1);
  for (let i = 0; i < list.length; i++) to[list[i]!] = list[root(i)]!;
  for (let n = 0; n < N; n++) if (ctrl[n]! >= 0) ctrl[n] = to[ctrl[n]!]!;
}
