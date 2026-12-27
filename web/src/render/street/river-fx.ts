// What the simulation does not carry of the race along the quay (sim/events/river-run.ts): the boat without a crew, the
// roof that flies off, the cable, the parachute and the one who hangs in it.
import type { StreetEventDef } from '../../core/street-events';
import { FLY_S, RiverScript } from '../../sim/events/river-run';
import { clamp01, hash } from '../fx/crowd-util';
import { puff } from './chase-fx';
import { filmDress } from './film/dress';
import { GLOW } from './glow';
import type { Stage } from './stage';

const CREAM = 0;
const DARK = 18;
const PURPLE = 7;
const RED = 4;
const DECK_M = 1.5;
/** He stands on the seat, held by the frame of the screen. */
const SEAT_M = 0.55;
const CHUTE_M = 3;

const mix = (a: number, b: number, u: number): number => a + (b - a) * u;

export class RiverFx {
  private readonly s: RiverScript;
  private readonly car = { x: 0, z: 0, h: 0 };
  private readonly boat = { x: 0, z: 0, h: 0 };
  private readonly rider = filmDress('fur', 1);

  /** The side the houses are on. */
  private readonly dry: 1 | -1;

  constructor(d: StreetEventDef) {
    this.s = new RiverScript(d.track!, d.river ?? 0);
    this.dry = (d.river ?? 0) > 0 ? -1 : 1;
  }

  /** `since` the event began, `t` since "action" (negative before). */
  draw(S: Stage, since: number, over: number, t: number): void {
    const { s, car, boat } = this;
    const up = clamp01(since / 4) * clamp01(1 - (over - 4) / 3);
    const a = Math.max(0, t);
    s.pose(0, a, car);
    s.boat(a, boat);
    const yc = S.ground(car.x, car.z);
    const water = S.ground(boat.x, boat.z);
    if (Number.isNaN(yc) || Number.isNaN(water)) return;
    const bob = water + 0.05 + 0.06 * Math.sin(since * 1.7);
    S.kit.put('ahab', boat.x, bob, boat.z, boat.h, 0, up);
    this.wake(S, a, water, up);
    if (t < 0) return;
    this.roof(S, t);
    this.cable(S, t, yc, bob);
    this.lift(S, t, yc, bob, up);
  }

  private wake(S: Stage, t: number, water: number, up: number): void {
    const p = this.at;
    this.s.boat(t, p);
    const v = Math.hypot(p.x - this.s.boat(Math.max(0, t - 0.2), this.old).x, p.z - this.old.z) / 0.2;
    const go = clamp01(v / 12) * up;
    if (go <= 0.02) return;
    for (let q = 0; q < 28; q++) {
      const age = (q + ((t * 9) % 1)) / 9;
      if (age > t) break;
      this.s.boat(t - age, p);
      const side = (q % 2 ? 1 : -1) * (0.5 + age * 0.9);
      const x = p.x - Math.cos(p.h) * 3.2 - Math.sin(p.h) * side;
      const z = p.z - Math.sin(p.h) * 3.2 + Math.cos(p.h) * side;
      const wide = 0.7 + age * 0.5;
      S.kit.put('puff', x, water + 0.06, z, q, CREAM, go * (1 - age / 3.2) * 0.8, 4, wide, wide, 0.12);
      if (q < 6) puff(S, x, water + 0.2 + 0.25 * hash(q, 2), z, 0.3, go * 0.8, CREAM);
    }
  }
  private readonly at = { x: 0, z: 0, h: 0 };
  private readonly old = { x: 0, z: 0, h: 0 };

