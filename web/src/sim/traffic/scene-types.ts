// Scene and unit records (traffic/scenes.ts): split out of scenes.ts. All times are agent seconds.
import type { Call } from '../emergency/calls';
import type { Post } from '../emergency/dispatch';

export const SCENE_CRASH = 1;
export const SCENE_STOP = 2;
/** An emergency call (a fire; emergency/calls.ts, call-scenes.ts). */
export const SCENE_CALL = 3;

export interface Base {
  x: number;
  z: number;
}

export interface Unit {
  kind: number;
  /** The post it comes from (emergency/dispatch.ts), null without posts in the data. */
  post: Post | null;
  /** On a call with blue lights (the corridor, priority at junctions). */
  blue: boolean;
  /** Agent time it arrives (estimated until its vehicle gets there). */
  due: number;
  /** Planned (once, when the scene is first sensed): its route in from the edge, or null. */
  planned: boolean;
  route: Int32Array | null;
  /** Agent time its vehicle starts along the route, where on its first link, and in view there (fades in). */
  sendAt: number;
  startS: number;
  startSeen: boolean;
  /** Travel time from its post (s; dispatch.ts), and the link and s it starts on there. */
  travel: number;
  fromLink: number;
  fromS: number;
  slot: number;
  vi: number;
  arrived: number;
  /** Its stand at a call scene, metres from the scene's point along its approach (stands.ts); unset until near. */
  stand?: number;
}

export interface Scene {
  id: number;
  type: number;
  l: number;
  s: number;
  x: number;
  z: number;
  t0: number;
  /** Agent slots, their agent ids and vehicle indices held (crashed cars, the lorry). */
  slots: number[];
  ids: number[];
  vis: number[];
  /** Crashed cars pushed to the kerb: agents no longer in Vehicles. */
  aside: number[];
  units: Unit[];
  secured: boolean;
  done: number;
  /** A call scene: agent time it was over and its raised ladders started coming down (NaN before). */
  lowerAt?: number;
  /** The closure of its link's stretch (a crash on a one-lane direction), or -1. */
  closure: number;
  /** The call it answers (SCENE_CALL), else null. */
  call: Call | null;
  /** Stands given out so far on the scene's link and on its reverse (stands.ts). */
  standN?: number[];
}
