// School classes on an outing (weekday mornings in term time): a dozen children and two adults walk in pairs, by
// the same way to the same places, stand there together and go in or get on together. They come from out of
// view. How many there are and when is an estimate; the holidays are the usual ones of Czech schools.
import { WALK } from '../data/peds';
import { FLAG_SOURCE } from '../protocol';
import type { Links } from '../traffic/links';
import type { SimWorld } from '../world';
import { ARCH, SPEED } from './archetypes';
import type { Walkers } from './walkers';

const CLASSES = 2;
const CHILDREN = 14;
const ADULTS = 2;
/** Pairs this far apart (m); each to one side of the middle of the way. */
const PAIR_M = 0.95;
const ASIDE = 0.24;
/** Seconds between looks for a new class. */
const EVERY_TICKS = 150;
/** Standing together at a place (s). */
export const CLASS_STAY_S = 45;

interface Klass {
  alive: number;
  /** Counts the places they have headed for, and the present one. */
  stage: number;
  edge: number;
  s: number;
  spot: number;
  x: number;
  z: number;
  /** Which way they took at the end of a link: stage × 2²³ + link → link. */
  way: Map<number, number>;
}

/** Whether classes are out now. `weekday` 0 Sunday … 6 Saturday. */
export function schoolOuting(month: number, day: number, weekday: number, hours: number): boolean {
  if (weekday === 0 || weekday === 6 || month === 7 || month === 8) return false;
  if ((month === 12 && day >= 23) || (month === 1 && day <= 2)) return false;
  return hours >= 8.5 && hours < 13;
}

export interface ClassHost {
  P: Walkers | null;
  links: Links | null;
  spawnAt(w: SimWorld, l: number, s: number, sign: number, off: number, flags: number, a: number): number;
}

export class SchoolGroups {
  /** Per person: 1 + their class, their place in it, and how many places they have headed for. */
  private readonly of: Uint8Array;
  private readonly rank: Uint8Array;
  private readonly stage: Int32Array;
  private readonly classes: Klass[] = [];
  out = false;
  /** Classes that have set out (stats). */
  count = 0;

  constructor(cap: number) {
    this.of = new Uint8Array(cap);
    this.rank = new Uint8Array(cap);
    this.stage = new Int32Array(cap);
    for (let k = 0; k < CLASSES; k++)
      this.classes.push({ alive: 0, stage: 0, edge: 0, s: 0, spot: -1, x: 0, z: 0, way: new Map() });
  }

  has(i: number): boolean {
    return this.of[i]! > 0;
  }

  /** Person i has gone. */
  left(i: number): void {
    const c = this.of[i]!;
    if (!c) return;
    this.of[i] = 0;
    this.classes[c - 1]!.alive--;
  }

  /** The way person i takes at the end of link l: as the first of the class did. */
  way(i: number, l: number, choose: () => number): number {
    const K = this.classes[this.of[i]! - 1]!;
    const key = this.stage[i]! * 8388608 + l;
    let n = K.way.get(key);
    if (n === undefined) {
      n = choose();
      if (n >= 0) K.way.set(key, n);
    }
    return n;
  }

  /** The next place of person i's class; `pick` chooses one for the first who asks. */
  goal(P: Walkers, i: number, pick: () => void): void {
    const K = this.classes[this.of[i]! - 1]!;
    if (++this.stage[i]! > K.stage) {
      pick();
      K.stage = this.stage[i]!;
      K.edge = P.goalEdge[i]!;
      K.s = P.goalS[i]!;
      K.spot = P.goalSpot[i]!;
      K.x = P.goalX[i]!;
      K.z = P.goalZ[i]!;
      if (K.way.size > 400) K.way.clear();
    } else {
      P.goalEdge[i] = K.edge;
      P.goalSpot[i] = K.spot;
      P.goalX[i] = K.x;
      P.goalZ[i] = K.z;
      P.goalS[i] = K.s;
    }
    P.next[i] = -1;
  }

  /** Now and then a class sets out on a walkway nobody sees. */
  tick(
    w: SimWorld,
    h: ClassHost,
    list: Int32Array,
    listN: number,
    cls: Uint8Array,
    dens: Float32Array,
  ): void {
    if (!this.out || w.weather.peds < 0.75 || w.tick % EVERY_TICKS !== 0 || !listN) return;
    const c = this.classes.findIndex((k) => k.alive === 0);
    const L = h.links;
    const P = h.P;
    const need = ((CHILDREN + ADULTS) / 2) * PAIR_M + 2;
    if (c < 0 || !L || !P || P.live > P.cap - 24) return;
    for (let t = 0; t < 30; t++) {
      const l = list[w.rng.int(0, listN)]!;
      const e = l >> 1;
      if (!L.valid[l] || L.length[l]! < need || !dens[e] || cls[e] === WALK.crossing || cls[e] === WALK.steps) continue; // prettier-ignore
      if (this.setOut(w, h, P, c, l, need + w.rng.next() * (L.length[l]! - need))) return;
    }
  }

  private setOut(w: SimWorld, h: ClassHost, P: Walkers, c: number, l: number, first: number): boolean {
    const K = this.classes[c]!;
    const made: number[] = [];
    K.alive = 0;
    K.stage = 0;
    K.way.clear();
    for (let k = 0; k < CHILDREN + ADULTS; k++) {
      const pair = k >> 1;
      // an adult in front and one at the end
      const a = k === 0 || k === CHILDREN + ADULTS - 1 ? ARCH.student : ARCH.pupil;
      const i = h.spawnAt(w, l, first - 1 - pair * PAIR_M, 1, k & 1 ? ASIDE : -ASIDE, FLAG_SOURCE, a);
      if (i < 0) break;
      const o = 4 * P.slot[i]!;
      if (k === 0 && !w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!)) {
        this.drop?.(i);
        return false;
      }
      made.push(i);
      this.of[i] = c + 1;
      this.rank[i] = k;
      this.stage[i] = 0;
      P.v[i] = SPEED[ARCH.pupil]!;
      P.goals[i] = 5;
      K.alive++;
    }
    for (const i of made) this.head?.(i);
    this.count++;
    return true;
  }

  /** Set by the owner: takes a person away at once; gives them their next goal. */
  drop: ((i: number) => void) | null = null;
  head: ((i: number) => void) | null = null;
}
