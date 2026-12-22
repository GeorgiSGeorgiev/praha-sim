// The Marathon as a race and a demonstration as a crowd (user 2026-12-22: "visible closures, people running,
// fans around the track behind the barriers"; "people gather … flags and signs with written messages").
// The race is in race.ts. The rally: people come walking from all sides and stand before a stage, with
// flags, signs and megaphones, and walk off when it is over. The simulation closes the streets and gives the
// course (sim/events/city-events.ts, course.ts); these people are only drawn, near the camera, in at most
// ten draws. How many there are and how they behave is made up (the real race has thousands).
import * as THREE from 'three';
import { COURSE_ROW } from '../../sim/events/course';
import { EVENT, STAGE, type SimEvent } from '../../sim/protocol';
import { ROAD_LIFT } from '../surface';
import type { TileManager } from '../tiles/tile-manager';
import { frontOf, type Front, type Path } from './crowd-place';
import { CrowdProps, POSE } from './crowd-props';
import { FENCE_M, RALLY_SIGNS, stageShape } from './crowd-shapes';
import { hash, shownAt } from './crowd-util';
import { GONE_S, Race } from './race';

/**
 * Everything standing is laid out again when the camera has moved this far (m; farther when it is high up),
 * and at least this often (s).
 */
const MOVED_M = 6;
const MOVED_PER_M = 0.06;
const AGAIN_S = 1.5;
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
  x: number;
  z: number;
  /** False once it is over (or called off): people go. */
  live: boolean;
  /** 0–1: put up; seconds since it began, and since it ended. */
  up: number;
  t: number;
  over: number;
  race: boolean;
  run: Race | null;
  paths: Path[] | null;
  big: THREE.Mesh | null;
  front: Front | null;
}

