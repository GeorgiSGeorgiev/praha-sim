// Where a building burns (user 2026-12-22: "the current flames look ... like random lights appearing and
// disappearing"): its real windows and the real surface of its roof, found by casting rays at the drawn
// building. A wall hit carries the facade's own coordinates (metres along the edge, its bays, the storey
// heights of the record), so the window is the one facade-shader.ts draws there. The same rays tell the
// crews where their water lands (spray-layer.ts, ladder-layer.ts): the outlines of the fire data are
// simplified and its heights are the ridge's.
import * as THREE from 'three';
import { TEXELS_PER_BUILDING } from '../materials';
import type { TileManager } from '../tiles/tile-manager';
import type { TileView } from '../tiles/tile-view';

/** A burning window (its middle, just off the wall, the wall's outward normal, its size) or a roof spot. */
export interface FireSpot {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  h: number;
  /** On a street front. */
  street?: boolean;
}

/** Rays start this far outside the outline and look this far in (m). */
const OUT_M = 2.5;
const IN_M = 4;
/** Columns and rows of rays at most. */
const COLS = 30;
const ROWS = 7;
const OFF_WALL_M = 0.12;
/** Of the windows the fire takes, this share lies round where it began; the rest on the other sides. */
const NEAR_SHARE = 0.7;
/** A window on the yard counts this much further off than one on the street (m). */
const YARD_M = 15;

const ray = new THREE.Raycaster();
(ray as THREE.Raycaster & { firstHitOnly: boolean }).firstHitOnly = true;
const from = new THREE.Vector3();
const dir = new THREE.Vector3();
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();
const bary = new THREE.Vector3();
const local = new THREE.Vector3();
const meshes: THREE.Object3D[] = [];

/** The first surface of building `id` (-1: of any) along a ray, no other building before it; or null. */
function cast(
  tiles: TileManager,
  id: number,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  far: number,
): THREE.Intersection | null {
  meshes.length = 0;
  for (const v of tiles.views()) if (v.buildings) meshes.push(v.buildings);
  ray.set(from.set(x, y, z), dir.set(dx, dy, dz).normalize());
  ray.far = far;
  const hit = ray.intersectObjects(meshes, false)[0];
  if (!hit?.face) return null;
  if (id < 0) return hit;
  const v = hit.object.userData.tile as TileView;
  const g = (hit.object as THREE.Mesh).geometry;
  return v.info.id[g.getAttribute('aBuilding').getX(hit.face.a)] === id ? hit : null;
}

/** Height of the roof of building `id` at (x, z), looking down from `top`; NaN where it has none. */
export function roofAt(tiles: TileManager, id: number, x: number, z: number, top: number): number {
  return cast(tiles, id, x, top, z, 0, -1, 0, 200)?.point.y ?? NaN;
}

/**
 * The wall of building `id` seen level from (x, z) at height y towards (tx, tz), from 3 m before that
 * point to as far behind it: the point into out[0..1]. False: none there (above the eaves, a gap).
 */
export function wallAt(
  tiles: TileManager,
  id: number,
  x: number,
  z: number,
  y: number,
  tx: number,
  tz: number,
  out: Float64Array,
): boolean {
  const d = Math.hypot(tx - x, tz - z);
  if (d < 0.5) return false;
  const ux = (tx - x) / d;
  const uz = (tz - z) / d;
  const back = Math.min(3, d);
  const hit = cast(tiles, id, tx - ux * back, y, tz - uz * back, ux, 0, uz, back + 4);
  if (!hit) return false;
  out[0] = hit.point.x;
  out[1] = hit.point.z;
  return true;
}

