// The chairlift from the lower to the upper part of the zoo: two stations, their pylons, a rope that goes round, chairs
// that hang from it and people on some of them. Ends, rise, number of chairs and hours are real (zoo_visit.yaml); one
// person sits on each (OpenStreetMap); their look is an estimate.
import type * as THREE from 'three';
import { KIND, kindLook, type KindLook } from '../../sim/kinds';
import { ModelBatch } from '../agents/batch';
import { fixed, GeoBuilder } from '../agents/geo-builder';
import type { PeopleBatch } from '../agents/people-batch';
import { personOf } from '../agents/wardrobe';
import { JACKETS, LEGS, SHIRTS } from '../fx/crowd-props';
import { shownAt } from '../fx/crowd-util';
import type { GroundAt } from './barriers';
import { MAT, type Solid, type V3 } from './build';
import type { ZooFile } from './data';
import { roof } from './furniture';

/** Half the distance between the two ropes (m), and how high they are over the ground at the stations. */
const HALF = 1.5;
const LOW_M = 3.1;
const HANG_M = 2.55;
const SPEED = 0.7;
/** The least there is between a chair's foot board and the ground (m). */
const CLEAR_M = 1.7;
const CHAIR: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0, sprite: 0 };
const GREY = new Float32Array([0.05, 0.16, 0.1]);

/** Heights of the rope over sea level at stations and pylons, so that the chairs clear the ground. */
export function supports(zoo: ZooFile, g: GroundAt): [number, number][] | null {
  const [ax, az, bx, bz] = zoo.lift.ends as [number, number, number, number];
  const at = (u: number): number => g(ax + (bx - ax) * u, az + (bz - az) * u);
  const pts: [number, number][] = [0, ...zoo.lift.pylons, 1].map((u) => [
    u,
    at(u) + (u === 0 || u === 1 ? LOW_M : 6),
  ]);
  for (let turn = 0; turn < 30; turn++) {
    let low = 0;
    let where = 1;
    for (let u = 0.04; u < 0.97; u += 0.02) {
      const miss = at(u) + HANG_M + CLEAR_M - ropeAt(pts, u);
      if (miss <= low) continue;
      low = miss;
      for (let i = 1; i < pts.length - 1; i++)
        if (Math.abs(pts[i]![0] - u) < Math.abs(pts[where]![0] - u) || i === 1) where = i;
    }
    if (!(low > 0.02)) break;
    pts[where]![1] += low;
  }
  return pts.some((p) => Number.isNaN(p[1])) ? null : pts;
}

/** Height of the rope at a share of the line; it sags a little between two supports. */
export function ropeAt(pts: readonly (readonly [number, number])[], u: number): number {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    if (u > b[0] && i < pts.length - 1) continue;
    const t = (u - a[0]) / (b[0] - a[0]);
    return a[1] + (b[1] - a[1]) * t - 1.3 * t * (1 - t) * (b[0] - a[0]) * 2;
  }
  return pts[0]![1];
}

/** Stations, pylons and rope, into the still mesh. */
export function liftWorks(S: Solid, zoo: ZooFile, g: GroundAt): void {
  const pts = supports(zoo, g);
  if (!pts) return;
  const [ax, az, bx, bz] = zoo.lift.ends as [number, number, number, number];
  const len = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
  const p = (u: number, side: number, y: number): V3 => [
    ax + ux * len * u - uz * side,
    y,
    az + uz * len * u + ux * side,
  ];
  S.paint(0x4c5355, MAT.steel);
  for (const [i, u] of zoo.lift.pylons.entries()) {
    const top = pts[i + 1]![1];
    const y = g(...([p(u, 0, 0)[0], p(u, 0, 0)[2]] as [number, number]));
    S.pole(p(u, 0, y - 0.6), p(u, 0, top + 0.25), 0.2, 0.15, 10);
    S.pole(p(u, -HALF - 0.25, top + 0.25), p(u, HALF + 0.25, top + 0.25), 0.1, 0.1, 6);
    for (const side of [-HALF, HALF])
      S.pole(p(u - 0.009, side, top + 0.02), p(u + 0.009, side, top + 0.02), 0.09, 0.09, 6);
    S.paint(0x8f8b82, MAT.concrete);
    const f = p(u, 0, 0);
    S.box(f[0], y - 0.5, f[2], 0, 1.3, 0.75, 1.3);
    S.paint(0x4c5355, MAT.steel);
  }
  for (const [k, u] of [0, 1].entries()) {
    const out = k ? 1 : -1;
    const y0 = pts[k ? pts.length - 1 : 0]![1] - LOW_M;
    const c = p(u + (out * 1.2) / len, 0, 0);
    // the wheel under a roof on four posts, and the booth beside it
    S.paint(0x4c5355, MAT.steel);
    S.pole([c[0], y0 - 0.4, c[2]], [c[0], y0 + LOW_M + 0.3, c[2]], 0.24, 0.24, 10);
    S.pole([c[0], y0 + LOW_M - 0.09, c[2]], [c[0], y0 + LOW_M + 0.09, c[2]], HALF, HALF, 20);
    hall(S, zoo, zoo.lift.halls[k]!, y0, [ux * out, uz * out], g);
  }
  S.paint(0x2c2d2e, MAT.steel);
  const N = 34;
  for (const side of [-HALF, HALF])
    for (let i = 0; i < N; i++)
      S.pole(
        p(i / N, side, ropeAt(pts, i / N)),
        p((i + 1) / N, side, ropeAt(pts, (i + 1) / N)),
        0.022,
        0.022,
        4,
      );
}

