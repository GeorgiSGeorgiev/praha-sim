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

/** A place on a street units go to: the scene itself, or another side of its building (sides.ts). */
export interface Site {
  l: number;
  s: number;
  x: number;
  z: number;
  /** The burning building lies right (1) or left (-1) of its link; unset: not known. */
  side?: number;
  /** The call whose building the water must reach from here (a fire). */
  fire?: Call;
  /** The closure of its street round the stands (a side of a call scene), or -1/unset. */
  closure?: number;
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
  /** Where it last had made way (x, z), and when (s): scene-crash.ts stuckOnCall. */
  mark?: [number, number, number];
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
  /** A ladder truck: agent time its ladder began to go up. */
  raiseT?: number;
  /** Where it goes: another side of the building, or unset: the scene's own place. */
  site?: Site;
  /** A tow truck at a crash: agent time it began to load a car (load.ts), and that it has driven off. */
  loadT?: number;
  gone?: boolean;
  /** ... and where it backs up to (m along its link; scene-crash.ts), while it does. */
  backTo?: number;
  /** Its stand at a call scene, metres from the scene's point along its approach (stands.ts); unset until near. */
  stand?: number;
}

export interface Scene extends Site {
  id: number;
  type: number;
  t0: number;
  /** Agent slots, their agent ids and vehicle indices held (crashed cars, the lorry). */
  slots: number[];
  ids: number[];
  vis: number[];
  units: Unit[];
  secured: boolean;
  /** A stop by the police: how far it has come (police-stops.ts STOP_*). */
  stage?: number;
  done: number;
  /** A call scene: agent time it was over and its raised ladders started coming down (NaN before). */
  lowerAt?: number;
  /** The closure of its link's stretch (a crash on a one-lane direction), or -1. */
  closure: number;
  /** ... and of the oncoming lane (a head-on crash), or -1/unset. */
  closure2?: number;
  /** The call it answers (SCENE_CALL), else null. */
  call: Call | null;
  /** Other sides of the burning building with a street (sides.ts). */
  sides?: Site[];
}
