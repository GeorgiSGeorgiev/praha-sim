// State of the pedestrian system shared by its window fill (populate.ts) and its tick (index.ts),
// split out of peds/index.ts. Its constants live here.
import { PF_LEFT_ONLY, PF_RIGHT_ONLY, type PedData } from '../data/peds';
import { linkPoint, NEAR_LEN, type Links } from '../traffic/links';
import type { SimWorld } from '../world';
import type { Walkers } from './walkers';
import type { ZebraGaps } from './zebra-gaps';
import type { Waiting } from './waiting';
import type { CrossingSignals } from './crossing-signals';
import type { AtStop } from './at-stop';
import type { PedSpots } from './spots';
import type { Cyclists } from './cyclists';
import type { FairCrowds } from './fair-crowds';
import type { SchoolGroups } from './school-groups';
import type { Seats } from './seats';
import type { Solids } from './solids';
import type { StreetLife } from './street-life';
import { ARCH } from './archetypes';

/** Seconds between door spawns on one edge (in view). */
export const DOOR_EVERY_S = 15;
/** Typical seconds a person spends on one street (door spawn rate). */
export const STREET_S = 240;
export const ARRIVE_M = 1.5;
/** The fill stops this many people below the budget (thin() starts 8 below it). */
export const FILL_HEADROOM = 48;
/** A nudge this many ticks old or newer: a vehicle has the person in its way now. */
export const BLOCK_TICKS = 10;
/** A person in a vehicle's way this long without a break leaves (s; peds/index.ts). */
export const BLOCK_MAX_S = 15;

export abstract class PedState {
  data: PedData | null = null;
  /** Signalled crossings, once the traffic signals are up (crossing-signals.ts). */
  xsig: CrossingSignals | null = null;
  protected xsigRev = 0;
  links: Links | null = null;
  P: Walkers | null = null;
  /** Places at the kerbs (waiting.ts). */
  waiting: Waiting | null = null;
  gaps: ZebraGaps | null = null;
  /** Walls, parapets and the things of the markets (solids.ts; null until loaded). */
  solids: Solids | null = null;
  /** Places on the benches (seats.ts; null until furniture.json is loaded). */
  seats: Seats | null = null;
  protected owner = 0;
  protected hour = 8;
  protected hourTick = -1000;
  /** Another date than the clock's was shown at the last look (world.ts look). */
  protected looked = false;
  protected t = 0;
  protected seed = 0;
  spots: PedSpots | null = null;
  /** Waiting at the stops, getting in and out (at-stop.ts). */
  halts: AtStop | null = null;
  /** People on bicycles (cyclists.ts; null until cycling.json is loaded). */
  bikes: Cyclists | null = null;
  /** The markets and festivals (fair-crowds.ts; null until fairs.json is loaded). */
  fairs: FairCrowds | null = null;
  /** Buskers, late drinkers, people without a home (street-life.ts; null until streetLife.json is loaded). */
  life: StreetLife | null = null;
  /** School classes on an outing (school-groups.ts). */
  school: SchoolGroups | null = null;
  /** People per edge now (both directions). */
  protected count = new Int32Array(0);
  protected lastDoor = new Float32Array(0);
  protected stamp = new Uint32Array(0);
  protected gen = 0;
  protected list = new Int32Array(0);
  protected listN = 0;
  protected readonly pt = new Float64Array(NEAR_LEN);
  protected counters = {
    spawned: 0,
    doors: 0,
    wentIn: 0,
    removedFar: 0,
    blockers: 0,
    gaveUp: 0,
    removedDone: 0,
    thinned: 0,
    stuck: 0,
    fillTries: 0,
  };
  /** Window revision the link list was collected for (it only changes with the window). */
  protected listRev = -1;

  /** The side of link n (±1) whose start is nearer the person's drawn position (no crossing over). */
  protected nearSide(i: number, n: number): number {
    const P = this.P!;
    const d = this.data!;
    const e = n >> 1;
    if (!d.side[e] || !P.placed[i]) return this.sideOf(n, P.sign[i]!);
    linkPoint(d.net, this.links!, n, 0, d.side[e]! + P.off[i]! * d.width[e]!, 0, this.pt);
    const ax = this.pt[0]! - P.dispX[i]!;
    const az = this.pt[2]! - P.dispZ[i]!;
    linkPoint(d.net, this.links!, n, 0, -d.side[e]! + P.off[i]! * d.width[e]!, 0, this.pt);
    const bx = this.pt[0]! - P.dispX[i]!;
    const bz = this.pt[2]! - P.dispZ[i]!;
    return this.sideOf(n, ax * ax + az * az <= bx * bx + bz * bz ? 1 : -1);
  }

  /**
   * `sign` (side of link n) kept to the walkable side of a one-sided sidewalk (PF_RIGHT_ONLY /
   * PF_LEFT_ONLY: the other side is the median or the other carriageway of a dual road).
   */
  protected sideOf(n: number, sign: number): number {
    const f = this.data!.walkFlags[n >> 1]!;
    if (!(f & (PF_RIGHT_ONLY | PF_LEFT_ONLY))) return sign;
    const edgeSide = f & PF_RIGHT_ONLY ? 1 : -1;
    return n & 1 ? -edgeSide : edgeSide;
  }

  /** Person i is on link l now (on = 1), or no longer (-1): cyclists and people
   * without a home are counted apart (they do not take the place of anybody else). */
  protected tally(i: number, l: number, on: number): void {
    const a = this.P!.arch[i];
    if (a === ARCH.cyclist && this.bikes) this.bikes.count[l >> 1]! += on;
    else if (a === ARCH.homeless && this.life) this.life.count[l >> 1]! += on;
    else if (a !== ARCH.pupil) this.count[l >> 1]! += on;
  }

  protected remove(w: SimWorld, i: number, fade: boolean): void {
    const P = this.P!;
    this.tally(i, P.link[i]!, -1);
    this.waiting!.free(i);
    this.halts?.free(i);
    this.seats?.leave(i);
    this.school?.left(i);
    w.agents.despawn(P.slot[i]!, fade);
    P.remove(i);
  }

  nextGoal(w: SimWorld, i: number): void {
    const pick = (): void => this.spots!.nextGoal(w, this.P!, i, this.list, this.listN);
    if (this.school?.has(i)) this.school.goal(this.P!, i, pick);
    else this.spots!.nextGoal(w, this.P!, i, this.list, this.listN);
  }
}