export class CrowdLayer {
  private readonly list: Event[] = [];
  private props: CrowdProps | null = null;
  private rev = -1;
  private readonly laid = new THREE.Vector3(Infinity, 0, 0);
  private laidT = Infinity;
  private odd = false;
  private readonly eye = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    private readonly ask: (id: number) => Promise<unknown>,
  ) {}

  /** `dt`: agent seconds since the last frame (0 while paused, more at higher speeds). */
  update(dt: number, events: readonly SimEvent[], rev: number, camera: THREE.Camera): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.read(events);
    }
    if (!this.list.length) return;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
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
      // people still coming or going, fences going up or down
      moving ||= e.run ? e.run.moving(e.t, e.live) : e.t < COME_S + FROM_M / WALK_MPS || !e.live;
      if (!e.live && e.over > (e.run ? GONE_S : COME_S / 2 + FROM_M / WALK_MPS)) {
        this.drop(e);
        this.list.splice(k, 1);
        moving = true;
      }
    }
    P.runners.n = 0;
    for (const e of this.list) {
      if (!e.run) continue;
      e.run.look(camera);
      e.run.run(P, e.t, e.live, e.over);
      e.run.clock(e.t);
    }
    P.runners.commit();
    this.laidT += dt;
    const high = Math.max(MOVED_M, this.eye.y * MOVED_PER_M);
    const far = this.eye.distanceToSquared(this.laid) > high * high;
    // (every other frame is enough for people walking up)
    this.odd = !this.odd;
    if (!far && this.laidT <= AGAIN_S && (!moving || this.odd) && this.list.length) return;
    this.laid.copy(this.eye);
    this.laidT = 0;
    P.clearPeople();
    P.clearFences();
    for (const e of this.list) {
      if (!e.paths) continue;
      if (e.run) {
        e.run.fans(P, e.t, e.over);
        e.run.fences(P, e.t, e.over);
      } else {
        this.rally(P, e);
        this.rail(P, e);
      }
    }
    P.commitPeople();
    P.commitFences();
  }

  private read(events: readonly SimEvent[]): void {
    for (const e of this.list) e.live = false;
    for (const r of events) {
      if (r.kind !== EVENT.marathon && r.kind !== EVENT.demonstration) continue;
      let e = this.list.find((q) => q.id === r.id);
      if (!e) {
        if (r.stage === STAGE.over) continue;
        e = {
          id: r.id,
          x: r.x,
          z: r.z,
          live: true,
          up: 0,
          t: 0,
          over: 0,
          race: r.kind === EVENT.marathon,
          run: null,
          paths: null,
          big: null,
          front: null,
        };
        this.list.push(e);
        this.fetch(e);
      }
      e.live = r.stage !== STAGE.over;
    }
    // (one that ended before its course came)
    for (let k = this.list.length - 1; k >= 0; k--)
      if (!this.list[k]!.live && !this.list[k]!.paths) this.list.splice(k, 1);
  }

  private fetch(e: Event): void {
    void this.ask(e.id)
      .then((r) => {
        if (!r) return;
        const paths = (r as (number | null)[][]).map((row): Path => {
          const n = row.length / COURSE_ROW;
          const col = (c: number): Float32Array =>
            Float32Array.from({ length: n }, (_, k) => row[k * COURSE_ROW + c] ?? NaN);
          return { n, x: col(0), z: col(1), y: col(2), half: col(3) };
        });
        // the race runs one course (city_events.json); without one, the longest closed street
        const long = paths[0];
        if (e.race && long && long.n > 1) e.run = new Race(long, (x, z, y) => this.ground(x, z, y));
        if (e.run || !e.race) e.paths = paths;
      })
      .catch(() => undefined);
  }

  private ground(x: number, z: number, y: number): number {
    // (a deck has its own height)
    return (Number.isNaN(y) ? this.tiles.heightAt(x, z) : y) + ROAD_LIFT;
  }

  /** The people of a rally: coming, standing before the stage, going. */
  private rally(P: CrowdProps, e: Event): void {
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
      // on foot from somewhere round about, and off again the same way
      const gone = e.live ? 0 : Math.max(0, e.over - (hash(i, 12) * COME_S) / 2) * WALK_MPS;
      const come = Math.max(0, FROM_M - Math.max(0, e.t - hash(i, 13) * COME_S) * WALK_MPS);
      const off = Math.min(Math.max(come, gone), FROM_M);
      const way = Math.atan2(n, c) + (hash(i, 14) - 0.5) * 1.5;
      x += Math.cos(way) * off;
      z += Math.sin(way) * off;
      const y = this.ground(x, z, y0);
      if (Number.isNaN(y)) continue;
      const d = this.eye.distanceTo(AT.set(x, y, z));
      const hi = Math.min(1, (FROM_M - off) / 4) * shownAt(d, hash(i, 18));
      if (hi <= 0) continue;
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
    const hi = e.up * shownAt(this.eye.distanceTo(AT.set(X, y, Z)), 0);
    P.person(P.people, X, y, Z, h + Math.PI, POSE.photo, 1, 4, hi);
    P.horn(X, y, Z, h + Math.PI, hi);
  }

  /** The fences before the stage. */
  private rail(P: CrowdProps, e: Event): void {
    const f = (e.front ??= frontOf(e));
    if (!f) return;
    const [sx, sz, h, y0] = f;
    const c = -Math.cos(h);
    const n = -Math.sin(h);
    for (let lat = -RALLY_HW_M; lat <= RALLY_HW_M; lat += FENCE_M + 0.05) {
      const x = sx + c * 1.2 - n * lat;
      const z = sz + n * 1.2 + c * lat;
      const g = this.ground(x, z, y0);
      if (!Number.isNaN(g)) P.fence(x, g, z, h + Math.PI / 2, e.up);
    }
    this.stage(P, e, f);
  }

  /** The stage: one mesh, growing up as the event begins. */
  private stage(P: CrowdProps, e: Event, f: Front): void {
    const [x, z, h, y0] = f;
    const y = this.ground(x, z, y0);
    if (Number.isNaN(y)) return;
    if (!e.big) {
      e.big = new THREE.Mesh(stageShape(), P.mat);
      e.big.name = 'fx-crowd-stage';
      this.scene.add(e.big);
    }
    e.big.position.set(x, y, z);
    e.big.rotation.y = -h;
    e.big.scale.y = Math.max(e.up, 0.001);
    e.big.visible = e.up > 0;
  }

  private drop(e: Event): void {
    e.run?.dispose();
    e.run = null;
    if (!e.big) return;
    e.big.removeFromParent();
    e.big.geometry.dispose();
    e.big = null;
  }

  dispose(): void {
    for (const e of this.list) this.drop(e);
    this.list.length = 0;
    this.props?.dispose();
    this.props = null;
  }
}

const AT = new THREE.Vector3();