/** The window of `hit`'s wall under the hit point, or null (blank wall, roof). Heights as in facade-shader.ts. */
function windowAt(hit: THREE.Intersection): FireSpot | null {
  const mesh = hit.object as THREE.Mesh;
  const v = mesh.userData.tile as TileView;
  const g = mesh.geometry;
  const { a, b, c } = hit.face!;
  if (g.getAttribute('aKind').getX(a) !== 0) return null;
  const E = g.getAttribute('aEdge');
  const role = E.getX(a) & 7;
  const bays = E.getY(a);
  if (!bays || role === 0 || role === 4) return null;
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('aFacade');
  va.fromBufferAttribute(pos, a);
  vb.fromBufferAttribute(pos, b);
  vc.fromBufferAttribute(pos, c);
  local.copy(hit.point).sub(v.group.position);
  if (!THREE.Triangle.getBarycoord(local, va, vb, vc, bary)) return null;
  const U = uv.getX(a) * bary.x + uv.getX(b) * bary.y + uv.getX(c) * bary.z;
  const V = uv.getY(a) * bary.x + uv.getY(b) * bary.y + uv.getY(c) * bary.z;
  let nx = hit.face!.normal.x;
  let nz = hit.face!.normal.z;
  const nl = Math.hypot(nx, nz);
  if (nl < 0.7) return null;
  nx /= nl;
  nz /= nl;
  if (nx * ray.ray.direction.x + nz * ray.ray.direction.z > 0) {
    nx = -nx;
    nz = -nz;
  }
  // which way along the wall the bays are counted
  const tx = -nz;
  const tz = nx;
  const db = (vb.x - va.x) * tx + (vb.z - va.z) * tz;
  const dc = (vc.x - va.x) * tx + (vc.z - va.z) * tz;
  const run = Math.abs(db) > Math.abs(dc) ? db * (uv.getX(b) - uv.getX(a)) : dc * (uv.getX(c) - uv.getX(a));
  const way = run < 0 ? -1 : 1;
  const R = v.records.image.data as Uint8Array;
  const o = g.getAttribute('aBuilding').getX(a) * TEXELS_PER_BUILDING * 4;
  const floors = Math.max(R[o + 15]!, 1);
  const gf = Math.max(R[o + 16]! * 0.1, 2.2);
  const st = Math.max(R[o + 17]! * 0.1, 2.2);
  const y = V - R[o + 33]! * 0.1;
  if (y < 0) return null;
  const hall = floors < 2 && gf > 6;
  const ground = y < gf || hall;
  const row = ground ? 0 : Math.floor((y - gf) / st);
  if (!ground && row >= floors - 1 && role !== 6) return null;
  const fh = ground ? gf : st;
  const bw = g.getAttribute('aEdgeLen').getX(a) / bays;
  const du = (Math.floor(U / bw) + 0.5) * bw - U;
  const w = Math.min(ground ? bw * 0.7 : bw * 0.55, ground ? 2.6 : 1.7);
  const h = fh * 0.56;
  const mid = (ground ? 0 : gf + row * st) + fh * 0.3 + h / 2;
  return {
    x: hit.point.x + tx * way * du + nx * OFF_WALL_M,
    y: hit.point.y + mid - y,
    z: hit.point.z + tz * way * du + nz * OFF_WALL_M,
    nx,
    nz,
    w,
    h,
    street: role === 1,
  };
}

/** Outward normal sign of ring `r` (x, z pairs): multiply (-ez, ex) by it. */
function outward(r: readonly number[]): number {
  let a = 0;
  const n = r.length >> 1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += r[2 * i]! * r[2 * j + 1]! - r[2 * j]! * r[2 * i + 1]!;
  }
  return a > 0 ? -1 : 1;
}

/**
 * At most `max` windows of building `id` in the order the fire takes them: from one on a lower floor up
 * and along the facade, some on its other sides. `y` is the ground, `height` the building's. Where the
 * building is not drawn as walls (a landmark model) the spots lie on its outline.
 */
