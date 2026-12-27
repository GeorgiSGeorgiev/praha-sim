// Rockets, smoke, slicks and burning cars of the agent chase (M9 part 13 B). Everything follows from the time and the
// cues of the simulation (sim/events/chase.ts), so a pause stops it and nothing has to be remembered.
import { CUE, type ChaseView } from '../../sim/events/chase';
import { clamp01, hash } from '../fx/crowd-util';
import { explode, rocketAt } from './bangs';
import { GLOW } from './glow';
import { SOFT } from './soft';
import type { Stage } from './stage';

const PUFF_S = 7;
/** Smoke of an explosion hangs so long after its own time. */
const LATE_S = 14;
const [GREY, WHITE] = [0x8d9094, 0xe4e8ec];
/** Up to this second its bangs were heard. */
let heard = 0;

/** `t`: seconds since "action". */
export function chaseFx(S: Stage, view: ChaseView, t: number): void {
  const c = view.cues;
  const was = heard;
  heard = t;
  for (let k = 0; k < c.length; k += 7) {
    const [what, from, to, x0, z0, x1, z1] = [c[k]!, c[k + 1]!, c[k + 2]!, c[k + 3]!, c[k + 4]!, c[k + 5]!, c[k + 6]!]; // prettier-ignore
    if (t < from || t > to + (what === CUE.blast ? LATE_S : PUFF_S)) continue;
    const y0 = S.ground(x0, z0);
    const y1 = S.ground(x1, z1);
    if (Number.isNaN(y0) || Number.isNaN(y1)) continue;
    const now = was < from && t - was < 0.6;
    const h = Math.atan2(z1 - z0, x1 - x0);
    if (what === CUE.rocket) {
      // (out of a tube at the tail of the car, into the grille of the one behind)
      rocketAt(
        S,
        t - from,
        [x0 - Math.cos(h) * -2.1, y0 + 0.62, z0 - Math.sin(h) * -2.1],
        [x1, y1 + 0.6, z1],
      );
      if (now) S.bang('shot', x0, y0 + 1, z0, 1);
    } else if (what === CUE.smoke) {
      for (let q = 0; q < 54; q++) {
        const v = q / 54;
        const age = t - from - v * 1.8;
        if (age < 0 || age > PUFF_S) continue;
        const o = (hash(q, 3) - 0.5) * 3.4;
        const wide = 1.3 + 2.6 * Math.sqrt(age);
        const [x, z] = [x0 + (x1 - x0) * v - Math.sin(h) * o, z0 + (z1 - z0) * v + Math.cos(h) * o];
        const y = y0 + (y1 - y0) * v;
        S.soft.put(SOFT.smoke, x, y + wide * 0.3 + age * 0.1, z, y, wide, wide * 0.8, GREY, clamp01(age * 3) * (1 - age / PUFF_S) * 0.9, age / PUFF_S, hash(q, 5)); // prettier-ignore
      }
    } else if (what === CUE.slick) {
      const up = clamp01((t - from) * 2) * clamp01((to + PUFF_S - t) / 5);
      // one puddle that runs along the lane, and the sky in it
      const long = Math.hypot(x1 - x0, z1 - z0);
      const [cx, cz] = [Math.cos(h), Math.sin(h)];
      const m = Math.min(9, long * 0.7);
      for (let q = 0; q < 9; q++) {
        const v = long * 0.6 + (q / 8 - 0.5) * m;
        const o = (hash(q, 9) - 0.5) * 1.1;
        const [x, z] = [x0 + cx * v - cz * o, z0 + cz * v + cx * o];
        const grow = 0.4 + 0.6 * clamp01((t - from - q * 0.07) * 1.6);
        S.glow.put(GLOW.shade, x, S.ground(x, z) + 0.05, z, h, (3.4 + hash(q, 5)) * grow, (2.5 + hash(q, 6)) * grow, 0, 0.95 * up); // prettier-ignore
        if (q % 2)
          S.glow.put(GLOW.pool, x, S.ground(x, z) + 0.07, z, h, 2.6 * grow, 0.9 * grow, q % 4 === 1 ? 0x9fb8d8 : 0xb08fc8, 0.16 * up); // prettier-ignore
      }
    } else if (what === CUE.steam) {
      // a bonnet pushed in: white steam that thins out
      const go = clamp01((to - t) / 12);
      if (now) S.bang('crash', x0, y0 + 1, z0, 0.9);
      for (let q = 0; q < 18; q++) {
        const u = ((t - from) * 0.3 + q / 18) % 1;
        if (u * 3.3 > t - from) continue;
        const wide = 0.5 + 1.9 * u;
        S.soft.put(SOFT.smoke, x0 + u * 1.1 + (hash(q, 2) - 0.5) * 0.7, y0 + 0.9 + u * 2.9, z0 + (hash(q, 4) - 0.5) * 0.7, y0, wide, wide, WHITE, go * 0.6 * (1 - u) * clamp01(u * 8), u, hash(q, 6)); // prettier-ignore
      }
    } else {
      explode(S, t - from, to - from, x0, y0, z0, 1.1, 1 + k);
      if (now) S.bang('boom', x0, y0 + 1, z0, 1);
    }
  }
}
