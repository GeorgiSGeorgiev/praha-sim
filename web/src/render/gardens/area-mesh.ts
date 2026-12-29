// Paved ground, terraces, pools and sheds of the gardens as meshes. A surface lies on the ground as it is
// drawn: it is cut along the terrain's own triangles, so it neither floats nor sinks on a slope.
import * as THREE from 'three';
import { ROAD_LIFT } from '../surface';
import { AREA, points, type GardenSquare } from './style';

const LIFT_M = 0.035;
/** The lines of a court lie on its clay; a street's own ground goes on where the drawn ribbon ends: the
 * roadway just over the ribbon's kerb (which must not run through the asphalt), the pavement under it. */
const LIFT: Record<number, number> = {
  [AREA.mark]: 1.6 * LIFT_M,
  [AREA.pavement]: ROAD_LIFT - 0.02,
  [AREA.roadway]: ROAD_LIFT + 0.008,
  [AREA.kerb]: ROAD_LIFT + 0.002,
  [AREA.lane]: ROAD_LIFT + 0.02,
};
const POOL_RIM_M = 0.08;

export interface AreaRow {
  kind: number;
  height: number;
  tone: number;
  rings: number[][];
}

export function areaRows(d: GardenSquare): AreaRow[] {
  return d.areas.map(([kind, height, tone, , rings]) => ({
    kind,
    height: height / 100,
    tone,
    rings: rings.map((r) => points(r, 0, d.x, d.z)),
  }));
}

/** How far the surfaces lift what stands on them over the ground, at any point. */
export function lifter(rows: readonly AreaRow[]): (x: number, z: number) => number {
  const up = rows
    .filter((a) => LIFT[a.kind])
    .map((a) => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      a.rings[0]!.forEach((v, i) => {
        b[i % 2] = Math.min(b[i % 2]!, v);
        b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, v);
      });
      return { lift: LIFT[a.kind]!, b, rings: a.rings };
    });
  return (x, z) => {
    let best = 0;
    for (const { lift, b, rings } of up) {
      if (lift <= best || x < b[0]! || z < b[1]! || x > b[2]! || z > b[3]!) continue;
      let inside = false; // (a hole turns it round again)
      for (const r of rings)
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
          if (r[i + 1]! > z !== r[j + 1]! > z)
            if (x < r[i]! + ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!)) inside = !inside;
      if (inside) best = lift;
    }
    return best;
  };
}

/** Keeps the part of a convex polygon (x, z, …) where a·x + b·z ≤ c. */
export function clip(p: readonly number[], a: number, b: number, c: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const [x0, z0, x1, z1] = [p[i]!, p[i + 1]!, p[j]!, p[j + 1]!];
    const d0 = a * x0 + b * z0 - c;
    const d1 = a * x1 + b * z1 - c;
    if (d0 <= 0) out.push(x0, z0);
    if (d0 < 0 !== d1 < 0 && d0 !== 0 && d1 !== 0) {
      const t = d0 / (d0 - d1);
      out.push(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
    }
  }
  return out;
}

/** Cuts a convex polygon along the terrain's triangles (cells of `cell` m, split from (i, j) to (i+1, j+1)). */
export function alongTerrain(p: readonly number[], cell: number, put: (piece: number[]) => void): void {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]!);
    x1 = Math.max(x1, p[i]!);
    z0 = Math.min(z0, p[i + 1]!);
    z1 = Math.max(z1, p[i + 1]!);
  }
  for (let i = Math.floor(x0 / cell); i * cell < x1; i++) {
    const col = clip(clip(p, -1, 0, -i * cell), 1, 0, (i + 1) * cell);
    if (col.length < 6) continue;
    for (let j = Math.floor(z0 / cell); j * cell < z1; j++) {
      const q = clip(clip(col, 0, -1, -j * cell), 0, 1, (j + 1) * cell);
      if (q.length < 6) continue;
      const c = (i - j) * cell; // the diagonal: x - z = c
      for (const half of [clip(q, 1, -1, c), clip(q, -1, 1, -c)]) if (half.length >= 6) put(half);
    }
  }
}

