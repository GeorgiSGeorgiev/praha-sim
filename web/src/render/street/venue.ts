// What stands still at a street event (M9 parts 13 and 14): the crowd of a protest before its speaker with police and
// barriers, people at a yearly gathering, a film set with its cast, crew, things and onlookers.
import * as THREE from 'three';
import { inCordon } from '../../core/cordon';
import type { StreetEventDef } from '../../core/street-events';
import { POSE } from '../fx/crowd-props';
import { FENCE_M, stageShape } from '../fx/crowd-shapes';
import { clamp01, hash, shownAt } from '../fx/crowd-util';
import { asOf } from './film/crew';
import { type Cast, FilmSet } from './film/set';
import { crewman, dress, type Dress, officer, onlooker, RAISE } from './looks';
import type { Raise, Stage } from './stage';
import { STRIDE } from '../agents/person-pose';

/** They come within this long (s), walking up over the last metres. */
export const COME_S = 40;
export const GO_S = 30;
const WALK_M = 5;
const WALK_MPS = 1.3;

export class Venue {
  private readonly who: Dress[] = [];
  private readonly folk: Dress[] = [];
  /** Who keeps the ways into a film set: the row (x, z, direction), and where they stand and look. */
  private readonly guards: number[][] = [];
  private readonly keepers: Dress[] = [];
  private big: THREE.Mesh | null = null;
  readonly film: FilmSet | null;
  private readonly crew: Cast[] = [];
  /** Those of a film one can click, where they are drawn now. */
  get cast(): Cast[] {
    return this.film?.cast ?? this.crew;
  }

  constructor(
    private readonly d: StreetEventDef,
    private readonly scene: THREE.Scene,
    private readonly mat: THREE.Material,
  ) {
    const film = d.kind === 'film' || d.kind === 'chase';
    const n = (d.stand?.length ?? 0) / 2;
    for (let i = 0; i < n; i++) this.who.push(film ? onlooker(i) : dress(d.theme, i));
    this.film = d.kind === 'film' && d.scene ? new FilmSet(d) : null;
    for (const [k, [x, z, h, half]] of (d.ways_in ?? []).entries()) {
      const [nx, nz] = [-Math.sin(h), Math.cos(h)];
      const inside = inCordon(d, x + nx * 1.5, z + nz * 1.5, d.y ?? d.floor) ? 1 : -1;
      const along = Math.min(half - 0.5, 1.4) * (k % 2 ? 1 : -1);
      const at = [x + nx * inside * 0.8 + Math.cos(h) * along, z + nz * inside * 0.8 + Math.sin(h) * along];
      // (a wide way in is a street: the police stand there, elsewhere one of the crew)
      this.keepers.push(half > 3 ? officer(k) : crewman(k + 11, false));
      this.guards.push([x, z, h, at[0]!, at[1]!, Math.atan2(-nz * inside, -nx * inside)]);
    }
    (d.folk ?? []).forEach((p, i) => this.folk.push(asOf(crewman(i, i % 2 === 0), d.cards?.[p[3]])));
  }

  get moving(): boolean {
    return this.folk.length > 0;
  }

  /** `t` seconds since it began, `over` since it ended (0 while it lasts). */
  draw(S: Stage, t: number, over: number): void {
    const d = this.d;
    this.crowd(S, t, over);
    const up = clamp01(t / 3) * clamp01(1 - (over - 4) / 3);
    for (const [k, p] of (d.police ?? []).entries()) this.stand(S, officer(k), p[0], p[1], p[2], k, up);
    for (const p of d.vans ?? []) S.kit.put('police', p[0], S.ground(p[0], p[1], d.y), p[1], p[2], 0, up);
    for (const [x, z, h, half] of [...(d.gates ?? []), ...(d.ways_in ?? [])]) {
      for (let s = -half + FENCE_M / 2; s <= half - FENCE_M / 2 + 0.6; s += FENCE_M + 0.05) {
        const [gx, gz] = [x + Math.cos(h) * s, z + Math.sin(h) * s];
        const y = S.ground(gx, gz, d.y);
        if (!Number.isNaN(y)) S.fence(gx, y, gz, h, up);
      }
    }
    this.guards.forEach((q, k) => this.guard(S, q, k, up));
    if (d.stage) this.speaker(S, t, up);
    if (d.things) this.set(S, t, over, up);
  }

  /** At a way into a film set: somebody just inside the barriers who turns people back, and a sign on them. */
  private guard(S: Stage, [x, z, h, gx, gz, look]: number[], k: number, up: number): void {
    this.stand(S, this.keepers[k]!, gx!, gz!, look!, k + 90, up);
    const y = S.ground(x!, z!, this.d.y);
    if (Number.isNaN(y)) return;
    const hi = up * shownAt(Math.hypot(x! - S.eye.x, z! - S.eye.z, S.eye.y - S.at.y), 0.3);
    S.signs.on('noentry', x!, y, z!, h! + Math.PI / 2, hi, S.glow.night);
  }

