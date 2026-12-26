// Vehicles that meet where they cannot pass get out of it by themselves (user 2026-12-25, bug 3;
// traffic/jams.ts): five small scenes, each to its end. In every one nobody is taken away, no body comes into
// another, nobody slides or turns on the spot, and the one that gives way does so once.
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { town, transit, X, Z } from './town';

describe('vehicles that meet where they cannot pass', () => {
  it('head-on in a narrow street: one backs out, the other passes, and it goes on', () => {
    const t = town(true);
    const into = t.link(1, 0, true);
    const a = t.add(into, 26);
    const b = t.add(into ^ 1, 250 - 34, t.link(-1, 0, true));
    const s = t.until(() => t.V.s[a]! > 150 && t.V.link[b] !== (into ^ 1), 150);
    expect(s).toBeLessThan(150);
    expect(t.jams.rings).toBeGreaterThan(0);
    expect(t.mine.filter((m) => m.turns > 0).length).toBeLessThanOrEqual(1);
    t.check();
  });

  it('the same with a queue behind each: the shorter one backs up, its last car first', () => {
    const t = town(true);
    const into = t.link(1, 0, true);
    for (const s of [26, 19]) t.add(into, s);
    for (const s of [34, 41, 48, 55]) t.add(into ^ 1, 250 - s, t.link(-1, 0, true));
    const s = t.until(
      () =>
        t.mine.slice(0, 2).every((m) => t.V.link[m.i] !== into || t.V.s[m.i]! > 120) &&
        t.mine.slice(2).every((m) => t.V.link[m.i] !== (into ^ 1)),
      240,
    );
    expect(s).toBeLessThan(240);
    expect(t.mine.filter((m) => m.turns > 0).length).toBeLessThanOrEqual(2);
    t.check();
  });

  it('a car on the rails before a tram: the car makes way, the tram never backs or leaves them', () => {
    const t = town();
    const from = t.link(-1, 0);
    // its nose over the track of the street it crosses
    const a = t.add(from, 249.5, t.link(1, 0, true));
    const tram = transit(t, KIND.tramT3, [
      [X + 1.6, Z + 30],
      [X + 1.6, Z - 60],
    ]);
    const s = t.until(() => tram.moved > 45 && t.V.link[a] !== from && t.V.s[a]! > 20, 120);
    expect(s).toBeLessThan(120);
    t.check();
  });

  it('a bus against a car in a narrow street: the car backs up to where the bus gets by', () => {
    const t = town(true);
    const into = t.link(1, 0, true);
    const a = t.add(into, 18);
    t.V.prev[a] = -1;
    const bus = transit(t, KIND.bus, [
      [X + 40, Z],
      [X + 6, Z],
      [X + 1, Z - 2],
      [X, Z - 7],
      [X, Z - 70],
    ]);
    const s = t.until(() => bus.moved > 70 && t.V.s[a]! > 60, 150);
    expect(s).toBeLessThan(150);
    expect(t.mine[0]!.turns).toBe(1);
    t.check();
  });

  it('a blocked junction, each of four in the way of the next: it opens', () => {
    const t = town();
    const ways: [number, number][] = [
      [-1, 0],
      [0, 1],
      [1, 0],
      [0, -1],
    ];
    for (const [x, z] of ways) t.add(t.link(x, z), 249.8, t.link(-x, -z, true));
    const s = t.until(
      () => t.mine.every((m) => t.V.link[m.i] !== t.link(0, 0 + 1) && t.V.s[m.i]! < 249 && t.V.s[m.i]! > 25),
      120,
    );
    expect(s).toBeLessThan(120);
    expect(t.jams.rings).toBeGreaterThan(0);
    t.check();
  });

  it('an ordinary queue is none: nobody manoeuvres', () => {
    const t = town();
    const from = t.link(-1, 0);
    const a = t.add(from, 200, t.link(1, 0, true));
    t.V.hold[a] = 200;
    for (const s of [193, 186, 179, 172]) t.add(from, s, t.link(1, 0, true));
    t.until(() => false, 60);
    expect(t.jams.rings).toBe(0);
    t.check();
  });
});
