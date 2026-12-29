// Drivers go somewhere by the quickest way, and nobody drives in circles (user 2026-12-29).
import { describe, expect, it } from 'vitest';
import { buildLinks } from '../../../src/sim/traffic/links';
import { Demand } from '../../../src/sim/traffic/demand';
import { Trips } from '../../../src/sim/traffic/trips';
import { Vehicles } from '../../../src/sim/traffic/vehicles';
import { grid } from './grid';

function setup(n = 10, step = 200) {
  const net = grid(n, step);
  const L = buildLinks(net);
  const dead = new Uint8Array(L.n);
  const trips = new Trips(net, L, null, null, new Demand(L), dead, 8);
  const link = (a: number, b: number): number => {
    for (let k = L.outStart[a]!; k < L.outStart[a + 1]!; k++)
      if (L.to[L.outList[k]!] === b) return L.outList[k]!;
    throw new Error('no link');
  };
  const V = new Vehicles(64, L.laneBase[L.n]!);
  /** The way agent `id` drives from link l until its first goal is reached. */
  const drive = (id: number, l: number): number[] => {
    const way = [l];
    trips.begin(V, 0, 1);
    for (let k = 0; k < 60; k++) {
      const m = trips.next(0, id, l, 8, 0, -1);
      if (m < 0 || trips.goals > 1) break;
      way.push((l = m));
    }
    return way;
  };
  return { net, L, dead, trips, link, V, drive };
}

describe('trips', () => {
  it('leads every driver to a goal and never along the same street twice', () => {
    for (let id = 1; id < 60; id++) {
      const s = setup();
      const way = s.drive(id, s.link(60, 61));
      expect(way.length).toBeGreaterThan(3);
      expect(new Set(way.map((l) => l >> 1)).size).toBe(way.length);
    }
  });

  it('takes the quicker way: round a street where cars have stood for long', () => {
    const free = setup();
    const way = free.drive(7, free.link(60, 61));
    const s = setup();
    // a queue stands on the third street of that way
    const jam = way[2]!;
    for (let k = 0; k < 6; k++) {
      const i = s.V.add();
      s.V.link[i] = jam;
      s.V.stopT[i] = 200;
    }
    for (let k = 0; k < 30; k++) s.trips.begin(s.V, 0, 0);
    expect(s.trips.held(jam)).toBeGreaterThan(30);
    const other = s.drive(7, s.link(60, 61));
    expect(other).not.toContain(jam);
    expect(other.length).toBeGreaterThan(3);
  });

  it('keeps out of closed streets', () => {
    const free = setup();
    const way = free.drive(7, free.link(60, 61));
    const s = setup();
    s.dead[way[2]!] = 4;
    expect(s.drive(7, s.link(60, 61))).not.toContain(way[2]!);
  });
});
