// The overlap check of the tests (M9 round 1, traffic step 2): which drawn bodies reach into each other, and
// how deep. It knows nothing of how vehicles drive: it takes the positions the renderer gets and the
// outlines of the drawn models (outlines.ts), and tests convex shapes against each other.
import type { AgentPool } from '../../src/sim/agents';
import { isPedKind, isSignalKind, KIND } from '../../src/sim/kinds';
import { FLAG_LEAVING, FLAG_PARKED, FLAG_SOURCE } from '../../src/sim/protocol';
import { outlineOf } from './outlines';

/** A person's body from the middle outwards (m): between the depth of a chest and the shoulders. */
export const BODY_R_M = 0.2;
const CELL = 16;

export interface Overlap {
  a: number;
  b: number;
  /** How far one must move for the two to be apart (m). */
  depth: number;
}

/** World corners of a placed outline. */
interface Placed {
  slot: number;
  x: number;
  z: number;
  r: number;
  px: Float64Array;
  pz: Float64Array;
}

/** Penetration depth of two convex polygons (0: apart), by separating axes. */
export function depthOf(ax: Float64Array, az: Float64Array, bx: Float64Array, bz: Float64Array): number {
  let best = Infinity;
  for (let pass = 0; pass < 2; pass++) {
    const [ex, ez] = pass ? [bx, bz] : [ax, az];
    for (let i = 0, j = ex.length - 1; i < ex.length; j = i++) {
      let nx = ez[i]! - ez[j]!;
      let nz = ex[j]! - ex[i]!;
      const l = Math.hypot(nx, nz);
      if (l < 1e-4) continue;
      nx /= l;
      nz /= l;
      let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let k = 0; k < ax.length; k++) {
        const d = ax[k]! * nx + az[k]! * nz;
        if (d < a0) a0 = d;
        if (d > a1) a1 = d;
      }
      for (let k = 0; k < bx.length; k++) {
        const d = bx[k]! * nx + bz[k]! * nz;
        if (d < b0) b0 = d;
        if (d > b1) b1 = d;
      }
      const o = Math.min(a1 - b0, b1 - a0);
      if (o <= 0) return 0;
      if (o < best) best = o;
    }
  }
  return best;
}

/** How far a disc (a person) reaches into a convex polygon (0: apart). */
export function discDepth(x: number, z: number, r: number, bx: Float64Array, bz: Float64Array): number {
  let inside = true;
  let edge = Infinity;
  let sign = 0;
  for (let i = 0, j = bx.length - 1; i < bx.length; j = i++) {
    const [ex, ez] = [bx[i]! - bx[j]!, bz[i]! - bz[j]!];
    const [px, pz] = [x - bx[j]!, z - bz[j]!];
    const l2 = ex * ex + ez * ez;
    if (l2 < 1e-8) continue;
    const c = ex * pz - ez * px;
    if (sign === 0) sign = Math.sign(c);
    else if (c !== 0 && Math.sign(c) !== sign) inside = false;
    const u = Math.min(1, Math.max(0, (px * ex + pz * ez) / l2));
    edge = Math.min(edge, Math.hypot(px - u * ex, pz - u * ez));
  }
  return inside ? r + edge : Math.max(0, r - edge);
}

const noBody = (k: number): boolean => k === KIND.none || isSignalKind(k) || k === KIND.ferry;

export class OverlapCheck {
  private readonly cells = new Map<number, Placed[]>();
  private readonly pool: Placed[] = [];
  private readonly people: number[] = [];

  /**
   * Every pair of drawn vehicles on the same level that reach into each other by more than `min` m within
   * the box, and every person in a vehicle. `one` names what a body belongs to (the sections of a tram, a
   * lorry and its trailer): parts of one vehicle are not compared.
   */
  find(
    A: AgentPool,
    box: readonly [number, number, number, number],
    one: (slot: number) => number,
    min = 0,
    /** Also vehicles that are fading in or out. */
    fading = false,
  ): { vehicles: Overlap[]; people: Overlap[] } {
    this.cells.clear();
    this.people.length = 0;
    const out = { vehicles: [] as Overlap[], people: [] as Overlap[] };
    const skip = FLAG_LEAVING | (fading ? 0 : FLAG_SOURCE);
    let n = 0;
    const key = (ix: number, iz: number, lvl: number) => (ix + 4096) * 65536 + (iz + 4096) * 4 + lvl;
    for (let s = 0; s < A.count; s++) {
      if (!A.id[s]) continue;
      const k = A.kind[s]!;
      const x = A.pos[s * 4]!;
      const z = A.pos[s * 4 + 2]!;
      if (noBody(k) || (x === 0 && z === 0) || x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue;
      if (isPedKind(k) && k !== 29) {
        if (!(A.flags[s]! & FLAG_LEAVING)) this.people.push(s);
        continue;
      }
      if (A.flags[s]! & (FLAG_PARKED === (A.flags[s]! & FLAG_PARKED) ? FLAG_LEAVING : skip)) continue;
      const o = outlineOf(k);
      const c = Math.cos(A.pos[s * 4 + 3]!);
      const i = Math.sin(A.pos[s * 4 + 3]!);
      const p = (this.pool[n] ??= { slot: 0, x: 0, z: 0, r: 0, px: o.x, pz: o.z });
      n++;
      p.slot = s;
      p.x = x;
      p.z = z;
      p.r = o.r;
      p.px = Float64Array.from(o.x, (u, q) => x + u * c - o.z[q]! * i);
      p.pz = Float64Array.from(o.x, (u, q) => z + u * i + o.z[q]! * c);
      // against those already placed
      const lvl = A.level[s]!;
      const [ix, iz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
      for (let dx = -2; dx <= 2; dx++)
        for (let dz = -2; dz <= 2; dz++)
          for (const q of this.cells.get(key(ix + dx, iz + dz, lvl)) ?? []) {
            if ((q.x - x) ** 2 + (q.z - z) ** 2 > (q.r + p.r) ** 2) continue;
            // (parked cars stand where they were put: only against what moves)
            if (A.flags[s]! & A.flags[q.slot]! & FLAG_PARKED) continue;
            if (this.apart(A, s, q.slot) || one(s) === one(q.slot)) continue;
            const d = depthOf(p.px, p.pz, q.px, q.pz);
            if (d > min) out.vehicles.push({ a: q.slot, b: s, depth: d });
          }
      const kk = key(ix, iz, lvl);
      const list = this.cells.get(kk);
      if (list) list.push(p);
      else this.cells.set(kk, [p]);
    }
    for (const s of this.people) {
      const x = A.pos[s * 4]!;
      const z = A.pos[s * 4 + 2]!;
      const [ix, iz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
          for (const q of this.cells.get(key(ix + dx, iz + dz, A.level[s]!)) ?? []) {
            if ((q.x - x) ** 2 + (q.z - z) ** 2 > (q.r + 0.5) ** 2 || this.apart(A, s, q.slot)) continue;
            const d = discDepth(x, z, BODY_R_M, q.px, q.pz);
            if (d > min) out.people.push({ a: s, b: q.slot, depth: d });
          }
    }
    return out;
  }

  /** On different structures: a deck and the ground under it. */
  private apart(A: AgentPool, a: number, b: number): boolean {
    if (A.high[a] !== A.high[b]) return true;
    const [ya, yb] = [A.pos[a * 4 + 1]!, A.pos[b * 4 + 1]!];
    return ya !== 0 && yb !== 0 && Math.abs(ya - yb) > 3;
  }
}
