// How someone of a scene is drawn: the act and the moment of film-take.ts put into a pose of the shared people.
import { ACT, type Spot } from '../../../core/film-take';
import { clamp01 } from '../../fx/crowd-util';
import { type Dress, HOLD } from '../looks';
import type { Stage } from '../stage';

const STRIDE = 5.6;
const POSE = {
  walk: 0,
  sit: 2,
  run: 6,
  cheer: 7,
  aim: 12,
  fight: 13,
  fall: 14,
  point: 15,
  duck: 16,
} as const;
/** Someone hit is on the ground after this (s). */
const FALL_S = 0.75;

export function drawActor(S: Stage, d: Dress, p: Spot, y: number, seed: number, hi: number): void {
  const { kit } = S;
  const { x, z, h, since: s } = p;
  switch (p.act) {
    case ACT.walk:
      kit.person(d, x, y, z, h, seed, hi, 1, (p.way * STRIDE) % (Math.PI * 2));
      return;
    case ACT.run:
      kit.actor(d, x, y, z, h, seed, hi, POSE.run, seed, 11, 0);
      return;
    case ACT.aim:
      kit.actor(d, x, y, z, h, seed, hi, POSE.aim, seed, 1, 0);
      kit.put('pistol', x, y, z, h, 0, hi);
      return;
    case ACT.fight:
      kit.actor(d, x, y, z, h, seed, hi, POSE.fight, seed * 2.1, 6.5, 0);
      return;
    case ACT.fall: {
      const u = clamp01(s / FALL_S);
      kit.actor(d, x, y, z, h, seed, hi, POSE.fall, seed, 1, u * u);
      return;
    }
    case ACT.hands:
      kit.actor(d, x, y, z, h, seed, hi, POSE.cheer, seed, 3, 0);
      return;
    case ACT.sit:
      kit.actor(d, x, y, z, h, seed, hi, POSE.sit, seed, 1, 0);
      return;
    case ACT.look:
      if (d.hold !== HOLD.none) break;
      kit.actor(d, x, y, z, h, seed, hi, POSE.point, seed, 1, clamp01(s * 2) * 0.8);
      return;
    case ACT.duck:
      kit.actor(d, x, y, z, h, seed, hi, POSE.duck, seed, 1, 0);
      return;
  }
  kit.person(d, x, y, z, h, seed, hi, d.pose, null);
}
