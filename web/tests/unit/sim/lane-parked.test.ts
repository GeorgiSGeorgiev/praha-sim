// Nobody parks in a lane of another street (sim/traffic/lane-parked.ts), on the real pilot data.
import { describe, expect, it } from 'vitest';
import { hasPilot, pilotSim } from '../pilot';

describe.skipIf(!hasPilot)('parking spaces and the lanes of other streets', () => {
  it('leaves none of them in a lane, and most of them in use', { timeout: 60000 }, async () => {
    const { core, sys } = await pilotSim(Date.UTC(2026, 5, 17, 12), { vehicles: 100, peds: 20, parked: 500 });
    for (let k = 0; k < 3; k++) core.step(100);
    const tr = sys('traffic');
    const off = tr.counters.offLane as number;
    console.log('spaces', tr.parking.spaces, 'in a lane', off);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(0.05 * tr.parking.spaces);
    // the one that was found: (873, -3357)
    const at: number[] = [];
    tr.parking.takeOut(null, (x: number, z: number) => {
      if (Math.hypot(x - 873.3, z + 3356.9) < 1.5) at.push(x);
      return false;
    });
    expect(at).toEqual([]);
    // nor on a zebra, nor where people wait between two of them: (500, -625) was one
    const zebra = tr.counters.offZebra as number;
    console.log('on a zebra', zebra);
    expect(zebra).toBeGreaterThan(0);
    expect(zebra).toBeLessThan(0.05 * tr.parking.spaces);
    tr.parking.takeOut(null, (x: number, z: number) => {
      if (Math.hypot(x - 499.9, z + 624.7) < 1.5) at.push(x);
      return false;
    });
    expect(at).toEqual([]);
  });
});
