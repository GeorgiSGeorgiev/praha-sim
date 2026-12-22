// Random disasters (M6b Part 6): none while off, about as many as set, only the ticked kinds, no salvo
// after a clock skip, the same ones for the same seed.
import { describe, expect, it } from 'vitest';
import type { MainToSim } from '../../../src/sim/protocol';
import { RandomDisasters, RANDOM_KINDS } from '../../../src/sim/events/random';
import { createWorld } from '../../../src/sim/world';

function run(
  seed: number,
  set: { perDay: number; kinds: readonly string[] } | null,
  days: number,
  stepS = 60,
) {
  const w = createWorld(seed, { vehicles: 0, peds: 0 }, {}, 10);
  w.flood.homes = { x: [10, 5000], z: [10, 5000], people: [20, 900] };
  const got: MainToSim[] = [];
  const r = new RandomDisasters((_, cmd) => got.push(cmd));
  r.init(w);
  w.time = 1e12;
  r.tick(w);
  if (set) r.onCommand(w, { t: 'random', ...set });
  for (let s = 0; s < days * 86400; s += stepS) {
    w.time += stepS * 1000;
    r.tick(w);
  }
  return { got, w, r };
}

describe('random disasters', () => {
  it('never strike while off, or with no kind ticked', () => {
    expect(run(1, null, 100).got).toEqual([]);
    expect(run(1, { perDay: 0, kinds: RANDOM_KINDS }, 100).got).toEqual([]);
    expect(run(1, { perDay: 12, kinds: [] }, 100).got).toEqual([]);
  });

  it('come about as often as set, of the ticked kinds, near the view', () => {
    const { got } = run(7, { perDay: 5, kinds: ['fire', 'outage'] }, 100);
    expect(got.length).toBeGreaterThan(420);
    expect(got.length).toBeLessThan(580);
    expect(new Set(got.map((c) => c.t))).toEqual(new Set(['fire', 'outage']));
    for (const c of got) expect('x' in c && c.x).toBe(10); // the far home is out of reach
  });

  it('are the same for the same seed and leave the city its own random numbers', () => {
    const a = run(3, { perDay: 12, kinds: RANDOM_KINDS }, 20);
    const b = run(3, { perDay: 12, kinds: RANDOM_KINDS }, 20);
    expect(a.got).toEqual(b.got);
    expect(a.w.rng.next()).toBe(createWorld(3, { vehicles: 0, peds: 0 }, {}, 10).rng.next());
  });

  it('bring no salvo when the clock skips two days', () => {
    expect(run(5, { perDay: 12, kinds: ['fire'] }, 20, 2 * 86400).got.length).toBeLessThanOrEqual(2);
  });

  it('wait while enough is going on', () => {
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 10);
    w.flood.homes = { x: [10], z: [10], people: [20] };
    for (let k = 0; k < 4; k++) w.events.set({ id: k + 1, items: [] } as never);
    let n = 0;
    const r = new RandomDisasters(() => n++);
    r.init(w);
    r.onCommand(w, { t: 'random', perDay: 12, kinds: ['fire'] });
    for (let s = 0; s < 5000; s++) {
      w.time += 60_000;
      r.tick(w);
    }
    expect(n).toBe(0);
    w.events.remove(1);
    w.time += 60_000;
    r.tick(w);
    expect(n).toBe(1);
  });
});
