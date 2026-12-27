import { describe, expect, it } from 'vitest';
import {
  ACT,
  BACK_MPS,
  inTake,
  lengthOf,
  newTake,
  PHASE,
  resetTime,
  type Spot,
  type Step,
  takeAt,
} from '../../src/core/film-take';

const path: Step[] = [
  [0, 0, 0, 0, ACT.stand],
  [2, 0, 0, null, ACT.run],
  [6, 20, 0, null, ACT.walk],
  [12, 20, 8, 1, ACT.fall],
  [15, 20, 8, 1, ACT.fall],
];
const len = 18;
const back = lengthOf(path) / BACK_MPS;
const spot = (): Spot => ({ x: 0, y: 0, z: 0, h: 0, act: 0, since: 0, way: 0, speed: 0 });

describe('the takes of a film shoot', () => {
  it('run through talk, slate, action, cut and back, again and again; some are stopped, some are good', () => {
    const k = newTake();
    const seen = new Set<string>();
    let last = [0, 0];
    let stopped = 0;
    let good = 0;
    for (let t = 0; t < 3000; t += 0.1) {
      takeAt(t, len, back, 7, k);
      expect(k.u).toBeGreaterThanOrEqual(0);
      expect(k.u).toBeLessThanOrEqual(k.len + 1e-6);
      expect(k.n * 5 + k.phase).toBeGreaterThanOrEqual(last[0]! * 5 + last[1]!);
      if (k.n !== last[0] && k.stopped) stopped++;
      if (k.n !== last[0] && k.good) good++;
      if (k.stopped) expect(k.end).toBeLessThan(len);
      last = [k.n, k.phase];
      seen.add(String(k.phase));
    }
    expect(seen.size).toBe(5);
    expect(k.n).toBeGreaterThan(30);
    expect(stopped).toBeGreaterThan(3);
    expect(good).toBeGreaterThan(3);
  });

  it('nobody jumps or spins, and everybody is back at the mark before the next slate', () => {
    const k = newTake();
    const s = spot();
    let was: Spot | null = null;
    const dt = 1 / 30;
    for (let t = 0; t < 900; t += dt) {
      takeAt(t, len, back, 7, k);
      inTake(path, k, BACK_MPS, s);
      if (was) {
        expect(Math.hypot(s.x - was.x, s.z - was.z), `at ${t.toFixed(2)} ${k.phase}`).toBeLessThan(0.25);
        expect(
          Math.abs(Math.atan2(Math.sin(s.h - was.h), Math.cos(s.h - was.h))),
          `turn at ${t.toFixed(2)} ${k.phase} ${k.u.toFixed(2)}`,
        ).toBeLessThan(0.45);
      }
      was = { ...s };
      if (k.phase === PHASE.slate) expect(Math.hypot(s.x, s.z)).toBeLessThan(1e-6);
    }
    expect(resetTime(0)).toBeGreaterThan(5);
  });
});