export function windowSpots(
  tiles: TileManager,
  id: number,
  r: readonly number[],
  y: number,
  height: number,
  max: number,
): FireSpot[] {
  const n = r.length >> 1;
  if (n < 3) return [];
  let per = 0;
  for (let i = 0; i < n; i++)
    per += Math.hypot(r[2 * ((i + 1) % n)]! - r[2 * i]!, r[2 * ((i + 1) % n) + 1]! - r[2 * i + 1]!);
  const step = Math.max(2.2, per / COLS);
  const rows = Math.min(ROWS, Math.max(1, Math.floor(height / 3)));
  const sign = outward(r);
  const seen = new Set<string>();
  const real: FireSpot[] = [];
  const bare: FireSpot[] = [];
  for (let i = 0; i < n; i++) {
    const ax = r[2 * i]!;
    const az = r[2 * i + 1]!;
    const ex = r[2 * ((i + 1) % n)]! - ax;
    const ez = r[2 * ((i + 1) % n) + 1]! - az;
    const len = Math.hypot(ex, ez);
    if (len < 1.5) continue;
    const nx = (-ez / len) * sign;
    const nz = (ex / len) * sign;
    const m = Math.max(1, Math.round(len / step));
    for (let k = 0; k < m; k++) {
      const f = (k + 0.5) / m;
      const px = ax + ex * f;
      const pz = az + ez * f;
      for (let q = 0; q < rows; q++) {
        const py = y + 2 + (q * Math.max(height - 3, 0)) / rows;
        const hit = cast(tiles, id, px + nx * OUT_M, py, pz + nz * OUT_M, -nx, 0, -nz, OUT_M + IN_M);
        if (!hit) continue;
        const s = windowAt(hit);
        if (!s) continue;
        const key = `${Math.round(s.x * 2)},${Math.round(s.y * 2)},${Math.round(s.z * 2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        real.push(s);
      }
      for (let q = 0; q < rows; q++)
        bare.push({ x: px + nx * 0.3, y: y + 2 + q * 3.2, z: pz + nz * 0.3, nx, nz, w: 1.3, h: 1.8 });
    }
  }
  const all = real.length >= 3 ? real : bare;
  if (!all.length) return all;
  // it begins on one of the lower floors, on the street where there is one
  all.sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z);
  const front = all.some((s) => s.street) ? all.filter((s) => s.street) : all;
  const o = front[Math.floor(front.length * (0.2 + 0.35 * fract(id * 0.618)))]!;
  const far = (s: FireSpot): number => {
    const dy = s.y - o.y;
    // (it climbs faster than it creeps along, and hardly goes down)
    return (
      Math.hypot(s.x - o.x, s.z - o.z) +
      (dy > 0 ? 0.7 * dy : -2.5 * dy) +
      (o.street && !s.street ? YARD_M : 0)
    );
  };
  const near = all.slice().sort((a, b) => far(a) - far(b));
  const out = near.splice(0, Math.round(max * NEAR_SHARE));
  // the others spread evenly over the rest
  const left = max - out.length;
  const every = Math.max(1, near.length / left);
  for (let k = 0; k < left && Math.floor(k * every) < near.length; k++)
    out.push(near[Math.floor(k * every)]!);
  return out;
}

/** `max` spots on the roof of building `id` round (x, z), within `half` m. */
export function roofSpots(
  tiles: TileManager,
  id: number,
  x: number,
  z: number,
  half: number,
  y: number,
  height: number,
  max: number,
): FireSpot[] {
  const out: FireSpot[] = [];
  for (let k = 0; k < max * 3 && out.length < max; k++) {
    const a = k * 2.399963 + fract(id * 0.37) * 6.28;
    const d = half * 0.85 * Math.sqrt((k + 0.4) / (max * 1.6));
    const px = x + Math.cos(a) * d;
    const pz = z + Math.sin(a) * d;
    const top = roofAt(tiles, id, px, pz, y + height + 40);
    if (Number.isNaN(top)) continue;
    out.push({ x: px, y: top, z: pz, nx: 0, nz: 0, w: 3.2, h: 1 });
  }
  while (out.length < max) {
    const a = out.length * 2.4;
    out.push({
      x: x + Math.cos(a) * half * 0.4,
      y: y + height * 0.95,
      z: z + Math.sin(a) * half * 0.4,
      nx: 0,
      nz: 0,
      w: 3.2,
      h: 1,
    });
  }
  return out;
}

export function fract(v: number): number {
  return v - Math.floor(v);
}
