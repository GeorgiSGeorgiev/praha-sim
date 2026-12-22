// A race in the city (user 2026-12-22): one course from the start to the finish (pipeline pack/course.py),
// fenced on both sides, with fans behind the fences and gantries at both ends. The runners walk up to the
// start from the side, wait for the gun, stream off, slow to a walk behind the finish and leave to the side.
// Nobody appears or goes in view: a runner on the course joins it where the camera does not look, and when
// the race is over those in view run on until they are out of it. Fences stay as long as they can be seen.
// How many there are and how they behave is made up (the real race has thousands).
import * as THREE from 'three';
import type { Path } from './crowd-place';
import { SHIRTS, type CrowdProps, POSE } from './crowd-props';
import { FAN_SIGNS, FENCE_M, RALLY_SIGNS } from './crowd-shapes';
import { clamp01, hash, PEOPLE_M, shownAt, wave } from './crowd-util';
import { barred, NO_FANS, NO_FENCE } from './race-clear';
import { Gantry } from './race-shapes';

/** Metres between two points of a course (course.ts STEP_M, course.py). */
export const STEP = 8;
/** The start line lies this far after the course's first point, the finish line this far before its last. */
const START_M = 48;
const FINISH_M = 64;
/** Seconds (agent time) after which the gun goes off; the runners at the start stand there by then. */
const GUN_S = 40;
const STARTERS = 90;
const RUNNERS_PER_M = 0.42;
const RUN_MPS: readonly [number, number] = [2.7, 4.3];
const WALK_MPS = 1.35;
/** Runners and fans come from this far beside the course (m). */
const SIDE_M = 8;
const FANS_PER_M = 0.55;
const FAN_FROM_M = 9;
const FANS_COME_S = 35;
/** When it is over: fans go within this long (s), then the fences come down; all is gone after GONE_S. */
const FANS_GO_S = 30;
const DOWN_S = 42;
export const GONE_S = 62;
/** Fences fade in over the last metres of this distance from the camera; bars only near it (m). */
const FENCE_STEP = FENCE_M + 0.05;
const FENCE_FAR_M = 620;
const FENCE_EDGE_M = 140;
const BARS_M = 170;
const BARS_EDGE_M = 60;
/** Boards instead of fences this near the start and finish lines (m). */
const BOARDS_M = 34;
/** Deeper than this under the street (m) the course is in a tunnel: nothing stands there to be seen. */
const DEEP_M = 2.5;
/** A race hour runs as fast as the city's clock: this many seconds on the clock per second here. */
const CLOCK_RATE = 60;

/** Ground height for (x, z); y: the course's own height there (NaN: on the terrain). */
export type Ground = (x: number, z: number, y: number) => number;

