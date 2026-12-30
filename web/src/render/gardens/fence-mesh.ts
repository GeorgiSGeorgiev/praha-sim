// The fences of one square as instances of two boxes: the body between two posts (with its masonry foot as a
// second one) and the posts. Every piece stands on the ground as it is drawn.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { FENCE, FENCES, GATE, points, WICKET, type GardenSquare } from './style';

/** The same shape with every corner stored, and worked out by the graphics chip, only once. */
export const shareCorners = (g: THREE.BufferGeometry): THREE.BufferGeometry => mergeVertices(g, 1e-5);

/** A box 0…1 along x, 0…1 up, −0.5…0.5 across, open below; `ends` closes its ends. */
function box(ends: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const quad = (p: readonly (readonly number[])[], n: readonly number[]): void => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[k]!);
      nor.push(...n);
    }
  };
  quad([[0, 0, 0.5], [1, 0, 0.5], [1, 1, 0.5], [0, 1, 0.5]], [0, 0, 1]); // prettier-ignore
  quad([[1, 0, -0.5], [0, 0, -0.5], [0, 1, -0.5], [1, 1, -0.5]], [0, 0, -1]); // prettier-ignore
  quad([[0, 1, 0.5], [1, 1, 0.5], [1, 1, -0.5], [0, 1, -0.5]], [0, 1, 0]); // prettier-ignore
  if (ends) {
    quad([[1, 0, 0.5], [1, 0, -0.5], [1, 1, -0.5], [1, 1, 0.5]], [1, 0, 0]); // prettier-ignore
    quad([[0, 0, -0.5], [0, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5]], [-1, 0, 0]); // prettier-ignore
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return shareCorners(g);
}

export const bodyBox = box(true);
/** Without ends, for the long bands far away. */
export const farBox = box(false);

const FOOT_M = 0.25; // into the ground
/** Part of a fence a box is: its body, its foot, a post. */
export const PART = { body: 0, foot: 1, post: 2 } as const;
/** a.xz b.xz · bottom at a and b, top at a and b · thickness, style + 100·part, tone, metres along the run. */
const ROW = 12;

/** Takes over the vertices of a shape that many meshes share. */
export function borrow(g: THREE.BufferGeometry, shape: THREE.BufferGeometry, names: readonly string[]): void {
  for (const n of names) g.setAttribute(n, shape.getAttribute(n));
  g.setIndex(shape.index);
  g.userData.borrowed = names;
}

/** Frees a geometry but not what it borrowed: three.js deletes the buffers of every attribute it holds, and the
 * other meshes of the shape would draw from nothing (WebGL: "no buffer is bound to enabled attribute"). */
export function release(g: THREE.BufferGeometry): void {
  for (const n of (g.userData.borrowed as string[] | undefined) ?? []) g.deleteAttribute(n);
  if (g.userData.borrowed) g.setIndex(null);
  g.dispose();
}

export class Boxes {
  rows: number[] = [];
  push(...r: number[]): void {
    this.rows.push(...r);
  }
  get count(): number {
    return this.rows.length / ROW;
  }
  /** `born`: when it was first laid (s): it dissolves in from then. */
  mesh(
    shape: THREE.BufferGeometry,
    mat: THREE.Material,
    depth: THREE.Material | null,
    born: number,
  ): THREE.Mesh | null {
    const n = this.count;
    if (!n) return null;
    const g = new THREE.InstancedBufferGeometry();
    borrow(g, shape, ['position', 'normal']);
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(this.rows), ROW);
    ['aSeg', 'aLevel', 'aLook'].forEach((name, i) =>
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, 4 * i)),
    );
    // (one value for the whole mesh)
    g.setAttribute('aBorn', new THREE.InstancedBufferAttribute(new Float32Array([born]), 1, false, 1e6));
    g.instanceCount = n;
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    const r = this.rows;
    for (let i = 0; i < r.length; i += ROW) {
      b.expandByPoint(v.set(r[i]!, r[i + 4]!, r[i + 1]!)).expandByPoint(
        v.set(r[i + 2]!, r[i + 7]!, r[i + 3]!),
      );
    }
    g.boundingSphere = b.expandByScalar(1).getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    if (depth) {
      m.castShadow = true;
      m.customDepthMaterial = depth;
    }
    return m;
  }
}

export interface FenceParts {
  solid: Boxes;
  open: Boxes;
  posts: Boxes;
}

/** One straight stretch: a.xz b.xz, metres along the run, style (with gate), height, tone, 1 at the run's end. */
export type Stretch = readonly [number, number, number, number, number, number, number, number, number];

