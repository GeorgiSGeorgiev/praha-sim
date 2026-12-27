// The Marathon as a race (user 2026-12-22: "visible closures, people running,
// fans around the track behind the barriers"); the race itself is in race.ts. Protests, parades and film sets
// are drawn by street/layer.ts. The simulation closes the streets and gives the
// course (sim/events/city-events.ts, course.ts); these people are only drawn, near the camera, in at most
// ten draws. How many there are and how they behave is made up (the real race has thousands).
import * as THREE from 'three';
import { COURSE_ROW } from '../../sim/events/course';
import { EVENT, STAGE, type SimEvent } from '../../sim/protocol';
import { ROAD_LIFT } from '../surface';
import type { TileManager } from '../tiles/tile-manager';
import type { Path } from './crowd-place';
import { CrowdProps } from './crowd-props';
import { GONE_S, Race } from './race';

/**
 * Everything standing is laid out again when the camera has moved this far (m; farther when it is high up),
 * and at least this often (s).
 */
const MOVED_M = 6;
const MOVED_PER_M = 0.06;
const AGAIN_S = 1.5;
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
  run: Race | null;
  paths: Path[] | null;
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
    P.runners.eye.copy(this.eye);
    P.people.eye.copy(this.eye);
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
      moving ||= !!e.run?.moving(e.t, e.live);
      if (!e.live && e.over > GONE_S) {
        this.drop(e);
        this.list.splice(k, 1);
        moving = true;
      }
    }
    P.runners.clear();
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
      e.run?.fans(P, e.t, e.over);
      e.run?.fences(P, e.t, e.over);
    }
    P.commitPeople();
    P.commitFences();
  }

  private read(events: readonly SimEvent[]): void {
    for (const e of this.list) e.live = false;
    for (const r of events) {
      if (r.kind !== EVENT.marathon) continue;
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
          run: null,
          paths: null,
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
        if (!long || long.n < 2) return;
        e.run = new Race(long, (x, z, y) => this.ground(x, z, y));
        e.paths = paths;
      })
      .catch(() => undefined);
  }

  private ground(x: number, z: number, y: number): number {
    // (a deck has its own height)
    return Number.isNaN(y) ? this.tiles.streetAt(x, z) : y + ROAD_LIFT;
  }

  private drop(e: Event): void {
    e.run?.dispose();
    e.run = null;
  }

  dispose(): void {
    for (const e of this.list) this.drop(e);
    this.list.length = 0;
    this.props?.dispose();
    this.props = null;
  }
}
