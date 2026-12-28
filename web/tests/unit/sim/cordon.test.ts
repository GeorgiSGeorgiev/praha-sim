import { describe, expect, it } from 'vitest';
import { inCordon } from '../../../src/core/cordon';
import type { StreetEventDef } from '../../../src/core/street-events';
import { CLOSE_ALL, CLOSE_PED, Closures, covers, LEVEL, REASON } from '../../../src/sim/closures';
import { GatheringSystem } from '../../../src/sim/events/gatherings';
import { KIND } from '../../../src/sim/kinds';
import { FLAG_DRAPE, FLAG_PARKED } from '../../../src/sim/protocol';
import { createWorld } from '../../../src/sim/world';

const RING = [-20, -10, 20, -10, 20, 10, -20, 10];
const film = (more: Partial<StreetEventDef> = {}): StreetEventDef => ({
  id: 'film-a@b',
  kind: 'film',
  pool: 'film',
  name: { cs: 'a', en: 'a' },
  x: 0,
  z: 0,
  lines: [],
  hours: 3,
  people: 20,
  ground: [-8, -8, 8, -8, 8, 8, -8, 8],
  cordon: RING,
  floor: 190,
  ...more,
});

describe('the closed ground of a film set', () => {
  it('a ring shuts all of its inside to everybody, and opens again', () => {
    const C = new Closures();
    const id = C.addRing(REASON.demonstration, CLOSE_ALL, RING, 1.5, 0, LEVEL.ground);
    expect(C.shuts(CLOSE_PED, 0, 0)).toBe(true);
    expect(C.shuts(CLOSE_PED, 21, 0)).toBe(true); // (a step before the barriers too)
    expect(C.shuts(CLOSE_PED, 25, 0)).toBe(false);
    expect(covers({ line: RING, hw: 1 }, 0, 0)).toBe(false); // (a line alone is no ground)
    C.remove(id);
    expect(C.shuts(CLOSE_PED, 0, 0)).toBe(false);
  });

  it('who walks on a bridge over the set is not on it', () => {
    expect(inCordon(film(), 0, 0)).toBe(true);
    expect(inCordon(film(), 0, 0, 191)).toBe(true);
    expect(inCordon(film(), 0, 0, 197)).toBe(false);
    expect(inCordon(film({ y: 197 }), 0, 0, 197.3)).toBe(true);
    expect(inCordon(film({ y: 197 }), 0, 0)).toBe(false);
  });

  it('they film only once the last outsider has left; a parked car or an ambulance does not hold them', () => {
    const w = createWorld(7, {} as never, {} as never, 64);
    const g = new GatheringSystem();
    void g.init(w, 0);
    g.setData({ version: 3, events: [film()] });
    w.time = Date.UTC(2026, 5, 10, 10);
    const run = (s: number): void => {
      for (let k = 0; k < s * 10; k++) {
        w.tick++;
        w.calls.now += 0.1;
        g.tick(w, 0.1);
      }
    };
    const put = (kind: number, flags: number): number => {
      const s = w.agents.spawn(5, kind, flags);
      w.agents.set(s, 3, 0, 3, 0);
      return s;
    };
    const walker = put(KIND.ped, FLAG_DRAPE);
    put(KIND.car, FLAG_DRAPE | FLAG_PARKED);
    put(KIND.ambulance, FLAG_DRAPE);
    g.onCommand(w, { t: 'cityEvent', id: 'film-a@b' });
    run(20);
    expect(g.running[0]!.halt).toBe(true);
    expect(g.running[0]!.t).toBe(0);
    w.agents.set(walker, 30, 0, 3, 0);
    run(3);
    expect(g.running[0]!.halt).toBe(false);
    expect(g.running[0]!.t).toBeGreaterThan(0);
  });
});