export class AreaMesh {
  private pos: number[] = [];
  private nor: number[] = [];
  private look: number[] = [];

  /** One flat piece, facing up; `y` its height at a point. */
  private piece(p: readonly number[], y: (x: number, z: number) => number, kind: number, tone: number): void {
    const at = (k: number): [number, number, number] => [
      p[2 * k]!,
      y(p[2 * k]!, p[2 * k + 1]!),
      p[2 * k + 1]!,
    ];
    const a = at(0);
    for (let k = 1; k + 1 < p.length / 2; k++) {
      let [b, c] = [at(k), at(k + 1)];
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      if (Math.abs(up) < 1e-4) continue;
      if (up < 0) [b, c] = [c, b];
      const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const l = Math.hypot(nx, up, nz);
      for (const v of [a, b, c]) {
        this.pos.push(...v);
        this.nor.push(nx / l, Math.abs(up) / l, nz / l);
        this.look.push(kind, tone);
      }
    }
  }

  private wall(a: readonly number[], b: readonly number[], kind: number, tone: number): void {
    // a, b: x, z, bottom, top
    const l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) || 1;
    const n = [(b[1]! - a[1]!) / l, 0, -(b[0]! - a[0]!) / l];
    const [p, q, r, s] = [
      [a[0]!, a[2]!, a[1]!],
      [b[0]!, b[2]!, b[1]!],
      [b[0]!, b[3]!, b[1]!],
      [a[0]!, a[3]!, a[1]!],
    ];
    for (const v of [p, r, q, p, s, r]) {
      this.pos.push(...v);
      this.nor.push(...n);
      this.look.push(kind, tone);
    }
  }

  /** False while the ground is missing. */
  add(row: AreaRow, cell: number, ground: (x: number, z: number) => number): boolean {
    const ring = row.rings[0]!;
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      const y = ground(ring[i]!, ring[i + 1]!);
      if (Number.isNaN(y)) return false;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    const loops = row.rings.map((r) => {
      const out: THREE.Vector2[] = [];
      for (let i = 0; i < r.length; i += 2) out.push(new THREE.Vector2(r[i]!, r[i + 1]!));
      return out;
    });
    const all = loops.flat();
    const tris = THREE.ShapeUtils.triangulateShape(loops[0]!, loops.slice(1));
    const flat =
      row.kind === AREA.pool ? high + POOL_RIM_M - 0.03 : row.kind === AREA.shed ? high + row.height : NaN;
    const lift = LIFT[row.kind] ?? LIFT_M;
    for (const t of tris) {
      const p = t.flatMap((k) => [all[k]!.x, all[k]!.y]);
      if (!Number.isNaN(flat)) this.piece(p, () => flat, row.kind, row.tone);
      else alongTerrain(p, cell, (q) => this.piece(q, (x, z) => ground(x, z) + lift, row.kind, row.tone));
    }
    if (Number.isNaN(flat)) return true;
    for (const loop of loops) {
      // walls look outwards of the ring, whichever way it runs
      const back = THREE.ShapeUtils.isClockWise(loop) !== (loop === loops[0]);
      for (let k = 0; k < loop.length; k++) {
        let [a, b] = [loop[k]!, loop[(k + 1) % loop.length]!];
        if (back) [a, b] = [b, a];
        this.wall([a.x, a.y, low - 0.3, flat], [b.x, b.y, low - 0.3, flat], row.kind + 100, row.tone);
      }
    }
    return true;
  }

  mesh(mat: THREE.Material, born: number): THREE.Mesh | null {
    const n = this.pos.length / 3;
    if (!n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aArea', new THREE.Float32BufferAttribute(this.look, 2));
    g.setAttribute('aBorn', new THREE.BufferAttribute(new Float32Array(n).fill(born), 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }
}
