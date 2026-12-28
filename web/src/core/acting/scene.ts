// What a scene is made of when it is worked out (bake.ts): what is written down, and what comes out of it.
import type { FilmPath } from '../film-take';
import type { Move, Reply } from './moves';
import type { V3 } from './rig';

export const HZ = 30;
export const DT = 1 / HZ;

/** seconds, who, whom (−1: gets up again), move, reply. */
export type FightRow = [number, number, number, string, string];
/** seconds, who, at whom (−1: at the place), x, z, height, what it hits. */
export type ShotRow = [number, number, number, number, number, number, string];
export interface Player extends FilmPath {
  /** What they have in the hand: from, to (s), piece. */
  items?: [number, number, string][];
  /** In a car from – to: not seen. */
  inside?: [number, number];
  /** From this second on they wear that (film/dress.ts). */
  then?: [number, string];
}
export interface Play {
  len?: number;
  acts?: Player[];
  fights?: FightRow[];
  shots?: ShotRow[];
}
/** How large somebody is against the 1.72 m of a rig, and how they hold what they carry. */
export interface Size {
  wide: number;
  high: number;
  hold: 0 | 1 | 2;
  /** A bag that hangs from that hand. */
  bag?: 'left' | 'right' | null;
}
export interface Shot {
  t: number;
  from: number;
  to: number;
  what: string;
  muzzle: V3;
  hit: V3;
}
export interface Blow {
  t: number;
  a: number;
  b: number;
  move: string;
  reply: string;
  /** Where it lands, and how far the fist is from there (m). */
  at: V3;
  off: number;
}
export interface Baked {
  n: number;
  /** For each player x, z, y, direction for each moment; which foot stands (1 left, 2 right). */
  root: Float32Array[];
  rig: Float32Array[];
  stands: Uint8Array[];
  shots: Shot[];
  blows: Blow[];
}

export type Ground = (x: number, z: number) => number;

export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));

export interface Part {
  a: number;
  b: number;
  t: number;
  move: Move;
  name: string;
  reply: Reply;
  side: number;
}

export function toWorld(root: Float32Array, f: number, size: Size, p: V3, out: V3): V3 {
  const [x, z, y, h] = [root[f * 4]!, root[f * 4 + 1]!, root[f * 4 + 2]!, root[f * 4 + 3]!];
  const [c, s] = [Math.cos(h), Math.sin(h)];
  const [a, b] = [p[0] * size.wide, p[2] * size.wide];
  const up = p[1] * size.high;
  out[0] = x + a * c - b * s;
  out[1] = y + up;
  out[2] = z + a * s + b * c;
  return out;
}
export function toBody(root: Float32Array, f: number, size: Size, p: V3, out: V3): V3 {
  const [x, z, y, h] = [root[f * 4]!, root[f * 4 + 1]!, root[f * 4 + 2]!, root[f * 4 + 3]!];
  const [c, s] = [Math.cos(h), Math.sin(h)];
  const [a, b, up] = [p[0] - x, p[2] - z, p[1] - y];
  out[0] = (a * c + b * s) / size.wide;
  out[1] = up / size.high;
  out[2] = (-a * s + b * c) / size.wide;
  return out;
}
