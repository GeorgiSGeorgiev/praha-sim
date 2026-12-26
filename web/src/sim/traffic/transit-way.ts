// Trams and buses on their lines at a junction (M9 round 1, traffic step 4b). They are not on the lane graph, so the
// gaps of right-of-way.ts did not know them: a car drove into a roundabout at 9 m/s in front of a trolleybus that was
// going round it, saw its side too late and stood across its nose. Before a car goes, its way through the junction is
// compared with the line of every tram or bus near it: it waits while the body lies on its way, and unless it is
// through before the front gets there (or the tail has left before the car comes). A long tram counts with its whole
// length, and a second one behind it for itself. A tram has priority everywhere (it cannot steer or stop short).
import type { StreetTransit } from '../transit/street';
import type { SimWorld } from '../world';
import { type Move, long } from './moves';
import { timeFor } from './grants';
import { IDM } from './idm';
import type { Vehicles } from './vehicles';

/** A line is looked at in steps of STEP_M, up to AHEAD_M before the front. */
const STEP_M = 2;
const AHEAD_M = 60;
const MAX = 64;
/** Half a tram's or bus' width, half a car's or a lorry's, and the room between them (m). */
const HALF_M = 1.3;
const OWN_M = [0.95, 1.3] as const;
const CLEAR_M = 0.35;
/** Slower than this it stands (m/s); it sets off at about this rate (m/s²), and drives up to this speed (m/s). */
const STANDS_V = 0.4;
const SETOFF_A = 0.9;
const TOP_V = 12;
/** A car sets off with about this acceleration and turns at up to this speed. */
const CAR_A = 1.1;
const CAR_V = 7;
/** Time left between the two (s): a tram brakes gently, so more than between cars. */
const MARGIN_S = 1.5;
/** A nose this near the shared stretch counts as being in it (m). */
const NOSE_M = 1;
/** The most a long body cuts off beside its way (m). */
const CUT_M = 6;
/** Going the same way from there, a car follows it with this much room (m). */
const BEHIND_M = 3;

/** A stretch of a car's way: points a metre apart from `first` on, and what a long body cuts off beside them. */
export type Strip = Pick<Move, 'first' | 'end' | 'x' | 'z' | 'cut' | 'box'>;

export class TransitWay {
  /** The line of each tram or bus from its tail on, drawn once a tick when it is first asked for. */
  private readonly lines: {
    slot: number;
    tick: number;
    have: number;
    x: Float32Array;
    z: Float32Array;
    box: Float32Array;
  }[] = [];
  private readonly pt = new Float64Array(5);
  /** Cars that waited (stats). */
  waited = 0;

  constructor(private readonly V: Vehicles) {}

  /** The agent slot of the tram or bus vehicle i has to let pass before it goes way m, or -1. */
  before(w: SimWorld, i: number, m: Strip, me: number, vmax: number): number {
    const T = w.streetTransit;
    if (!T || !w.trackAhead) return -1;
    const { box } = m;
    const pos = w.agents.pos;
    const lvl = w.agents.level[this.V.slot[i]!]!;
    for (let k = 0; k < T.n; k++) {
      const s = T.slot[k]!;
      const px = pos[s * 4]!;
      const pz = pos[s * 4 + 2]!;
      const r = AHEAD_M + T.len[k]!;
      if (px < box[0] - r || px > box[2] + r || pz < box[1] - r || pz > box[3] + r) continue;
      if (w.agents.level[s] !== lvl) continue;
      if (this.waits(w, T, k, i, m, me, vmax)) {
        this.waited++;
        return s;
      }
    }
    return -1;
  }