/** A station's house: its outline and dark gabled roof are OpenStreetMap's, the boards and posts an estimate. It is
 * open where the chairs come in, and seen through at half height on the other sides. */
function hall(
  S: Solid,
  zoo: ZooFile,
  h: readonly number[],
  y0: number,
  out: readonly [number, number],
  g: GroundAt,
): void {
  const [x, z, a, long, wide] = h as [number, number, number, number, number];
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const at = (u: number, v: number): V3 => [x + (c * u * long) / 2 - (s * v * wide) / 2, 0, z + (s * u * long) / 2 + (c * v * wide) / 2]; // prettier-ignore
  const eave = y0 + LOW_M + 0.75;
  const corners = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
  for (const [i, p] of corners.entries()) {
    const q = corners[(i + 1) % 4]!;
    const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
    // the side that looks along the line stays open
    const face =
      (((p[0] + q[0]) / 2 - x) * out[0] + ((p[2] + q[2]) / 2 - z) * out[1]) / (0.5 * Math.max(long, wide));
    const n = Math.max(1, Math.round(l / 3.2));
    for (let k = 0; k < n; k++) {
      const m = (t: number): V3 => [p[0] + (q[0] - p[0]) * t, 0, p[2] + (q[2] - p[2]) * t];
      const [e, f] = [m(k / n), m((k + 1) / n)];
      const lift = (w: V3, y: number): V3 => [w[0], y, w[2]];
      const low = Math.min(g(e[0], e[2]), y0) - 0.4;
      S.paint(0x6e5438, MAT.wood);
      S.pole(lift(e, low), lift(e, eave), 0.12, 0.12, 6);
      // (and where a path leads in)
      if (face < -0.3 || zoo.ways.some((w) => crosses(w, e, f))) continue;
      S.paint(0x8b6b49, MAT.wood, 0.95);
      const [ge, gf] = [g(e[0], e[2]), g(f[0], f[2])];
      S.board(lift(e, ge), lift(f, gf), -0.3, 1.1, 0.09);
    }
    S.paint(0x6e5438, MAT.wood);
    S.board([p[0], eave, p[2]], [q[0], eave, q[2]], -0.22, 0, 0.16);
  }
  S.paint(0x8a8478, MAT.concrete);
  const floor = corners.map((q): V3 => [q[0], Math.max(y0, g(q[0], q[2])) + 0.05, q[2]]);
  for (let i = 0; i < 4; i++) {
    const [p, q] = [floor[i]!, floor[(i + 1) % 4]!];
    S.board([p[0], p[1], p[2]], [q[0], q[1], q[2]], -0.5, 0, 0.2);
  }
  S.quad(floor[3]!, floor[2]!, floor[1]!, floor[0]!);
  S.quad(floor[0]!, floor[1]!, floor[2]!, floor[3]!);
  S.paint(0x3f4144, MAT.plain);
  // the ridge runs the long way; it is 1 m high (OpenStreetMap)
  if (long >= wide) roof(S, x, eave, z, a, long + 0.8, wide + 0.8, 1);
  else roof(S, x, eave, z, a + Math.PI / 2, wide + 0.8, long + 0.8, 1);
}

/** True where a line of x, z pairs crosses from a to b. */
function crosses(l: readonly number[], a: V3, b: V3): boolean {
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number): number =>
    Math.sign((qx - px) * (z - pz) - (qz - pz) * (x - px));
  for (let i = 0; i + 3 < l.length; i += 2) {
    const [px, pz, qx, qz] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
    if (side(px, pz, qx, qz, a[0], a[2]) === side(px, pz, qx, qz, b[0], b[2])) continue;
    if (side(a[0], a[2], b[0], b[2], px, pz) !== side(a[0], a[2], b[0], b[2], qx, qz)) return true;
  }
  return false;
}

