import { describe, expect, it } from 'vitest';
import { Rng } from '../../../src/core/rng';
import { makeRoom, YIELD_P } from '../../../src/sim/peds/make-room';
import { Walkers } from '../../../src/sim/peds/walkers';
import type { SimWorld } from '../../../src/sim/world';

describe('people on a shared surface', () => {
  it('keep to the sides, and step to the edge for a vehicle in about 80 % of the encounters', () => {
    let near = false;
    const w = {
      tick: 0,
      rng: new Rng(7),
      obstacles: { vehicleNear: () => near, found: 0 },
      agents: { level: new Uint8Array(1), nudge: new Uint32Array(1), kind: new Uint8Array(1) },
    } as unknown as SimWorld;
    const P = new Walkers(1);
    const i = P.add();
    const width = 6;
    // no vehicle: towards a side (at least half way out), never in the middle of the street
    expect(Math.abs(makeRoom(w, P, i, 0.02, width))).toBeGreaterThanOrEqual(1.5);
    let aside = 0;
    const N = 2000;
    for (let k = 0; k < N; k++) {
      near = true;
      w.tick = 3 * k; // a check tick for person 0
      const lat = makeRoom(w, P, i, 0.1, width);
      if (lat >= width / 2 - 0.4 - 1e-6) aside++;
      near = false;
      makeRoom(w, P, i, 0.1, width); // the vehicle has passed: the next one is a new encounter
    }
    expect(Math.abs(aside / N - YIELD_P)).toBeLessThan(0.04);
  });
});
