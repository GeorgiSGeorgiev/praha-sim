// People at a zebra blocked by a traffic jam (M9 round 1, traffic step 6): they go round the cars that stand on it or
// between them where there is room, never through one, and the cars wait until they are clear.
import { describe, expect, it } from 'vitest';
import { OverlapCheck } from '../../lib/overlaps';
import { town, X, Z } from './town';
import { townsfolk } from './townsfolk';

/** The street east of the junction: cars stand on its zebra (4.7 m past the middle), `gap` m from one to the next. */
function jam(gap: number, lights: boolean, frees = Infinity) {
  const t = town(false, 1, lights);
  const f = townsfolk(t, 1, lights);
  const held: number[] = [];
  // (one lane out with its bumper past the zebra, one lane in with its bumper before it, the next close behind)
  for (const [l, at] of [
    [t.link(1, 0, true), [7.4, 7.4 + 4.5 + gap]],
    [t.link(1, 0), [250 - 2.6, 250 - 2.6 - 4.5 - gap]],
  ] as const)
    for (const s of at) {
      const i = t.add(l, s);
      t.V.hold[i] = s;
      held.push(i);
    }
  for (let q = 0; q < 6; q++)
    for (const second of [true, false]) f.add(1, 1 + q * 1.5, (q % 3) * 0.3 - 0.3, second);
  const check = new OverlapCheck();
  const P = f.sys.P!;
  const over = new Set<number>();
  const on = f.zebra(1);
  const was = new Set<number>();
  let deep = 0;
  let k = 0;
  const secs = t.until(() => {
    if (++k > frees * 10) for (const i of held) t.V.hold[i] = Infinity;
    for (const i of f.who) {
      if (P.link[i]! >> 1 === on) was.add(i);
      else if (was.has(i)) over.add(i);
    }
    for (const p of check.find(t.w.agents, [X - 60, Z - 60, X + 60, Z + 60], (s) => s, 0.02).people)
      deep = Math.max(deep, p.depth);
    return over.size === f.who.length;
  }, 110);
  return { secs, over: over.size, all: f.who.length, deep, bad: t.bad() };
}

describe('a zebra with cars standing on it', () => {
  for (const lights of [false, true]) {
    it(`people go through the gap between them (lights: ${lights})`, () => {
      const r = jam(2, lights);
      expect(r.over).toBe(r.all);
      // (with lights: 48 s of them red)
      expect(r.secs).toBeLessThan(lights ? 90 : 45);
      expect(r.deep).toBeLessThan(0.1);
      expect(r.bad).toBe('');
    });
    it(`the cars move off in the middle of it, and touch nobody (lights: ${lights})`, () => {
      const r = jam(1.6, lights, 12);
      expect(r.over).toBeGreaterThan(r.all * 0.7);
      expect(r.deep).toBeLessThan(0.1);
      expect(r.bad).toBe('');
    });
  }
  it('no gap wide enough: they wait', () => {
    const r = jam(0.4, false);
    expect(r.deep).toBeLessThan(0.1);
  });
});