  /** The line of vehicle k of T, from its tail to AHEAD_M before its front. */
  private line(w: SimWorld, T: StreetTransit, k: number): TransitWay['lines'][number] {
    while (this.lines.length <= k)
      this.lines.push({
        slot: -1,
        tick: -1,
        have: 0,
        x: new Float32Array(MAX),
        z: new Float32Array(MAX),
        box: new Float32Array(4),
      });
    const line = this.lines[k]!;
    const slot = T.slot[k]!;
    if (line.tick === w.tick && line.slot === slot) return line;
    line.tick = w.tick;
    line.slot = slot;
    const { x, z, box } = line;
    const { pt } = this;
    const len = T.len[k]!;
    const n = Math.min(MAX, Math.ceil((len + AHEAD_M) / STEP_M) + 1);
    box[0] = box[1] = Infinity;
    box[2] = box[3] = -Infinity;
    let have = 0;
    for (; have < n; have++) {
      if (!w.trackAhead!(slot, have * STEP_M - len, pt)) break;
      const px = (x[have] = pt[0]!);
      const pz = (z[have] = pt[2]!);
      if (px < box[0]!) box[0] = px;
      if (px > box[2]!) box[2] = px;
      if (pz < box[1]!) box[1] = pz;
      if (pz > box[3]!) box[3] = pz;
    }
    line.have = have;
    return line;
  }

  private waits(
    w: SimWorld,
    T: StreetTransit,
    k: number,
    i: number,
    m: Strip,
    me: number,
    vmax: number,
  ): boolean {
    const { V } = this;
    const slot = T.slot[k]!;
    const len = T.len[k]!;
    const v = Math.max(w.agents.vel[slot]!, 0);
    const big = long(V, i);
    const near = HALF_M + OWN_M[big]! + CLEAR_M;
    const { x, z, have, box } = this.line(w, T, k);
    const far = near + (big ? CUT_M : 0);
    if (box[0]! > m.box[2]! + far || box[2]! < m.box[0]! - far) return false;
    if (box[1]! > m.box[3]! + far || box[3]! < m.box[1]! - far) return false;
    const own = V.slot[i]! * 4;
    const cx = w.agents.pos[own]!;
    const cz = w.agents.pos[own + 2]!;
    const h = w.agents.pos[own + 3]!;
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    const last = m.x.length - 1;
    const same = near * 0.6;
    for (let q = 0; q < have; q++) {
      const b = q * STEP_M - len;
      const ox = x[q]! - cx;
      const oz = z[q]! - cz;
      // in the car's own lane, going its way: one follows the other (sense.ts)
      if (q > 0 && ox * ox + oz * oz < same * same) {
        const dx = x[q]! - x[q - 1]!;
        const dz = z[q]! - z[q - 1]!;
        if (dx * Math.cos(h) + dz * Math.sin(h) > 0.8 * STEP_M) return false;
      }
      for (let p = 0; p <= last; p++) {
        const ex = m.x[p]! - x[q]!;
        const ez = m.z[p]! - z[q]!;
        const r = near + (big ? m.cut[p]! : 0);
        if (ex * ex + ez * ez >= r * r) continue;
        const a = m.first + p;
        if (a < a0) a0 = a;
        if (a > a1) a1 = a;
        if (b < b0) b0 = b;
        if (b > b1) b1 = b;
      }
    }
    if (a0 === Infinity || b1 < -len + STEP_M) return false;
    if (me > a0) return false; // (it is on it already: out of the way)
    const vi = V.v[i]!;
    // they leave by the same lane: one follows the other from there
    const merge = a1 >= m.end - 2 && b1 >= b0 + near;
    const b2 = merge ? Math.min(b0 + BEHIND_M, b1) : b1;
    const top = Math.max(vi, Math.min(CAR_V, vmax));
    if (v < STANDS_V) {
      // across its way or about to be: it goes first, unless it waits for this very car
      if (b0 <= NOSE_M) return T.by[k] !== V.slot[i] || b0 <= 0;
      // at a stop, at a red light, behind a queue: it does not come now
      if (!T.goes[k]) return false;
    } else if ((b2 + len) / v + MARGIN_S / 2 < timeFor(a0 - me, vi, IDM.a, Math.max(vi, vmax))) return false; // it is through before the car comes
    const to = (merge ? Math.min(a0 + BEHIND_M, a1) : a1) + V.len[i]! - me;
    return timeFor(b0, v, SETOFF_A, Math.max(v, TOP_V)) < timeFor(to, vi, CAR_A, top) + MARGIN_S;
  }
}
