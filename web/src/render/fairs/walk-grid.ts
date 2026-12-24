// The ground people can walk on at a market (fairs.json `walk`, pack/fair_walk.py): half-metre cells, and a net
// of places on it, each joined to those one can walk to in a straight line.
import { hash } from '../fx/crowd-util';
import type { Fair } from '../../core/fairs';

export const CELL_M = 0.5;
/** Places in the lanes this far apart; joined up to this far (m), to at most so many. */
const LANE_M = 2.6;
const JOIN_M = 8.5;
const JOINED = 14;
/** Customers before a stall. */
export const BEFORE = 3;

export class WalkGrid {
  readonly x0: number;
  readonly z0: number;
  readonly nx: number;
  readonly nz: number;
  private readonly cells: Uint8Array;

  constructor(walk: readonly number[]) {
    this.x0 = walk[0]! / 10;
    this.z0 = walk[1]! / 10;
    this.nx = walk[2]!;
    this.nz = walk[3]!;
    this.cells = new Uint8Array(this.nx * this.nz);
    let at = 0;
    for (let k = 4; k < walk.length; k++) {
      if (k % 2) this.cells.fill(1, at, at + walk[k]!);
      at += walk[k]!;
    }
  }

  free(x: number, z: number): boolean {
    const a = Math.floor((x - this.x0) / CELL_M);
    const b = Math.floor((z - this.z0) / CELL_M);
    return a >= 0 && b >= 0 && a < this.nx && b < this.nz && this.cells[b * this.nx + a] === 1;
  }

  /** One can walk straight from a to b. */
  clear(ax: number, az: number, bx: number, bz: number): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3);
    for (let k = 0; k <= n; k++) {
      const t = n ? k / n : 0;
      if (!this.free(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }
}

export interface Places {
  n: number;
  x: Float32Array;
  z: Float32Array;
  /** The way a customer faces there; NaN in a lane. */
  face: Float32Array;
  start: Uint32Array;
  to: Uint16Array;
}

/** The places of a fair: before its counters and in its lanes. */
export function places(f: Fair, g: WalkGrid, seed: number): Places {
  const x: number[] = [];
  const z: number[] = [];
  const face: number[] = [];
  const S = f.stalls ?? [];
  for (let k = 0; k * 3 < S.length; k++) {
    const a = S[k * 3 + 2]!;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    for (let q = 0; q < BEFORE; q++) {
      const i = seed * 1000 + k * 8 + q;
      const side = (q - 1) * 0.85 + (hash(i, 10) - 0.5) * 0.3;
      const far = (f.kind === 'carp' ? 2.4 : 1.95) + hash(i, 30) * 0.5;
      const [px, pz] = [S[k * 3]! + c * far - s * side, S[k * 3 + 1]! + s * far + c * side];
      if (!g.free(px, pz)) continue;
      x.push(px);
      z.push(pz);
      face.push(a + Math.PI + (hash(i, 20) - 0.5) * 0.7);
    }
  }
  for (let b = LANE_M / 2; b < g.nz * CELL_M; b += LANE_M)
    for (let a = LANE_M / 2; a < g.nx * CELL_M; a += LANE_M) {
      const i = x.length;
      const px = g.x0 + a + (hash(i, 51) - 0.5) * 1.2;
      const pz = g.z0 + b + (hash(i, 52) - 0.5) * 1.2;
      if (!g.free(px, pz) || i >= 65000) continue;
      x.push(px);
      z.push(pz);
      face.push(NaN);
    }
  const n = x.length;
  // the nearest ones within reach, by cells of JOIN_M
  const cell = (v: number): number => Math.floor(v / JOIN_M);
  const at = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = `${cell(x[i]!)},${cell(z[i]!)}`;
    const L = at.get(k);
    if (L) L.push(i);
    else at.set(k, [i]);
  }
  const start = new Uint32Array(n + 1);
  const to: number[] = [];
  for (let i = 0; i < n; i++) {
    const near: [number, number][] = [];
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++)
        for (const j of at.get(`${cell(x[i]!) + a},${cell(z[i]!) + b}`) ?? []) {
          const d = Math.hypot(x[j]! - x[i]!, z[j]! - z[i]!);
          // (thinned: a lane goes on for a while, not from place to place)
          if (j !== i && d < JOIN_M) near.push([d + 6 * hash(i * 31 + j, 7), j]);
        }
    near.sort((p, q) => p[0] - q[0]);
    let got = 0;
    for (const [, j] of near) {
      if (got >= JOINED) break;
      if (!g.clear(x[i]!, z[i]!, x[j]!, z[j]!)) continue;
      to.push(j);
      got++;
    }
    start[i + 1] = to.length;
  }
  return { n, x: Float32Array.from(x), z: Float32Array.from(z), face: Float32Array.from(face), start, to: Uint16Array.from(to) }; // prettier-ignore
}
