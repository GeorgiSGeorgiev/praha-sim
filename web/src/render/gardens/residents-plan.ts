// Who is out in the gardens and what they do: somebody at the table, on the bench, at the beds, children on the
// swing. It hangs on what stands there, on the hour and the weather. All of it is an estimate; nobody real is shown.
// No three.js here: residents.ts draws them, the tests ask it.
import type { Sky } from '../../core/park-play';
import { hash } from '../fx/crowd-util';
import { THING } from './thing-kinds';

/** Free lawn (pipeline things.py LAWN): its own number holds the room in decimetres · 100. */
export const LAWN = 22;

export interface Habit {
  /** Share of these places used on a fine afternoon. */
  share: number;
  /** Hours by the sun: 0 sunrise, 1 sunset. */
  from: number;
  to: number;
  /** °C it needs. */
  warm: number;
  child: boolean;
}

const HABITS: Readonly<Record<number, Habit>> = {
  [THING.table]: { share: 0.2, from: 0.12, to: 1.02, warm: 16, child: false },
  [THING.bench]: { share: 0.14, from: 0.2, to: 1, warm: 12, child: false },
  [THING.compost]: { share: 0.05, from: 0.15, to: 0.95, warm: 5, child: false },
  [THING.flowers]: { share: 0.06, from: 0.15, to: 0.95, warm: 9, child: false },
  [THING.grill]: { share: 0.2, from: 0.7, to: 1.03, warm: 17, child: false },
  [THING.line]: { share: 0.06, from: 0.1, to: 0.7, warm: 8, child: false },
  [THING.swing]: { share: 0.3, from: 0.45, to: 0.92, warm: 11, child: true },
  [THING.trampoline]: { share: 0.32, from: 0.45, to: 0.92, warm: 11, child: true },
  [THING.sandpit]: { share: 0.32, from: 0.25, to: 0.9, warm: 13, child: true },
  [LAWN]: { share: 0.045, from: 0.18, to: 0.8, warm: 11, child: false },
};
export const LIVELY: readonly number[] = Object.keys(HABITS).map(Number);

/** Everybody stays a while: so many quarters of an hour, starting at a time of their own. */
const STAY = 3;

/** Is somebody at this thing? `quarter`: quarters of an hour since any moment; `seed`: the thing's own (0 – 1). */
export function out(kind: number, seed: number, sky: Sky, quarter: number): boolean {
  const h = HABITS[kind];
  if (!h || sky.rain > 0.1 || sky.day < h.from || sky.day > h.to) return false;
  const id = Math.floor(seed * 1e6);
  const turn = Math.floor((quarter + (id % STAY)) / STAY);
  const warm = Math.min(1, Math.max(0, (sky.temp - h.warm + 4) / 6));
  return hash(id, 100 + (turn % 4096)) < h.share * warm * (sky.wind > 9 ? 0.4 : 1);
}

export const child = (kind: number): boolean => HABITS[kind]?.child ?? false;

/** Mowing: up and down a square of half side `r` in strips, turning at each end. x ahead, z across. */
const STRIP_M = 0.46;
const MOW_MPS = 0.85;
const TURN_S = 1.6;
export function mow(t: number, r: number, to: { x: number; z: number; h: number; v: number }): void {
  const n = Math.max(2, Math.floor((2 * r) / STRIP_M));
  const along = (2 * r) / MOW_MPS;
  const one = along + TURN_S;
  const u = t % (2 * n * one);
  const k = Math.floor(u / one);
  const s = u - k * one;
  // (forth over all the strips, then back over them)
  const lane = (i: number): number => -r + STRIP_M * (0.5 + (i < n ? i : 2 * n - 1 - i));
  const dir = k % 2 === 0 ? 1 : -1;
  const turn = Math.max(0, (s - along) / TURN_S);
  const next = (k + 1) % (2 * n);
  to.x = dir * (-r + Math.min(s, along) * MOW_MPS);
  to.z = lane(k) + (lane(next) - lane(k)) * turn;
  to.h = (dir > 0 ? 0 : Math.PI) + Math.PI * turn;
  to.v = turn > 0 ? 0.3 : MOW_MPS;
}
