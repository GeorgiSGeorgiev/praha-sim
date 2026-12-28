import { describe, expect, it } from 'vitest';
import { SimCore } from '../../../src/sim/core';
import { PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { ServiceClock } from '../../../src/sim/transit/service-clock';
import type { SimWorld } from '../../../src/sim/world';

// A slow frame is no jump of the clock: the main thread's time message half a second late put every tram of the
// city down anew, and a rider was left standing in the street (CI, 2026-12-28).
describe('the clock of a slow PC', () => {
  const T0 = Date.UTC(2026, 6, 15, 12);
  async function core(speed: number) {
    const clock = new ServiceClock();
    const jumps: boolean[] = [];
    const c = new SimCore(() => [
      {
        name: 'probe',
        init: () => {},
        tick: (w: SimWorld) => {
          clock.tick(w, () => 100);
          jumps.push(clock.jumped);
        },
      } as never,
    ]);
    const window = { x: 0, z: 0, r: 500 };
    await c.handle({
      t: 'init', v: PROTOCOL_VERSION, seed: 1, budget: { vehicles: 1, peds: 1 }, data: {}, time: T0, speed, view: window,
    } as never); // prettier-ignore
    c.step(100);
    jumps.length = 0; // (the first placing)
    return { c, jumps };
  }

  it.each([1, 4, 16])('runs on over late messages and late ticks at %i×', async (speed) => {
    const { c, jumps } = await core(speed);
    for (const late of [0.7, -0.7, 3]) {
      await c.handle({ t: 'clock', time: T0 + late * 60_000 * speed, speed, drift: true });
      c.step(100);
    }
    c.step(2000);
    expect(jumps).toEqual([false, false, false, false]);
  });

  it('jumps when somebody chooses another hour, also with a late message in the same tick', async () => {
    const { c, jumps } = await core(1);
    await c.handle({ t: 'clock', time: T0 + 3_600_000, speed: 1 });
    await c.handle({ t: 'clock', time: T0 + 3_600_500, speed: 1, drift: true });
    c.step(100);
    c.step(100);
    expect(jumps).toEqual([true, false]);
  });
});
