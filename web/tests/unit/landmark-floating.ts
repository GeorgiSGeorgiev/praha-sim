// Finds loose parts of a landmark model: every closed piece (a turret, a finial, a statue, a cornice, a
// balcony) has to touch something that in the end stands on the building or the ground, and the touch has to
// carry it: not one point at the side of a big piece. The pieces are found by their shared corners; two
// pieces touch where a surface point of one lies on, in or within TOUCH_M of the other.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Geom } from '../../src/render/landmarks/geom';

/** Parts this far apart still look joined (m): a panel stands a hand in front of its wall. */
const TOUCH_M = 0.16;
/** … and this share of a piece's surface points has to lie at or inside its neighbours, at least one. */
const SHARE = 0.02;
/** … or the touching points spread over this length (m): the arch of a bridge against its pier. */
const SEAM_M = 1.5;
/** Surface points this far apart (m), and at most this many a piece. */
const SPACING_M = 0.35;
const MAX_POINTS = 400;

export interface Loose {
  x: number;
  y: number;
  z: number;
  /** Extent of the loose group (m). */
  w: number;
  h: number;
  /** Distance to the nearest part that is held (m). */
  gap: number;
  pieces: number;
}

interface Piece {
  tris: number[]; // first index of each triangle in pos
  box: THREE.Box3;
  points: Float32Array;
  bvh: MeshBVH | null;
  geo: THREE.BufferGeometry | null;
}

/** Pieces joined by shared corners (rounded to a centimetre). */
function split(pos: Float32Array): Piece[] {
  const n = pos.length / 9;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const at = new Map<string, number>();
  for (let t = 0; t < n; t++)
    for (let k = 0; k < 3; k++) {
      const o = 9 * t + 3 * k;
      const key = `${Math.round(pos[o]! * 100)},${Math.round(pos[o + 1]! * 100)},${Math.round(pos[o + 2]! * 100)}`;
      const u = at.get(key);
      if (u === undefined) at.set(key, t);
      else parent[root(t)] = root(u);
    }
  const by = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    const r = root(t);
    const l = by.get(r);
    if (l) l.push(9 * t);
    else by.set(r, [9 * t]);
  }
  return [...by.values()].map((tris) => {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const o of tris)
      for (let k = 0; k < 9; k += 3) box.expandByPoint(v.set(pos[o + k]!, pos[o + k + 1]!, pos[o + k + 2]!));
    return { tris, box, points: surface(pos, tris), bvh: null, geo: null };
  });
}

/** Points spread over the triangles: corners, middles and a grid inside big ones. */
function surface(pos: Float32Array, tris: number[]): Float32Array {
  const out: number[] = [];
  for (const o of tris) {
    const e = Math.max(
      Math.hypot(pos[o]! - pos[o + 3]!, pos[o + 1]! - pos[o + 4]!, pos[o + 2]! - pos[o + 5]!),
      Math.hypot(pos[o]! - pos[o + 6]!, pos[o + 1]! - pos[o + 7]!, pos[o + 2]! - pos[o + 8]!),
      Math.hypot(pos[o + 3]! - pos[o + 6]!, pos[o + 4]! - pos[o + 7]!, pos[o + 5]! - pos[o + 8]!),
    );
    const n = Math.min(12, Math.max(1, Math.ceil(e / SPACING_M)));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        const [a, b] = [i / n, j / n];
        const c = 1 - a - b;
        for (let k = 0; k < 3; k++) out.push(a * pos[o + k]! + b * pos[o + 3 + k]! + c * pos[o + 6 + k]!);
      }
  }
  const m = out.length / 3;
  if (m <= MAX_POINTS) return Float32Array.from(out);
  const pick = new Float32Array(3 * MAX_POINTS);
  for (let i = 0; i < MAX_POINTS; i++) {
    const s = 3 * Math.floor((i * m) / MAX_POINTS);
    for (let k = 0; k < 3; k++) pick[3 * i + k] = out[s + k]!;
  }
  return pick;
}

function bvhOf(p: Piece, pos: Float32Array): MeshBVH {
  if (!p.bvh) {
    const a = new Float32Array(9 * p.tris.length);
    p.tris.forEach((o, i) => a.set(pos.subarray(o, o + 9), 9 * i));
    p.geo = new THREE.BufferGeometry();
    p.geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    p.bvh = new MeshBVH(p.geo);
  }
  return p.bvh;
}

const ray = new THREE.Ray();
const v0 = new THREE.Vector3();
/** Is the point inside the closed piece? (rays up and aslant cross its surface an odd number of times) */
function inside(b: MeshBVH, p: THREE.Vector3): boolean {
  let votes = 0;
  for (const d of [
    [0.13, 1, 0.07],
    [1, 0.11, 0.05],
    [-0.09, 0.17, -1],
  ]) {
    ray.origin.copy(p);
    ray.direction.set(d[0]!, d[1]!, d[2]!).normalize();
    if (b.raycast(ray, THREE.DoubleSide).length % 2) votes++;
  }
  return votes >= 2;
}

