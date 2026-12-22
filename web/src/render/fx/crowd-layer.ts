// The Marathon as a race and a demonstration as a crowd (user 2026-12-22: "visible closures, people running,
// fans around the track behind the barriers"; "people gather … flags and signs with written messages").
// The race: runners stream along the closed streets between two rows of fences, fans cheer behind them, an
// arch stands at the start and finish. The rally: people come walking from all sides and stand before a
// stage, with flags, signs and megaphones, and walk off when it is over. The simulation closes the streets
// and gives the course (sim/events/course.ts); these people are only drawn, near where one looks, in at most
// eight draws. How many there are and how they behave is made up (the real race has thousands).
import * as THREE from 'three';
import { COURSE_ROW } from '../../sim/events/course';
import { EVENT, type SimEvent } from '../../sim/protocol';
import { ROAD_LIFT } from '../surface';
import type { TileManager } from '../tiles/tile-manager';
import { frontOf, type Front, type Path } from './crowd-place';
import { CrowdProps, POSE } from './crowd-props';
import { archShape, FAN_SIGNS, FENCE_M, RALLY_SIGNS, stageShape } from './crowd-shapes';

/** Drawn this near where one looks (m), thinning out over the last metres. */
const NEAR_M = 230;
const EDGE_M = 30;
/** Everything standing is laid out again when one has moved this far (m), and at least this often (s). */
const MOVED_M = 8;
const AGAIN_S = 1.5;
/** Runners per metre of the course, their speeds (m/s); fans per metre and side. */
const RUNNERS_PER_M = 0.42;
const RUN_MPS: readonly [number, number] = [2.7, 4.3];
const FANS_PER_M = 0.55;
/** The rally: people, how far it reaches back from the stage and to each side (m). */
const RALLY = 330;
const RALLY_M = 58;
const RALLY_HW_M = 11;
/** They come within this long (s), from this far off (m), walking (m/s). */
const COME_S = 45;
const FROM_M = 34;
const WALK_MPS = 1.35;
const EASE_S = 2.5;

interface Event {
  id: number;
  race: boolean;
  x: number;
  z: number;
  live: boolean;
  /** 0–1: put up; seconds since it began, and since it ended. */
  up: number;
  t: number;
  over: number;
  paths: Path[] | null;
  big: THREE.Mesh | null;
  front: Front | null;
}

