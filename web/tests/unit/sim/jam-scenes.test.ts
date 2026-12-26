// The scenes of M9 round 1, traffic: those the user reported (A, B, C) and others that lock up a junction, each to be
// resolved in SOON_S without a body in another. All watched by the check of the tests (tests/lib/overlaps.ts), which
// knows nothing of the driving code. `open`: not solved yet, the test says so when one is (it.fails).
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { OverlapCheck } from '../../lib/overlaps';
import { crowd, type CrowdSpec } from './crowd';
import { town, X, Z } from './town';
import { townsfolk } from './townsfolk';
import { randomTrips, yard } from './tram-yard';

/** A jam is to be resolved in about this long (s). */
const SOON_S = 30;
/** Bodies touching by less are a graze nobody sees (m). */
const GRAZE_M = 0.06;
/** Milliseconds a scene may take on a slow machine. */
const LONG = 60_000;

/** A crowd at a junction whose exits open after a while: all get through, nobody stands long, nothing touches. */
function through(o: CrowdSpec): void {
  const r = crowd(o);
  expect(r.over, `${r.secs} s`).toBe(true);
  expect(r.bad).toBe('');
  expect(r.deep, r.pair).toBeLessThan(GRAZE_M);
  expect(r.stood).toBeLessThan(SOON_S);
}

describe('A: lorries and cars stand in a circle in the middle of a wide junction', () => {
  // two lorries that turned in across each other and two cars from the east, with others behind them
  it.fails('the exits were full, then open again', () => through({ seed: 4, each: 4, shut: 25 }), LONG);
  it.fails('another one of them', () => through({ seed: 2, each: 4, shut: 25 }), LONG);
  it.fails('with people about', () => through({ seed: 49, each: 3, shut: 20, people: 14 }), LONG);
});

describe('B: a car and the people at the crossing it stands on wait for each other', () => {
  /** A car turns over a zebra whose waiting spot lies in its way, as at (454, -355); how long it stood for them. */
  const held = (turn: number, lights: boolean, beside: number): number => {
    const t = town(false, 1, lights);
    const f = townsfolk(t, 1, lights, beside);
    const from = t.link(-1, 0);
    const i = t.add(from, 236, t.link(turn ? 0 : 1, turn, true), KIND.car);
    const k = turn === 0 ? 1 : turn > 0 ? 2 : 0;
    for (let q = 0; q < 20; q++)
      for (const second of [true, false]) f.add(k, 0.4 + q * 1.8, (q % 3) * 0.3 - 0.3, second);
    let [now, worst] = [0, 0];
    const check = new OverlapCheck();
    t.until(() => {
      now = t.w.agents.vel[t.V.slot[i]!]! < 0.1 && t.V.link[i] !== from ? now + 0.1 : 0;
      worst = Math.max(worst, now);
      const hit = check.find(t.w.agents, [X - 60, Z - 60, X + 60, Z + 60], (s) => s, 0.05);
      for (const p of hit.people) expect(p.depth).toBeLessThan(0.25);
      return t.V.link[i] !== from && t.V.s[i]! > 25;
    }, 200);
    expect(t.bad()).toBe('');
    return worst;
  };
  it.fails('a left turn, with lights', () => expect(held(-1, true, -0.6)).toBeLessThan(SOON_S), LONG);
  it.fails('straight on, with lights', () => expect(held(0, true, -0.6)).toBeLessThan(SOON_S), LONG);
  it.fails('straight on, without', () => expect(held(0, false, -1.4)).toBeLessThan(SOON_S), LONG);
});

describe('C: trams at a junction of three lines never pass through each other', () => {
  it.fails(
    'nine trams of all types from three sides',
    () => {
      for (let seed = 1; seed <= 12; seed++) {
        const r = yard(randomTrips(seed, 9, 60));
        expect(r.deep, `seed ${seed} ${r.pair}`).toBeLessThan(GRAZE_M);
        expect(r.over).toBe(true);
      }
    },
    LONG,
  );
});