function chairShape(): THREE.BufferGeometry {
  // the rope runs through the origin; x is where it goes
  const b = new GeoBuilder();
  b.set(1, fixed(0x3b4042));
  b.beam([0, 0.03, 0], [0, -0.5, 0.34], 0.045);
  b.beam([0, -0.5, 0.34], [-0.12, -1.55, 0.34], 0.045);
  b.beam([-0.12, -1.55, 0.34], [-0.12, -1.55, -0.26], 0.04);
  for (const z of [-0.26, 0.28]) {
    b.beam([-0.12, -1.55, z], [-0.05, -2.05, z], 0.035);
    b.beam([-0.05, -2.05, z], [0.4, -2.02, z], 0.035);
    b.beam([-0.09, -1.8, z], [0.36, -1.78, z], 0.03);
    b.beam([0.4, -2.02, z], [0.46, -2.5, z], 0.025);
  }
  b.beam([0.34, -1.78, -0.26], [0.34, -1.78, 0.28], 0.03);
  b.beam([0.46, -2.5, -0.26], [0.46, -2.5, 0.28], 0.05);
  b.set(1, null);
  b.box(-0.05, 0.4, -2.05, -2.0, -0.25, 0.27);
  b.beam([-0.1, -1.98, 0.01], [-0.17, -1.6, 0.01], 0.03);
  b.box(-0.17, -0.1, -1.95, -1.58, -0.24, 0.26);
  return b.build(1, 1, 1);
}

export class Lift {
  readonly chairs: ModelBatch;
  private s = 0;
  private v = 0;
  private pts: [number, number][] | null = null;
  private age = 0;
  private readonly look = kindLook(KIND.ped);

  constructor(
    private readonly zoo: ZooFile,
    scene: THREE.Scene,
  ) {
    this.chairs = new ModelBatch(zoo.lift.chairs, 'zoo-chairs', chairShape());
    scene.add(this.chairs.mesh);
  }

  /** `runs`: it is open; `busy` 0–1: how many chairs are taken. */
  update(
    dt: number,
    runs: boolean,
    busy: number,
    eye: THREE.Vector3,
    ground: GroundAt,
    up: number,
    people: PeopleBatch,
    warm: boolean,
  ): void {
    // prettier-ignore
    if (!this.pts || ++this.age % 240 === 0) this.pts = supports(this.zoo, ground) ?? this.pts;
    const { chairs, look, pts } = this;
    chairs.n = 0;
    // it starts and stops gently
    this.v +=
      Math.sign((runs ? SPEED : 0) - this.v) * Math.min(Math.abs((runs ? SPEED : 0) - this.v), 0.15 * dt);
    const [ax, az, bx, bz] = this.zoo.lift.ends as [number, number, number, number];
    const len = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const turn = Math.PI * HALF;
    const loop = 2 * len + 2 * turn;
    this.s = (this.s + this.v * dt) % loop;
    const n = this.zoo.lift.chairs;
    if (pts && up > 0)
      for (let i = 0; i < n; i++) {
        const s = (this.s + (loop * i) / n) % loop;
        let along: number;
        let side: number;
        let h = Math.atan2(uz, ux);
        let riding = true;
        if (s < len) [along, side] = [s, -HALF];
        else if (s < len + turn) {
          const a = (s - len) / HALF;
          [along, side, h] = [len + HALF * Math.sin(a), -HALF * Math.cos(a), h + a];
          riding = false;
        } else if (s < 2 * len + turn) [along, side, h] = [2 * len + turn - s, HALF, h + Math.PI];
        else {
          const a = (s - 2 * len - turn) / HALF;
          [along, side, h] = [-HALF * Math.sin(a), HALF * Math.cos(a), h + Math.PI + a];
          riding = false;
        }
        const u = Math.min(1, Math.max(0, along / len));
        const y = ropeAt(pts, u);
        const [x, z] = [ax + ux * along - uz * side, az + uz * along + ux * side];
        const on = up * shownAt(Math.hypot(x - eye.x, y - eye.y, z - eye.z), 520);
        if (on <= 0.01) continue;
        chairs.push(CHAIR, x, y, z, h, GREY, 0, 0, on);
        // more go up than down; one gets on and off near the stations
        const id = 88_000 + 7 * i + (side < 0 ? 0 : 3);
        const share = busy * (side < 0 ? 0.75 : 0.3);
        const ride = Math.min(1, (Math.min(along, len - along) - 2) / 1.5);
        if (!riding || ride <= 0 || (id * 0.618) % 1 > share || people.n >= people.capacity) continue;
        const tops = warm ? SHIRTS : JACKETS;
        people.push(look, x - 0.02 * Math.cos(h), y - 2.0 - 0.47, z, h, tops, (id * 7) % (tops.length / 3), 0, on * ride, personOf(id, true)); // prettier-ignore
        people.setPose(2, (id % 97) * 0.37, 0, LEGS, (id * 5) % (LEGS.length / 3));
      }
    chairs.commit();
  }

  /** For the checks: where on its way each is, and its speed (m/s). */
  stats(): { s: number; v: number } {
    return { s: this.s, v: this.v };
  }

  dispose(): void {
    this.chairs.mesh.removeFromParent();
    this.chairs.dispose();
  }
}