  /** A bang, and the roof sails off to the side and slides to a stop. */
  private roof(S: Stage, t: number): void {
    const u = t - this.s.roof;
    if (u < 0) return;
    const p = this.s.pose(0, this.s.roof, this.at);
    const y = S.ground(p.x, p.z);
    if (Number.isNaN(y)) return;
    if (u < 0.5) {
      S.glow.put(GLOW.ball, this.car.x, y + 1.3, this.car.z, 0, 7, 7, 0xffb860, 2 * (1 - u * 2));
      for (let q = 0; q < 12; q++) {
        const w = hash(q, 1) * Math.PI * 2;
        const r = 0.4 + 2.6 * u;
        puff(
          S,
          this.car.x + Math.cos(w) * r,
          y + 1.2 + 1.6 * u * hash(q, 2),
          this.car.z + Math.sin(w) * r,
          0.5 + u,
          1 - u * 2,
          0,
          q % 3 ? 1 : 2,
        );
      }
    }
    if (u < 4)
      for (let q = 0; q < 10; q++)
        puff(
          S,
          p.x + Math.cos(p.h) * q * 1.1,
          y + 1.2 + u * 0.7 + hash(q, 4),
          p.z + Math.sin(p.h) * q * 1.1,
          0.6 + u * 0.6,
          0.6 * clamp01(u * 5) * (1 - u / 4),
          DARK,
        );
    // (away from the river: over the car, down behind it on the quay)
    const fall = 1.25;
    const f = Math.min(u, fall);
    const slide = 1 - Math.exp(-Math.max(0, u - fall) * 1.6);
    const go = 9 * f + 6 * slide;
    const o = this.dry * 0.9 * Math.min(1, u);
    const high = u < fall ? 1.2 + 5.2 * u - 4.9 * u * u + 0.36 * u : 0.05;
    const flat = u < fall ? Math.max(0.3, Math.abs(Math.cos(u * 7))) : 1;
    S.kit.put(
      'lostroof',
      p.x + Math.cos(p.h) * go - Math.sin(p.h) * o,
      y + Math.max(0.05, high),
      p.z + Math.sin(p.h) * go + Math.cos(p.h) * o,
      p.h + Math.min(u, fall + 0.6) * 4,
      PURPLE,
      1,
      0,
      1,
      1,
      flat,
    );
  }

  private cable(S: Stage, t: number, yc: number, yb: number): void {
    const u = t - this.s.cable;
    const end = this.s.lift + FLY_S;
    if (u < 0 || t > end) return;
    const { car, boat } = this;
    const f = clamp01(u / 0.7);
    const [x0, y0, z0] = [car.x + Math.cos(car.h) * 0.3, yc + 1.5, car.z + Math.sin(car.h) * 0.3];
    const [x1, y1, z1] = [
      mix(x0, boat.x, f),
      mix(y0, yb + 1.3, f) + Math.sin(f * Math.PI) * 1.2,
      mix(z0, boat.z, f),
    ];
    if (u < 0.7) S.kit.put('rocket', x1, y1, z1, Math.atan2(z1 - z0, x1 - x0), 0, 1);
    // links of a slack rope: level pieces, short enough to read as one line
    const n = 40;
    for (let k = 0; k < n; k++) {
      const w = (k + 0.5) / n;
      const sag = -0.5 * Math.sin(w * Math.PI) * f;
      const len = Math.hypot(x1 - x0, z1 - z0) / n;
      const h = Math.atan2(z1 - z0, x1 - x0);
      S.kit.put(
        'cable',
        mix(x0, x1, k / n),
        mix(y0, y1, w) + sag,
        mix(z0, z1, k / n),
        h,
        0,
        clamp01((end - t) * 2),
        0,
        len * 1.1,
        1,
        1.6,
      );
    }
  }

  /** Stands in the car, goes up under the parachute, comes down on the deck. */
  private lift(S: Stage, t: number, yc: number, yb: number, up: number): void {
    const { s, car, boat } = this;
    if (t < s.roof + 0.6) return;
    const f = s.over(t);
    const air = clamp01((t - s.lift) / FLY_S);
    const x = mix(car.x - Math.cos(car.h) * 0.5, boat.x - Math.cos(boat.h) * 1.4, f);
    const z = mix(car.z - Math.sin(car.h) * 0.5, boat.z - Math.sin(boat.h) * 1.4, f);
    const y = mix(yc + SEAT_M, yb + DECK_M, f) + Math.sin(air * Math.PI) * 9;
    const hi = up * clamp01((t - s.roof - 0.6) * 3);
    const flies = air > 0 && air < 1;
    S.kit.actor(this.rider, x, y, z, car.h, 5, hi, flies ? 7 : 12, 5, 1, 0);
    const open = clamp01((t - s.lift + 0.5) * 1.6) * clamp01((s.lift + FLY_S + 1.6 - t) / 1.4);
    if (open > 0) {
      const sink = air >= 1 ? 1 - open : 0;
      S.kit.put(
        'chute',
        x,
        y - sink * CHUTE_M,
        z,
        car.h,
        RED,
        hi * Math.min(1, open * 1.5),
        0,
        1,
        0.3 + 0.7 * open,
        0.4 + 0.6 * open,
      );
    }
  }
}
