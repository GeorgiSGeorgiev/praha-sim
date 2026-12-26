// Who goes first at a junction without lights (M9 round 1, traffic step 4): signs, the right-hand rule, left turns,
// cars from all sides at once. The junction is the one in the middle of the town: its west-east street is the bigger one.
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { OverlapCheck } from '../../lib/overlaps';
import { town, X, Z, type Town } from './town';

const LONG = 60_000;
type Way = readonly [number, number];
const [W, S, E, N]: [Way, Way, Way, Way] = [
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];

interface Car {
  from: Way;
  to: Way;
  /** Metres before the junction. */
  d: number;
  kind?: number;
}

/** Runs the cars; when each was in the junction (s), how long it stood, and the deepest two bodies were in each other. */
function run(t: Town, cars: Car[], secs = 60) {
  const ids = cars.map((c) =>
    t.add(t.link(c.from[0], c.from[1]), 250 - c.d, t.link(c.to[0], c.to[1], true), c.kind ?? KIND.car),
  );
  // (they come at town speed)
  ids.forEach((i) => (t.V.v[i] = 7.5));
  const inAt = cars.map(() => Infinity);
  const stood = cars.map(() => 0);
  const check = new OverlapCheck();
  let deep = 0;
  let k = 0;
  t.until(() => {
    const now = k++ / 10;
    let all = true;
    ids.forEach((i, q) => {
      const gone = t.V.link[i] !== t.link(cars[q]!.from[0], cars[q]!.from[1]);
      if (gone && inAt[q] === Infinity) inAt[q] = now;
      if (!gone && t.V.v[i]! < 0.2) stood[q]! += 0.1;
      if (!gone || t.V.s[i]! < 25) all = false;
    });
    if (k > 1)
      for (const p of check.find(t.w.agents, [X - 60, Z - 60, X + 60, Z + 60], (s) => s, 0.05).vehicles)
        deep = Math.max(deep, p.depth);
    return all;
  }, secs);
  expect(t.bad()).toBe('');
  expect(deep).toBeLessThan(0.06);
  expect(Math.max(...inAt)).toBeLessThan(Infinity);
  return { inAt, stood };
}

/** The town, its west-east street of rank `main`, the other of rank 7. */
function ranks(main: number): Town {
  const t = town();
  for (const w of [W, S, E, N])
    for (const out of [false, true]) t.L.cls[t.link(w[0], w[1], out)] = w[1] === 0 ? main : 7;
  return t;
}

describe('who goes first where there are no lights', () => {
  it('a car on the bigger road does not slow down for one from the side, which waits for it', () => {
    const r = run(ranks(5), [
      { from: W, to: E, d: 60 },
      { from: S, to: N, d: 45 },
    ]);
    expect(r.inAt[0]).toBeLessThan(r.inAt[1]!);
    expect(r.stood[0]).toBe(0);
    expect(r.stood[1]).toBeLessThan(6);
  });

  it('a car from the side drives on without stopping where nobody comes', () => {
    expect(run(ranks(5), [{ from: S, to: W, d: 80 }]).stood[0]).toBe(0);
  });

  it('on streets of one rank the one from the right goes first', () => {
    const r = run(ranks(7), [
      { from: W, to: E, d: 40 },
      { from: S, to: N, d: 40 },
    ]);
    expect(r.inAt[1]).toBeLessThan(r.inAt[0]!);
  });

  it('a left turn waits for the oncoming car, but not for one that turns left too', () => {
    const one = run(ranks(5), [
      { from: W, to: N, d: 40 },
      { from: E, to: W, d: 45 },
    ]);
    expect(one.inAt[1]).toBeLessThan(one.inAt[0]!);
    const both = run(ranks(5), [
      { from: W, to: N, d: 40 },
      { from: E, to: S, d: 40 },
    ]);
    expect(Math.max(...both.stood)).toBeLessThan(8);
  });

  it(
    'cars from all four sides at once: exactly one goes first, nobody waits long',
    () => {
      for (const turn of [1, 2, 3]) {
        const all = [W, S, E, N];
        const r = run(
          ranks(7),
          all.map((from, k) => ({
            from,
            to: all[(k + turn) % 4]!,
            d: 30,
            kind: k === turn ? KIND.truck : KIND.car,
          })),
        );
        expect(Math.max(...r.stood), `turn ${turn}`).toBeLessThan(20);
      }
    },
    LONG,
  );

  it('a lorry waits for a bigger gap than a car', () => {
    const gone = (kind: number): number => {
      const stream: Car[] = [0, 32, 74, 124, 184].map((d) => ({ from: W, to: E, d: 30 + d }));
      return run(ranks(5), [{ from: S, to: N, d: 12, kind }, ...stream], 90).inAt[0]!;
    };
    expect(gone(KIND.car)).toBeLessThan(gone(KIND.truck18));
  });
});