  private crowd(S: Stage, t: number, over: number): void {
    const P = this.d.stand;
    if (!P) return;
    const s = this.d.stage;
    for (let i = 0; i < this.who.length; i++) {
      let x = P[i * 2]!;
      let z = P[i * 2 + 1]!;
      const d0 = Math.hypot(x - S.eye.x, z - S.eye.z, S.eye.y - S.at.y);
      const far = shownAt(d0, hash(i, 18));
      if (far <= 0) continue;
      const back = s ? s[2] : Math.atan2(this.d.z - z, this.d.x - x);
      // they walk up over the last metres, and off again
      const came = t - hash(i, 13) * COME_S;
      const went = over - hash(i, 12) * GO_S;
      const off = Math.min(
        WALK_M,
        Math.max(WALK_M - Math.max(0, came) * WALK_MPS, over ? went * WALK_MPS : 0, 0),
      );
      const hi = far * clamp01((WALK_M - off) / 3);
      if (hi <= 0) continue;
      const way = back + (hash(i, 14) - 0.5) * 0.8;
      x -= Math.cos(way) * off;
      z -= Math.sin(way) * off;
      const y = S.ground(x, z, this.d.y);
      if (Number.isNaN(y)) continue;
      const there = off < 0.05;
      const leaves = over > 0 && went > 0;
      let h = back + (hash(i, 16) - 0.5) * (s ? 0.5 : 1.6);
      if (this.d.theme === 'couples') {
        // two and two, turned to each other
        const q = i ^ 1;
        if (q < this.who.length) h = Math.atan2(P[q * 2 + 1]! - z, P[q * 2]! - x);
        if (i & 1) {
          x = P[q * 2]! + Math.cos(h + Math.PI) * 0.55;
          z = P[q * 2 + 1]! + Math.sin(h + Math.PI) * 0.55;
        }
      }
      if (!there) h = leaves ? way + Math.PI : way;
      const w = this.who[i]!;
      const step = there ? null : (t * WALK_MPS * STRIDE + i) % (Math.PI * 2);
      S.kit.person(w, x, y, z, h, i, hi, w.pose, step);
      if (there && w.raise !== RAISE.none) S.raise(w.raise as Raise, x, y, z, h, i, hi);
    }
  }

  private stand(
    S: Stage,
    w: Dress,
    x: number,
    z: number,
    h: number,
    seed: number,
    up: number,
    lift = 0,
  ): number {
    const y = S.ground(x, z, this.d.y) + lift;
    if (Number.isNaN(y)) return y;
    const hi = up * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z, S.eye.y - S.at.y), hash(seed, 19) * 0.5);
    S.kit.person(w, x, y, z, h, seed, hi, w.pose, null);
    return y;
  }

  /** The one who speaks: on a crate, or on the big stage. */
  private speaker(S: Stage, _t: number, up: number): void {
    const [x, z, h, big] = this.d.stage!;
    const y = S.ground(x, z, this.d.y);
    if (Number.isNaN(y)) return;
    const w: Dress = { ...onlooker(4), acc: 0, pose: POSE.photo };
    const o = big ? 1.4 : 0.8;
    const [px, pz] = [x + Math.cos(h) * o, z + Math.sin(h) * o];
    const lift = big ? 1 : 0.55;
    const at = this.stand(S, w, px, pz, h + Math.PI, 4, up, lift);
    if (!Number.isNaN(at)) S.raise(RAISE.horn as Raise, px, at, pz, h + Math.PI, 4, up);
    if (big) {
      if (!this.big) {
        this.big = new THREE.Mesh(stageShape(), this.mat);
        this.big.name = 'street-stage';
        this.scene.add(this.big);
      }
      this.big.position.set(x, y, z);
      this.big.rotation.y = -h;
      this.big.scale.y = Math.max(up, 0.001);
      this.big.visible = up > 0;
    } else S.kit.put('crate', px, y, pz, h, 0, up);
    // rails between the speaker and the first row
    const half = big ? 5.5 : 1.6;
    for (let s = -half; s <= half; s += FENCE_M + 0.05) {
      const [gx, gz] = [x - Math.cos(h) * 1.2 - Math.sin(h) * s, z - Math.sin(h) * 1.2 + Math.cos(h) * s];
      const g = S.ground(gx, gz, this.d.y);
      if (big && !Number.isNaN(g)) S.fence(gx, g, gz, h + Math.PI / 2, up);
    }
  }

  /** The barriers of a film set, and its people and things (film/set.ts); at the start of the chase only those. */
  private set(S: Stage, t: number, over: number, up: number): void {
    const d = this.d;
    for (const [x, z, h] of d.fence ?? []) {
      const y = S.ground(x, z, d.y);
      if (!Number.isNaN(y)) S.fence(x, y, z, h, up);
    }
    if (this.film) {
      this.film.draw(S, t, over, up);
      return;
    }
    for (const [what, x, z, h] of d.things!) {
      const y = S.ground(x, z, d.y);
      const hi = up * shownAt(Math.hypot(x - S.eye.x, z - S.eye.z), 0);
      if (!Number.isNaN(y)) S.kit.put(what, x, y, z, h, 0, hi);
    }
    this.crew.length = 0;
    d.folk!.forEach(([x, z, h, card], i) => {
      const y = this.stand(S, this.folk[i]!, x, z, h, i + 40, up);
      if (!Number.isNaN(y) && up > 0.5) this.crew.push({ x, y, z, card });
    });
  }

  dispose(): void {
    if (!this.big) return;
    this.big.removeFromParent();
    this.big.geometry.dispose();
    this.big = null;
  }
}