/**
 * The loose groups of a model. `held(x, y, z)`: is this point on or in something that stands by itself (the
 * ground, the building the city layer draws)?
 */
export function looseParts(geoms: Geom[], held: (x: number, y: number, z: number) => boolean): Loose[] {
  const list = geoms
    .filter((g) => g.triangles)
    .map((g) => g.build().getAttribute('position').array as Float32Array);
  const pos = new Float32Array(list.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of list) {
    pos.set(a, o);
    o += a.length;
  }
  const P = split(pos);
  // neighbours by box, in a grid
  const CELL = 6;
  const cells = new Map<string, number[]>();
  P.forEach((p, i) => {
    for (let x = Math.floor((p.box.min.x - 0.2) / CELL); x <= Math.floor((p.box.max.x + 0.2) / CELL); x++)
      for (let y = Math.floor((p.box.min.y - 0.2) / CELL); y <= Math.floor((p.box.max.y + 0.2) / CELL); y++)
        for (
          let z = Math.floor((p.box.min.z - 0.2) / CELL);
          z <= Math.floor((p.box.max.z + 0.2) / CELL);
          z++
        ) {
          const k = `${x},${y},${z}`;
          const l = cells.get(k);
          if (l) l.push(i);
          else cells.set(k, [i]);
        }
  });
  const near = P.map(() => new Set<number>());
  for (const l of cells.values())
    for (const a of l)
      for (const b of l)
        if (a !== b && P[a]!.box.clone().expandByScalar(TOUCH_M).intersectsBox(P[b]!.box)) near[a]!.add(b);
  const parent = P.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const hit = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  const box = new THREE.Box3();
  const seam = new THREE.Box3();
  const touches = (a: Piece, b: Piece): number => {
    box.copy(b.box).expandByScalar(TOUCH_M);
    const t = bvhOf(b, pos);
    let n = 0;
    seam.makeEmpty();
    for (let i = 0; i < a.points.length; i += 3) {
      v0.set(a.points[i]!, a.points[i + 1]!, a.points[i + 2]!);
      if (!box.containsPoint(v0)) continue;
      const r = t.closestPointToPoint(v0, hit, 0, TOUCH_M);
      if ((r && r.distance <= TOUCH_M) || inside(t, v0)) {
        n++;
        seam.expandByPoint(v0);
      }
    }
    if (n > 3 && seam.min.distanceTo(seam.max) >= SEAM_M) return 1;
    return n / (a.points.length / 3);
  };
  // the biggest first: most small pieces hang on them, and pairs already joined need no second look
  const size = P.map((p) => p.box.getSize(new THREE.Vector3()).length());
  for (let i = 0; i < P.length; i++)
    for (const j of [...near[i]!].sort((a, b) => size[b]! - size[a]!)) {
      if (root(i) === root(j)) continue;
      const small = size[i]! < size[j]! ? i : j;
      const big = small === i ? j : i;
      if (touches(P[small]!, P[big]!) >= SHARE || touches(P[big]!, P[small]!) >= SHARE)
        parent[root(i)] = root(j);
    }
  const ok = new Set<number>();
  P.forEach((p, i) => {
    if (ok.has(root(i))) return;
    for (let k = 0; k < p.points.length; k += 3)
      if (held(p.points[k]!, p.points[k + 1]!, p.points[k + 2]!)) {
        ok.add(root(i));
        return;
      }
  });
  const groups = new Map<number, number[]>();
  P.forEach((_, i) => {
    const r = root(i);
    if (ok.has(r)) return;
    const l = groups.get(r);
    if (l) l.push(i);
    else groups.set(r, [i]);
  });
  const good = P.filter((_, i) => ok.has(root(i)));
  return [...groups.values()].map((l) => {
    const b = new THREE.Box3();
    for (const i of l) b.union(P[i]!.box);
    const c = b.getCenter(new THREE.Vector3());
    let gap = Infinity;
    for (const i of l)
      for (const g of good) {
        if (g.box.distanceToPoint(P[i]!.box.getCenter(v0)) - size[i]! / 2 > Math.min(gap, 6)) continue;
        const t = bvhOf(g, pos);
        const pts = P[i]!.points;
        for (let k = 0; k < pts.length; k += 3) {
          const r = t.closestPointToPoint(v0.set(pts[k]!, pts[k + 1]!, pts[k + 2]!), hit, 0, gap);
          if (r && r.distance < gap) gap = r.distance;
        }
      }
    const s = b.getSize(new THREE.Vector3());
    const f = (v: number) => Math.round(v * 100) / 100;
    return {
      x: f(c.x),
      y: f(b.min.y),
      z: f(c.z),
      w: f(Math.hypot(s.x, s.z)),
      h: f(s.y),
      gap: f(gap),
      pieces: l.length,
    };
  });
}
