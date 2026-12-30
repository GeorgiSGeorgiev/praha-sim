// The city is opened with the clock standing (?pause=1): what is made only once time passes must be there when the
// region grows, or it keeps the size of the first squares. (The way finder of the cars did: after the growth it sent
// cars onto streets that do not join theirs, and they shot across the city, 2026-12-30.)
import { describe, expect, it } from 'vitest';
import type { SimCore } from '../../../src/sim/core';
import { PROTOCOL_VERSION, type MainToSim } from '../../../src/sim/protocol';
import { emptyCity, Grower } from '../../../src/sim/region/grow';
import { squareCorner } from '../../../src/sim/region/squares';
import type { Links } from '../../../src/sim/traffic/links';
import type { Vehicles } from '../../../src/sim/traffic/vehicles';
import { hasPilot, pilotFetch, pilotIndex, pilotUrls } from '../pilot';
import { ofSize, sizes } from './region-sizes';

const T = Date.UTC(2026, 11, 16, 7, 0, 0);
const init = (region: number[][]): Extract<MainToSim, { t: 'init' }> => ({
  t: 'init',
  v: PROTOCOL_VERSION,
  seed: 1,
  budget: { vehicles: 1200, peds: 200, parked: 900 },
  data: { ...pilotUrls(), region },
  time: T,
  speed: 0,
});
const view = (x: number, z: number): MainToSim => {
  const poly = [x - 400, z - 400, x + 400, z - 400, x + 400, z + 400, x - 400, z + 400];
  return { t: 'window', view: { poly, camX: x, camZ: z + 300, camY: 200, draw: 900 } };
};

describe.skipIf(!hasPilot)('the region grows of a city opened with the clock standing', () => {
  it('and every car drives on into a street that joins its own', { timeout: 240_000 }, async () => {
    const far = (q: number): number => {
      const [x, z] = squareCorner(q);
      return Math.hypot(x + 500, z + 500);
    };
    const all = Object.keys(pilotIndex().squares!.bytes).map(Number);
    const near = all.filter((q) => far(q) < 2000);
    const more = all.filter((q) => far(q) >= 2000 && far(q) < 3300);
    const back = pilotFetch();
    try {
      const changes = await new Grower().grow({ init: init([near]), said: [], n: 0, add: more });
      const live = await emptyCity(init([near]), [], [near]);
      await live.handle(view(1300, 300));
      await live.handle({ t: 'clock', time: T, speed: 1 });
      for (let i = 0; i < 100; i++) live.step(100);
      const old = sizes(live);
      expect(live.grow(changes)).toEqual([]);
      for (const n of sizes(live).dims) old.dims.delete(n);
      // (these two see to it themselves when they are next written)
      const own = /\.(mudUntil|densStamp|densVal)$/;
      expect(ofSize(live, old.dims).filter((p) => !own.test(p))).toEqual([]);
      const wrong = new Set<string>();
      let seen = 0;
      for (let i = 0; i < 300; i++) {
        live.step(100);
        seen += astray(live, wrong);
      }
      expect(seen).toBeGreaterThan(10_000);
      expect([...wrong].slice(0, 10)).toEqual([]);
    } finally {
      back();
    }
  });
});

/** Notes the cars whose next street does not begin where theirs ends; how many had one chosen. */
function astray(core: SimCore, wrong: Set<string>): number {
  const { veh: V, links: L } = (core.root() as { s: { traffic: { veh: Vehicles; links: Links } } }).s.traffic;
  let n = 0;
  for (let i = 0; i < V.n; i++) {
    if (!V.alive[i] || V.next[i]! < 0) continue;
    n++;
    if (L.from[V.next[i]!] !== L.to[V.link[i]!]) wrong.add(`${V.link[i]} -> ${V.next[i]}`);
  }
  return n;
}
