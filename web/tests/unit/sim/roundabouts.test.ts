// Roundabouts (M9 round 1, traffic step 4b): light, heavy and jammed traffic, long vehicles, an exit that is blocked,
// tiny and two-lane ones, and trams through the middle. What has to hold everywhere: bodies never touch, nobody
// drives the wrong way round, every entry gets its turns, and the ring empties again.
import { describe, expect, it } from 'vitest';
import { ringRun, type RingRun } from './ring-town';

const mean = (x: readonly number[]): number => x.reduce((s, v) => s + v, 0) / Math.max(1, x.length);

function run(o: RingRun) {
  const r = ringRun(o);
  expect(r.t.L.rings.length).toBe(1);
  expect(r.deep, `bodies in each other: ${r.pair}`).toBeLessThan(0.05);
  expect(r.wrongWay).toBe(0);
  return {
    ...r,
    all: r.waits.flat(),
    longest: Math.max(...r.waits.map((x) => Math.max(0, ...x))),
    served: r.waits.map((x) => x.length),
  };
}

describe('roundabouts', () => {
  it('light traffic drives in without stopping when nobody is near', () => {
    const r = run({ seed: 1, flow: 120, secs: 240 });
    expect(r.stopped / r.all.length).toBeLessThan(0.15);
    expect(r.longest).toBeLessThan(20);
    expect(r.brake).toBeLessThan(5);
  });

  for (const seed of [1, 2, 3])
    it(`heavy traffic flows, and every entry gets its turns (seed ${seed})`, () => {
      const r = run({ seed, flow: 600, secs: 240 });
      expect(Math.min(...r.served)).toBeGreaterThan(12);
      expect(Math.max(...r.waits.map(mean))).toBeLessThan(35);
      expect(r.longest).toBeLessThan(90);
      expect(r.perMin.at(-1)).toBeGreaterThan(15);
    });

  it('lorries and buses fit round it and wait for a bigger gap', () => {
    const r = run({ seed: 2, flow: 250, secs: 240, long: 0.3 });
    expect(r.longest).toBeLessThan(70);
    expect(r.through / r.came).toBeGreaterThan(0.7);
  });

  it('a blocked way out does not lock it: the others go on, and it runs again after', () => {
    const r = run({ seed: 3, flow: 400, secs: 360, shut: [1, 60, 180] });
    expect(r.perMin[1]! + r.perMin[2]!).toBeGreaterThan(12);
    expect(r.perMin.at(-1)).toBeGreaterThan(15);
    expect(Math.min(...r.served)).toBeGreaterThan(10);
  });

  it('a tiny one, and one of two lanes', () => {
    expect(run({ seed: 4, flow: 200, secs: 240, radius: 6 }).longest).toBeLessThan(40);
    const two = run({ seed: 5, flow: 600, secs: 240, radius: 28, lanes: 2 });
    expect(two.longest).toBeLessThan(60);
    expect(two.through / two.came).toBeGreaterThan(0.6);
  });

  it.each([
    ['light', { seed: 1, flow: 150, secs: 240, trams: 45 }],
    ['heavy', { seed: 2, flow: 450, secs: 240, trams: 30, radius: 25 }],
    ['jammed', { seed: 3, flow: 400, secs: 300, trams: 45, radius: 25, shut: [1, 60, 180] as const }],
  ])('trams from both sides are never held up, nobody stands on the rails (%s)', (_, o) => {
    const r = run(o);
    expect(r.trams).toBeGreaterThan(6);
    expect(r.tramStood).toBeLessThan(2);
    expect(r.onRails).toBeLessThan(2);
    expect(r.perMin.at(-1)).toBeGreaterThan(5);
  });

  // The jams of M8 (jams.ts) back a car up onto the rails there: traffic step 8.
  it.fails('... nor in a small one full of cars', () => {
    const r = run({ seed: 2, flow: 450, secs: 300, trams: 30 });
    expect(r.tramStood).toBeLessThan(2);
  });
});
