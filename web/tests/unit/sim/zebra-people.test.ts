// Cars let people over a zebra, also behind the corner (M9 round 1, traffic step 6): somebody who walks into the lane from the
// side used to be seen when the car could not stop any more.
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { OverlapCheck } from '../../lib/overlaps';
import { town, X, Z } from './town';
import { townsfolk } from './townsfolk';

/** Cars turn (-1 left, 0 straight on, 1 right) out of the west over the zebra there, people cross it one after another. */
function meet(turn: number, back: number): { deep: number; through: number; harsh: number } {
  const t = town(false, 1, false);
  const f = townsfolk(t, 1, false);
  const from = t.link(-1, 0);
  const cars = [0, 1, 2].map((q) => t.add(from, 200 - 12 * q, t.link(turn ? 0 : 1, turn, true), KIND.car));
  const k = turn === 0 ? 1 : turn > 0 ? 2 : 0;
  for (let q = 0; q < 6; q++)
    for (const second of [true, false]) f.add(k, back + q * 3, 0.1 * (q % 3), second);
  const check = new OverlapCheck();
  const V = t.V;
  for (const i of cars) V.v[i] = 8;
  const was = cars.map(() => 8);
  let [deep, harsh] = [0, 0];
  t.until(() => {
    cars.forEach((i, q) => {
      harsh = Math.max(harsh, (was[q]! - V.v[i]!) / 0.1);
      was[q] = V.v[i]!;
    });
    for (const p of check.find(t.w.agents, [X - 60, Z - 60, X + 60, Z + 60], (s) => s, 0.02).people)
      deep = Math.max(deep, p.depth);
    return cars.every((i) => V.link[i] !== from && V.s[i]! > 25);
  }, 90);
  expect(t.bad()).toBe('');
  return { deep, through: cars.filter((i) => V.link[i] !== from).length, harsh };
}

describe('people on a zebra and cars that come', () => {
  for (const turn of [-1, 0, 1])
    it(`nobody is touched (turn ${turn})`, () => {
      for (const back of [0.5, 2, 4, 7]) {
        const r = meet(turn, back);
        expect(r.deep, `back ${back}`).toBeLessThan(0.06);
        expect(r.through).toBe(3);
        expect(r.harsh).toBeLessThan(9);
      }
    }, 60_000);
});