export class CrowdLayer {
  private readonly list: Event[] = [];
  private props: CrowdProps | null = null;
  private rev = -1;
  private laidX = Infinity;
  private laidZ = Infinity;
  private laidT = Infinity;
  private readonly at = new Float64Array(5);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly ask: (id: number) => Promise<unknown>,
  ) {}

  /** `dt`: seconds since the last frame (0 while paused); (tx, tz): where one looks. */
  update(dt: number, events: readonly SimEvent[], rev: number, tx: number, tz: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.read(events);
    }
    if (!this.list.length) return;
    const P = (this.props ??= new CrowdProps(this.scene));
    P.time.value = (P.time.value + dt) % 3600;
    P.runners.uTime.value = P.people.uTime.value = P.time.value;
    let moving = false;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const e = this.list[k]!;
      if (!e.paths) continue;
      const up = Math.min(Math.max(e.up + (e.live ? dt : -dt) / EASE_S, 0), 1);
      moving ||= up !== e.up;
      e.up = up;
      e.t += dt;
      if (!e.live) e.over += dt;
      // a rally: people still coming or going
      moving ||= !e.race && (e.t < COME_S + FROM_M / WALK_MPS || !e.live);
      if (!e.live && (e.race ? up === 0 : e.over > COME_S / 2 + FROM_M / WALK_MPS)) {
        this.drop(e);
        this.list.splice(k, 1);
        moving = true;
      }
    }
    P.runners.n = 0;
    for (const e of this.list) if (e.race && e.paths) this.run(P, e, tx, tz);
    P.runners.commit();
    this.laidT += dt;
    const far = Math.abs(tx - this.laidX) + Math.abs(tz - this.laidZ) > MOVED_M;
    if (moving || far || this.laidT > AGAIN_S) {
      this.laidX = tx;
      this.laidZ = tz;
      this.laidT = 0;
      P.clear();
      for (const e of this.list) {
        if (!e.paths) continue;
        if (e.race) this.fans(P, e, tx, tz);
        else this.rally(P, e, tx, tz);
        this.stand(P, e);
      }
      P.commit();
    }
  }

  private read(events: readonly SimEvent[]): void {
    for (const e of this.list) e.live = false;
    for (const r of events) {
      if (r.kind !== EVENT.marathon && r.kind !== EVENT.demonstration) continue;
      let e = this.list.find((q) => q.id === r.id);
      if (!e) {
        const race = r.kind === EVENT.marathon;
        e = {
          id: r.id,
          race,
          x: r.x,
          z: r.z,
          live: true,
          up: 0,
          t: 0,
          over: 0,
          paths: null,
          big: null,
          front: null,
        };
        this.list.push(e);
        this.fetch(e);
      }
      e.live = true;
    }
    // (one that ended before its course came)
    for (let k = this.list.length - 1; k >= 0; k--)
      if (!this.list[k]!.live && !this.list[k]!.paths) this.list.splice(k, 1);
  }

  private fetch(e: Event): void {
    void this.ask(e.id)
      .then((r) => {
        if (!r) return;
        e.paths = (r as (number | null)[][]).map((row): Path => {
          const n = row.length / COURSE_ROW;
          const col = (c: number): Float32Array =>
            Float32Array.from({ length: n }, (_, k) => row[k * COURSE_ROW + c] ?? NaN);
          return { n, x: col(0), z: col(1), y: col(2), half: col(3) };
        });
      })
      .catch(() => undefined);
  }

  private ground(x: number, z: number, y: number): number {
    // (a deck has its own height)
    return (Number.isNaN(y) ? this.tiles.heightAt(x, z) : y) + ROAD_LIFT;
  }

  /** The point u (in steps of the path) along p: x, z, height or NaN, heading, half width. */
  private point(p: Path, u: number): Float64Array {
    const k = Math.min(Math.max(Math.floor(u), 0), p.n - 2);
    const f = Math.min(Math.max(u - k, 0), 1);
    const o = this.at;
    const mix = (a: Float32Array): number => a[k]! + (a[k + 1]! - a[k]!) * f;
    o[0] = mix(p.x);
    o[1] = mix(p.z);
    o[2] = mix(p.y);
    o[3] = Math.atan2(p.z[k + 1]! - p.z[k]!, p.x[k + 1]! - p.x[k]!);
    // round a corner, not at a stroke
    const j = Math.min(Math.max(f < 0.5 ? k - 1 : k + 1, 0), p.n - 2);
    const h2 = Math.atan2(p.z[j + 1]! - p.z[j]!, p.x[j + 1]! - p.x[j]!);
    o[3] += Math.atan2(Math.sin(h2 - o[3]!), Math.cos(h2 - o[3]!)) * Math.abs(f - 0.5);
    o[4] = mix(p.half);
    return o;
  }

  private run(P: CrowdProps, e: Event, tx: number, tz: number): void {
    e.paths!.forEach((p, q) => {
      if (p.n < 2) return;
      const m = (p.n - 1) * STEP;
      const n = Math.floor(m * RUNNERS_PER_M);
      for (let i = 0; i < n; i++) {
        const r = hash(i, q);
        const v = RUN_MPS[0] + (RUN_MPS[1] - RUN_MPS[0]) * r * r;
        const s = (hash(i, q + 31) * m + v * e.t) % m;
        const o = this.point(p, s / STEP);
        const d = Math.hypot(o[0]! - tx, o[1]! - tz);
        if (d > NEAR_M) continue;
        // each keeps its line, wandering a little across
        const wide = o[4]! - 0.7;
        const lat = wide * (1.7 * hash(i, q + 7) - 0.85) + 0.25 * Math.sin(e.t * 0.23 + i);
        const x = o[0]! - Math.sin(o[3]!) * lat;
        const z = o[1]! + Math.cos(o[3]!) * lat;
        const y = this.ground(x, z, o[2]!);
        if (Number.isNaN(y)) continue;
        const hi = e.up * edge(d) * Math.min(1, s / 8, (m - s) / 8);
        P.person(P.runners, x, y, z, o[3]!, POSE.run, 7.2 + v * 0.9, i + q * 13, hi);
      }
    });
  }

  /** Fences along both sides of the course and the fans behind them. */
  private fans(P: CrowdProps, e: Event, tx: number, tz: number): void {
    e.paths!.forEach((p, q) => {
      if (p.n < 2) return;
      const m = (p.n - 1) * STEP;
      const step = FENCE_M + 0.05;
      for (let s = step / 2, i = 0; s < m; s += step, i++) {
        const o = this.point(p, s / STEP);
        const d = Math.hypot(o[0]! - tx, o[1]! - tz);
        if (d > NEAR_M) continue;
        const [x0, z0, y0, h, half] = o as unknown as [number, number, number, number, number];
        for (const side of [-1, 1]) {
          const put = (along: number, lat: number): [number, number, number] => {
            const x = x0 + Math.cos(h) * along - Math.sin(h) * lat * side;
            const z = z0 + Math.sin(h) * along + Math.cos(h) * lat * side;
            return [x, this.ground(x, z, y0), z];
          };
          const [fx, fy, fz] = put(0, half + 0.1);
          if (Number.isNaN(fy)) continue;
          P.fence(fx, fy, fz, h, e.up * edge(d));
          // fans in clusters, thicker by the start and finish
          const by = Math.exp(-Math.hypot(x0 - e.x, z0 - e.z) / 60);
          const thick = FANS_PER_M * (0.35 + 0.9 * wave(s / 23 + side * 5 + q * 3) + 1.2 * by);
          const n = Math.floor(thick * step + hash(i, q + side + 3));
          for (let k = 0; k < n; k++) {
            const a = i * 4 + k + (side > 0 ? 5000 : 0);
            const [x, y, z] = put((hash(a, 1) - 0.5) * step, half + 0.6 + 1.1 * hash(a, 2) * hash(a, 6));
            if (Number.isNaN(y)) continue;
            const look = h - (side * Math.PI) / 2 + (hash(a, 3) - 0.5) * 0.7;
            const what = hash(a, 4);
            const hi = e.up * edge(d);
            const pose =
              what < 0.12 ? POSE.hold : what < 0.62 ? POSE.cheer : what < 0.75 ? POSE.photo : POSE.stand;
            P.person(P.people, x, y, z, look, pose, 4 + 3 * hash(a, 5), a, hi);
            if (what < 0.05) P.sign(x, y, z, look, RALLY_SIGNS + (a % FAN_SIGNS), hi);
            else if (what < 0.12) P.flag(x, y, z, look, a, hi);
          }
        }
      }
    });
  }

  /** The people of a rally: coming, standing before the stage, going. */
  private rally(P: CrowdProps, e: Event, tx: number, tz: number): void {
    const f = (e.front ??= frontOf(e));
    if (!f) return;
    const [sx, sz, h, y0] = f;
    // away from the stage
    const c = -Math.cos(h);
    const n = -Math.sin(h);
    for (let i = 0; i < RALLY; i++) {
      // rows, denser to the front
      const back = 3 + (RALLY_M - 3) * Math.pow((i + 0.5) / RALLY, 1.15);
      const lat = (hash(i, 11) * 2 - 1) * (RALLY_HW_M - (back < 10 ? 3 : 0));
      let x = sx + c * back - n * lat;
      let z = sz + n * back + c * lat;
      const d = Math.hypot(x - tx, z - tz);
      if (d > NEAR_M) continue;
      // on foot from somewhere round about, and off again the same way
      const gone = e.live ? 0 : Math.max(0, e.over - (hash(i, 12) * COME_S) / 2) * WALK_MPS;
      const come = Math.max(0, FROM_M - Math.max(0, e.t - hash(i, 13) * COME_S) * WALK_MPS);
      const off = Math.min(Math.max(come, gone), FROM_M);
      const way = Math.atan2(n, c) + (hash(i, 14) - 0.5) * 1.5;
      x += Math.cos(way) * off;
      z += Math.sin(way) * off;
      const y = this.ground(x, z, y0);
      if (Number.isNaN(y)) continue;
      const hi = Math.min(1, (FROM_M - off) / 4) * edge(d);
      const what = hash(i, 15);
      const there = off < 0.05;
      const look = there ? h + (hash(i, 16) - 0.5) * 0.5 : gone > 0 ? way : way + Math.PI;
      const holds = what < 0.34;
      const pose = !there
        ? POSE.walk
        : what < 0.04
          ? POSE.photo
          : holds
            ? POSE.hold
            : what < 0.6
              ? POSE.cheer
              : what < 0.66
                ? POSE.photo
                : POSE.stand;
      P.person(P.people, x, y, z, look, pose, there ? 3.5 + 2 * hash(i, 17) : 8, i, hi);
      const high = there ? hi : 0;
      if (what < 0.04) P.horn(x, y, z, look, high);
      else if (what < 0.2) P.sign(x, y, z, look, i % RALLY_SIGNS, high);
      else if (holds) P.flag(x, y, z, look, i, high);
    }
    // the speaker on the stage, and fences behind the crowd
    const o = 1.6;
    const y = this.ground(sx, sz, y0) + 1;
    if (Number.isNaN(y)) return;
    const X = sx + Math.cos(h) * o;
    const Z = sz + Math.sin(h) * o;
    if (Math.hypot(X - tx, Z - tz) < NEAR_M) {
      P.person(P.people, X, y, Z, h + Math.PI, POSE.photo, 1, 4, e.up);
      P.horn(X, y, Z, h + Math.PI, e.up);
    }
    for (let lat = -RALLY_HW_M; lat <= RALLY_HW_M; lat += FENCE_M + 0.05) {
      const x = sx + c * 1.2 - n * lat;
      const z = sz + n * 1.2 + c * lat;
      const g = this.ground(x, z, y0);
      if (!Number.isNaN(g)) P.fence(x, g, z, h + Math.PI / 2, e.up);
    }
  }

  /** The arch over the start and finish, or the stage: one mesh, growing up as the event begins. */
  private stand(P: CrowdProps, e: Event): void {
    const f = (e.front ??= frontOf(e));
    if (!f) return;
    const [x, z, h, y0] = f;
    const y = this.ground(x, z, y0);
    if (Number.isNaN(y)) return;
    if (!e.big) {
      const half = 3.6;
      e.big = new THREE.Mesh(e.race ? archShape(half) : stageShape(), P.mat);
      e.big.name = e.race ? 'fx-crowd-arch' : 'fx-crowd-stage';
      if (e.race) {
        const g = new THREE.PlaneGeometry(3.6, 0.9);
        const cell = new Float32Array(4).fill(RALLY_SIGNS + FAN_SIGNS);
        g.setAttribute('aCell', new THREE.BufferAttribute(cell, 1));
        for (const s of [-1, 1]) {
          const t = new THREE.Mesh(g, P.signMat);
          t.rotation.y = (s * Math.PI) / 2;
          t.position.set(s * 0.52, 4.3, 0);
          e.big.add(t);
        }
      }
      this.scene.add(e.big);
    }
    e.big.position.set(x, y, z);
    e.big.rotation.y = -h;
    e.big.scale.y = Math.max(e.up, 0.001);
    e.big.visible = e.up > 0;
  }

  private drop(e: Event): void {
    if (!e.big) return;
    e.big.removeFromParent();
    e.big.geometry.dispose();
    for (const c of e.big.children) (c as THREE.Mesh).geometry.dispose();
    e.big = null;
  }

  dispose(): void {
    for (const e of this.list) this.drop(e);
    this.list.length = 0;
    this.props?.dispose();
    this.props = null;
  }
}

/** Metres between two points of a course (course.ts STEP_M). */
const STEP = 8;

function edge(d: number): number {
  return Math.min(1, (NEAR_M - d) / EDGE_M);
}

/** A steady value in [0, 1) for (i, k). */
function hash(i: number, k: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 17, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** 0–1, slowly up and down. */
function wave(u: number): number {
  return 0.5 + 0.5 * Math.sin(u) * Math.cos(u * 0.37 + 1.3);
}