export class Race {
  private readonly m: number;
  private readonly n: number;
  /** Per runner of the stream: speed, place in their round at the gun, how far across; whether they run. */
  private readonly v: Float32Array;
  private readonly p0: Float32Array;
  private readonly lat: Float32Array;
  private readonly on: Uint8Array;
  /** Where fences and fans would stand in the course's own way (race-clear.ts). */
  private readonly bar: Uint8Array;
  private readonly startOn = new Uint8Array(STARTERS).fill(1);
  private readonly gates: Gantry[] = [];
  private readonly at = new Float64Array(5);
  private readonly frustum = new THREE.Frustum();
  private readonly pv = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 2.5);
  private readonly eye = new THREE.Vector3();

  constructor(
    readonly p: Path,
    private readonly ground: Ground,
  ) {
    this.m = (p.n - 1) * STEP;
    this.n = this.m > START_M + FINISH_M + 100 ? Math.floor(this.m * RUNNERS_PER_M) : 0;
    this.v = new Float32Array(this.n);
    this.p0 = new Float32Array(this.n);
    this.lat = new Float32Array(this.n);
    this.on = new Uint8Array(this.n);
    this.bar = barred(p, STEP, FENCE_STEP / 2, FENCE_STEP);
    for (let i = 0; i < this.n; i++) {
      this.v[i] = speedOf(i);
      this.p0[i] = hash(i, 31);
      this.lat[i] = 1.7 * hash(i, 7) - 0.85;
    }
  }

  /** The point s metres along: x, z, height or NaN, heading, half width. */
  private point(s: number): Float64Array {
    const p = this.p;
    const u = s / STEP;
    const k = Math.min(Math.max(Math.floor(u), 0), p.n - 2);
    const f = clamp01(u - k);
    const o = this.at;
    o[0] = p.x[k]! + (p.x[k + 1]! - p.x[k]!) * f;
    o[1] = p.z[k]! + (p.z[k + 1]! - p.z[k]!) * f;
    o[2] = p.y[k]! + (p.y[k + 1]! - p.y[k]!) * f;
    if (Number.isNaN(o[2])) o[2] = f < 0.5 ? p.y[k]! : p.y[k + 1]!;
    o[3] = Math.atan2(p.z[k + 1]! - p.z[k]!, p.x[k + 1]! - p.x[k]!);
    // round a corner, not at a stroke
    const j = Math.min(Math.max(f < 0.5 ? k - 1 : k + 1, 0), p.n - 2);
    const h2 = Math.atan2(p.z[j + 1]! - p.z[j]!, p.x[j + 1]! - p.x[j]!);
    o[3] += Math.atan2(Math.sin(h2 - o[3]), Math.cos(h2 - o[3])) * Math.abs(f - 0.5);
    o[4] = p.half[k]! + (p.half[k + 1]! - p.half[k]!) * f;
    return o;
  }

  /** The camera of this frame (which places it sees, how far they are). */
  look(camera: THREE.Camera): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
  }

  private far(x: number, y: number, z: number): number {
    const e = this.eye;
    return Math.hypot(x - e.x, (Number.isNaN(y) ? 0 : y) - e.y, z - e.z);
  }

  private inView(x: number, y: number, z: number): boolean {
    this.ball.center.set(x, y + 1, z);
    return this.frustum.intersectsSphere(this.ball);
  }

  /** The runners; `t`: seconds since it began, `live`: it goes on, `over`: seconds since it ended. */
  run(P: CrowdProps, t: number, live: boolean, over: number): void {
    const gun = t - GUN_S;
    const walkIn = START_M / WALK_MPS;
    const racing = this.m - START_M - FINISH_M;
    const reach = PEOPLE_M + STEP;
    const ex = this.eye.x;
    const ez = this.eye.z;
    const X = this.p.x;
    const Z = this.p.z;
    const late = clamp01((GONE_S - over) / 3);
    for (let i = 0; i < this.n; i++) {
      const v = this.v[i]!;
      if (gun <= 0) break;
      // one round, in metres at their running speed: walking up, racing, walking off
      const round = v * walkIn + racing + (v * FINISH_M) / WALK_MPS;
      const p = (this.p0[i]! * round + v * gun) % round;
      let s: number;
      let walk = true;
      if (p < v * walkIn) s = (p / v) * WALK_MPS;
      else if (p < v * walkIn + racing) {
        s = START_M + p - v * walkIn;
        walk = false;
      } else s = this.m - FINISH_M + ((p - v * walkIn - racing) / v) * WALK_MPS;
      const k = Math.min(Math.floor(s / STEP), this.p.n - 2);
      const dx = X[k]! - ex;
      const dz = Z[k]! - ez;
      const near = dx * dx + dz * dz < reach * reach;
      if (!near) {
        this.on[i] = live ? 1 : 0;
        continue;
      }
      if (!this.on[i] && !live) continue;
      const o = this.point(s);
      const wide = o[4]! - 0.7;
      let lat = wide * this.lat[i]! + 0.25 * Math.sin(t * 0.23 + i);
      let hi = 1;
      const side = this.lat[i]! < 0 ? -1 : 1;
      if (s < 12) {
        lat += side * SIDE_M * (1 - s / 12);
        hi = clamp01(s / 3);
      } else if (s > this.m - 14) {
        lat += side * SIDE_M * (1 - (this.m - s) / 14);
        hi = clamp01((this.m - s) / 3);
      }
      const h = o[3]!;
      const x = o[0]! - Math.sin(h) * lat;
      const z = o[1]! + Math.cos(h) * lat;
      const y = this.ground(x, z, o[2]!);
      if (Number.isNaN(y)) continue;
      const d = this.far(x, y, z);
      if (!this.on[i]) {
        // joins where nobody looks, or walks up to the start
        if (s < 2 || !this.inView(x, y, z) || d > PEOPLE_M) this.on[i] = 1;
        else continue;
      } else if (!live && !this.inView(x, y, z)) {
        this.on[i] = 0;
        continue;
      }
      hi *= shownAt(d, hash(i, 41)) * late;
      const step = walk ? 8 : 7.2 + v * 0.9;
      P.person(P.runners, x, y, z, h, walk ? POSE.walk : POSE.run, step, i, hi);
    }
    this.starters(P, t, live, late);
  }

  /** Those who wait before the start line: they walk in, stand, and are off at the gun, front rows first. */
  private starters(P: CrowdProps, t: number, live: boolean, late: number): void {
    if (!this.n) return;
    for (let i = 0; i < STARTERS; i++) {
      if (!this.startOn[i]) continue;
      const slot = START_M - 2 - ((i + hash(i, 51)) / STARTERS) * 26;
      const row = (START_M - slot) / 2.2;
      const go = t - GUN_S - row;
      const v = speedOf(i * 7 + 3);
      // (up to speed over the first seconds)
      const s = slot + (go <= 0 ? 0 : go < 3 ? (v * go * go) / 6 : v * (go - 1.5));
      if (s > this.m - FINISH_M) {
        this.startOn[i] = 0;
        continue;
      }
      const o = this.point(s);
      const away = Math.max(0, SIDE_M + 3 - Math.max(0, t - hash(i, 52) * 24) * WALK_MPS);
      const l = 1.8 * hash(i, 53) - 0.9;
      const side = l < 0 ? -1 : 1;
      const lat = (o[4]! - 0.6) * l + side * away;
      const h = o[3]!;
      const x = o[0]! - Math.sin(h) * lat;
      const z = o[1]! + Math.cos(h) * lat;
      const y = this.ground(x, z, o[2]!);
      if (Number.isNaN(y)) continue;
      const d = this.far(x, y, z);
      if ((!live || go > 60) && (d > PEOPLE_M || !this.inView(x, y, z))) {
        this.startOn[i] = 0;
        continue;
      }
      const hi = clamp01((SIDE_M + 3 - away) / 2) * shownAt(d, hash(i, 54)) * late;
      const pose = go > 0 ? POSE.run : away > 0.05 ? POSE.walk : POSE.stand;
      const look = pose === POSE.walk ? h - (side * Math.PI) / 2 : h;
      P.person(P.runners, x, y, z, look, pose, pose === POSE.run ? 7.2 + v * 0.9 : 8, i * 3, hi);
    }
  }

  /** Whether fences or fans are still being put up, coming, or going. */
  moving(t: number, live: boolean): boolean {
    return !live || t < FANS_COME_S + FAN_FROM_M / WALK_MPS + 1;
  }

  /** How far up the fence number i is (0–1): put up and taken down one after the other. */
  private up(i: number, t: number, over: number): number {
    const r = hash(i, 61);
    return Math.min(clamp01((t - r * 9) / 1.6), over > 0 ? clamp01((DOWN_S + r * 12 - over) / 1.6) : 1);
  }

  fences(P: CrowdProps, t: number, over: number): void {
    this.stand(P, t, over);
    const step = FENCE_STEP;
    const reach = FENCE_FAR_M + STEP;
    for (let s = step / 2, i = 0; s < this.m; s += step, i++) {
      const k = Math.min(Math.floor(s / STEP), this.p.n - 2);
      const dx = this.p.x[k]! - this.eye.x;
      const dz = this.p.z[k]! - this.eye.z;
      if (dx * dx + dz * dz > reach * reach || this.gap(s)) continue;
      const o = this.point(s);
      const h = o[3]!;
      const x0 = o[0]!;
      const z0 = o[1]!;
      const y0 = o[2]!;
      const lat = o[4]! + 0.1;
      const boards = Math.min(Math.abs(s - START_M), Math.abs(s - this.m + FINISH_M)) < BOARDS_M;
      for (const side of [-1, 1]) {
        if (this.bar[2 * i + (side > 0 ? 1 : 0)]! & NO_FENCE) continue;
        const x = x0 - Math.sin(h) * lat * side;
        const z = z0 + Math.cos(h) * lat * side;
        const y = this.ground(x, z, y0);
        if (Number.isNaN(y) || this.deep(x, z, y0)) continue;
        const d = this.far(x, y, z);
        const high = this.up(i * 2 + side, t, over) * clamp01((FENCE_FAR_M - d) / FENCE_EDGE_M);
        if (boards) P.board(x, y, z, h, high, (i >> 1) + (side > 0 ? 2 : 0));
        else P.fence(x, y, z, h, high, clamp01((BARS_M - d) / BARS_EDGE_M));
      }
    }
  }

  /** The runners come in and leave through a gap at each end of the course. */
  private gap(s: number): boolean {
    return s < 13 || s > this.m - 15;
  }

  private deep(x: number, z: number, y0: number): boolean {
    return !Number.isNaN(y0) && this.ground(x, z, NaN) - y0 > DEEP_M;
  }

  /** Fans behind the fences, in clusters, thicker by the start and finish. */
  fans(P: CrowdProps, t: number, over: number): void {
    const step = FENCE_STEP;
    const reach = PEOPLE_M + STEP;
    for (let s = step / 2, i = 0; s < this.m; s += step, i++) {
      const c = Math.min(Math.floor(s / STEP), this.p.n - 2);
      const dx = this.p.x[c]! - this.eye.x;
      const dz = this.p.z[c]! - this.eye.z;
      if (dx * dx + dz * dz > reach * reach || this.gap(s)) continue;
      const o = this.point(s);
      const x0 = o[0]!;
      const z0 = o[1]!;
      const y0 = o[2]!;
      const h = o[3]!;
      const half = o[4]!;
      if (this.deep(x0, z0, y0)) continue;
      const line = Math.min(Math.abs(s - START_M), Math.abs(s - this.m + FINISH_M));
      for (const side of [-1, 1]) {
        if (this.bar[2 * i + (side > 0 ? 1 : 0)]! & NO_FANS) continue;
        const thick = FANS_PER_M * (0.35 + 0.9 * wave(s / 23 + side * 5) + 1.6 * Math.exp(-line / 45));
        const n = Math.floor(thick * step + hash(i, side + 3));
        for (let k = 0; k < n; k++) {
          const a = i * 4 + k + (side > 0 ? 50_000 : 0);
          const come = Math.max(0, FAN_FROM_M - Math.max(0, t - hash(a, 7) * FANS_COME_S) * WALK_MPS);
          const gone = Math.max(0, over - hash(a, 8) * FANS_GO_S) * WALK_MPS;
          const off = Math.min(Math.max(come, gone), FAN_FROM_M);
          if (off >= FAN_FROM_M) continue;
          const lat = (half + 0.6 + 1.1 * hash(a, 2) * hash(a, 6) + off) * side;
          const along = (hash(a, 1) - 0.5) * step;
          const x = x0 + Math.cos(h) * along - Math.sin(h) * lat;
          const z = z0 + Math.sin(h) * along + Math.cos(h) * lat;
          const y = this.ground(x, z, y0);
          if (Number.isNaN(y)) continue;
          const hi = clamp01((FAN_FROM_M - off) / 3) * shownAt(this.far(x, y, z), hash(a, 9));
          if (hi <= 0) continue;
          const there = off < 0.05;
          const inward = h - (side * Math.PI) / 2;
          const look = there ? inward + (hash(a, 3) - 0.5) * 0.7 : gone > 0 ? inward + Math.PI : inward;
          const w = hash(a, 4);
          const pose = !there
            ? POSE.walk
            : w < 0.12
              ? POSE.hold
              : w < 0.62
                ? POSE.cheer
                : w < 0.75
                  ? POSE.photo
                  : POSE.stand;
          P.person(P.people, x, y, z, look, pose, there ? 4 + 3 * hash(a, 5) : 8, a, hi);
          if (!there) continue;
          if (w < 0.05) P.sign(x, y, z, look, RALLY_SIGNS + (a % FAN_SIGNS), hi);
          else if (w < 0.12) P.flag(x, y, z, look, a, hi);
        }
      }
    }
    this.officials(P, t, over);
  }

  /** Officials in yellow by both lines. */
  private officials(P: CrowdProps, t: number, over: number): void {
    for (let i = 0; i < 8; i++) {
      const o = this.point((i & 1 ? this.m - FINISH_M : START_M) + (i & 2 ? 2 : -2.5));
      const side = i & 4 ? 1 : -1;
      const h = o[3]!;
      const lat = side * (o[4]! - 0.35);
      const x = o[0]! - Math.sin(h) * lat;
      const z = o[1]! + Math.cos(h) * lat;
      const y = this.ground(x, z, o[2]!);
      if (Number.isNaN(y)) continue;
      const hi = this.up(i, t, over) * shownAt(this.far(x, y, z), 0.05);
      P.person(P.people, x, y, z, h - (side * Math.PI) / 2, POSE.stand, 3, 2, hi, SHIRTS);
    }
  }

  /** The gantries over the start and finish lines, inflated as the race is set up. */
  private stand(P: CrowdProps, t: number, over: number): void {
    if (!this.n) return;
    [START_M, this.m - FINISH_M].forEach((s, k) => {
      const o = this.point(s);
      const y = this.ground(o[0]!, o[1]!, o[2]!);
      if (Number.isNaN(y)) return;
      let g = this.gates[k];
      if (!g) {
        g = this.gates[k] = new Gantry(o[4]! + 0.2, k ? 'CÍL' : 'START', P.mat);
        P.scene.add(g.mesh);
      }
      g.mesh.position.set(o[0]!, y, o[1]!);
      g.mesh.rotation.y = -o[3]!;
      const up = Math.min(clamp01(t / 7), clamp01((DOWN_S + 12 - over) / 5));
      g.mesh.scale.y = Math.max(up, 0.001);
      g.mesh.visible = up > 0;
    });
  }

  /** The race clocks. */
  clock(t: number): void {
    for (const g of this.gates) g.clock(Math.max(0, t - GUN_S) * CLOCK_RATE);
  }

  dispose(): void {
    for (const g of this.gates) g.dispose();
    this.gates.length = 0;
  }
}

/** Few fast ones, many slower ones (m/s). */
function speedOf(i: number): number {
  const r = hash(i, 0);
  return RUN_MPS[0] + (RUN_MPS[1] - RUN_MPS[0]) * r * r;
}