export function stretches(d: GardenSquare): Stretch[] {
  const out: Stretch[] = [];
  for (const r of d.runs) {
    const p = points(r, 4, d.x, d.z);
    let along = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const [ax, az, bx, bz] = [p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l >= 0.02) out.push([ax, az, bx, bz, along, r[0]!, r[1]! / 100, r[2]!, k + 5 > p.length ? 1 : 0]);
      along += l;
    }
  }
  return out;
}

const FAR_STEP_M = 14;
const STEEP_M = 1.1;
type Ground = (x: number, z: number) => number;

/** Lays stretches on the ground, with foot, posts and gates; false while the ground there is missing. */
export function layNear(list: readonly Stretch[], ground: Ground, out: FenceParts): boolean {
  for (const [ax, az, bx, bz, along, kind, h, tone, end] of list) {
    const style = kind & 31;
    const gate = (kind & (GATE | WICKET)) > 0;
    const look = FENCES[style] ?? FENCES[FENCE.mesh]!;
    const l = Math.hypot(bx - ax, bz - az);
    const n = gate ? 1 : Math.max(1, Math.round(l / look.step));
    const post = look.post ?? (gate ? ([0.12, 0.05] as const) : null);
    const foot = gate ? undefined : look.foot;
    const lift = gate ? 0.06 : foot ? foot[0] - 0.03 : -FOOT_M;
    const [ux, uz] = post ? [((bx - ax) / l) * (post[0] / 2), ((bz - az) / l) * (post[0] / 2)] : [0, 0];
    let [x0, z0, y0] = [ax, az, ground(ax, az)];
    for (let s = 0; s < n; s++) {
      const t1 = (s + 1) / n;
      const [x1, z1] = [ax + (bx - ax) * t1, az + (bz - az) * t1];
      const y1 = ground(x1, z1);
      if (Number.isNaN(y0) || Number.isNaN(y1)) return false;
      // (down a steep bank even a stepped wall follows the ground)
      const level = (look.stepped || gate) && Math.abs(y1 - y0) < STEEP_M;
      const [b0, b1] = level ? [Math.max(y0, y1), Math.max(y0, y1)] : [y0, y1];
      const at = along + (l * s) / n;
      const [low0, low1] = gate || foot ? [b0, b1] : [y0, y1];
      const list2 = look.open ? out.open : out.solid;
      list2.push(
        x0,
        z0,
        x1,
        z1,
        low0 + lift,
        low1 + lift,
        b0 + h,
        b1 + h,
        gate ? 0.05 : look.thick,
        kind,
        tone,
        at,
      );
      if (foot)
        out.solid.push(
          x0,
          z0,
          x1,
          z1,
          y0 - FOOT_M,
          y1 - FOOT_M,
          b0 + foot[0],
          b1 + foot[0],
          foot[1],
          kind + 100,
          tone,
          at,
        );
      if (post) {
        const put = (x: number, z: number, y: number, top: number): void => {
          const t = top + h + post[1];
          out.posts.push(
            x - ux,
            z - uz,
            x + ux,
            z + uz,
            y - FOOT_M,
            y - FOOT_M,
            t,
            t,
            post[0],
            style + 200,
            tone,
            at,
          );
        };
        put(x0, z0, y0, b0);
        if (s === n - 1 && end) put(x1, z1, y1, b1);
      }
      [x0, z0, y0] = [x1, z1, y1];
    }
  }
  return true;
}

/** The simple form for far away: long bands, no posts; what one sees through leaves only its foot. */
export function layFar(list: readonly Stretch[], ground: Ground, out: Boxes): boolean {
  for (const [ax, az, bx, bz, along, kind, h, tone] of list) {
    const look = FENCES[kind & 31] ?? FENCES[FENCE.mesh]!;
    const high = look.open ? (look.foot?.[0] ?? 0) : h;
    if (!high) continue;
    const l = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(l / FAR_STEP_M));
    for (let s = 0; s < n; s++) {
      const [t0, t1] = [s / n, (s + 1) / n];
      const [x0, z0, x1, z1] = [
        ax + (bx - ax) * t0,
        az + (bz - az) * t0,
        ax + (bx - ax) * t1,
        az + (bz - az) * t1,
      ];
      const [y0, y1] = [ground(x0, z0), ground(x1, z1)];
      if (Number.isNaN(y0) || Number.isNaN(y1)) return false;
      const thick = look.open ? look.foot![1] : look.thick;
      out.push(
        x0,
        z0,
        x1,
        z1,
        y0 - FOOT_M,
        y1 - FOOT_M,
        y0 + high,
        y1 + high,
        thick,
        kind + (look.open ? 100 : 0),
        tone,
        along + l * t0,
      );
    }
  }
  return true;
}
