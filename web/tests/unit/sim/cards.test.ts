// Whoever is clicked says where they drive: every place of that way is a number, also when the simulation holds only
// a part of the city (the way of a line vehicle goes on beyond it). Skipped without the built data.
import { describe, expect, it } from 'vitest';
import { isPedKind } from '../../../src/sim/kinds';
import { PROTOCOL_VERSION, type MainToSim } from '../../../src/sim/protocol';
import { emptyCity } from '../../../src/sim/region/grow';
import { squareCorner } from '../../../src/sim/region/squares';
import { hasPilot, pilotFetch, pilotIndex, pilotUrls } from '../pilot';

describe.skipIf(!hasPilot)('the way of a vehicle', () => {
  it('has no gaps in it', { timeout: 400_000 }, async () => {
    const near = Object.keys(pilotIndex().squares!.bytes)
      .map(Number)
      .filter((q) => {
        const [x, z] = squareCorner(q);
        return Math.hypot(x + 500 - 604, z + 500 - 828) < 1900;
      });
    const back = pilotFetch();
    try {
      const init: Extract<MainToSim, { t: 'init' }> = {
        t: 'init',
        v: PROTOCOL_VERSION,
        seed: 1,
        budget: { vehicles: 1200, peds: 300, parked: 900 },
        data: { ...pilotUrls(), region: [near] },
        time: Date.UTC(2026, 6, 15, 12),
        speed: 1,
      };
      const core = await emptyCity(init, [], [near]);
      const poly = [304, 528, 904, 528, 904, 1128, 304, 1128];
      await core.handle({ t: 'window', view: { poly, camX: 604, camZ: 928, camY: 150, draw: 900 } });
      const A = core.world!.agents;
      const bad: string[] = [];
      let told = 0;
      for (let round = 0; round < 40; round++) {
        for (let i = 0; i < 60; i++) core.step(100);
        // (the clock stands while someone is looked at)
        await core.handle({ t: 'clock', time: core.world!.time, speed: 0 });
        for (let i = 0; i < 5; i++) core.step(100);
        await core.handle({ t: 'clock', time: core.world!.time, speed: 1 });
        for (let s = 0; s < A.id.length; s++) {
          if (!A.id[s]) continue;
          const what = `${isPedKind(A.kind[s]!) ? 'who' : 'vehicle'}:${A.id[s]}`;
          const [r] = (await core.handle({ t: 'query', id: 1, what })) as unknown as [
            { result: { way?: number[] } | null },
          ];
          if (!Number.isFinite(A.pos[s * 4]! + A.pos[s * 4 + 2]!)) bad.push(`pos ${A.kind[s]}`);
          const way = r.result?.way;
          if (!way?.length) continue;
          told++;
          // (a height may be missing: the way lies on the drawn ground there)
          if (way.some((v, i) => i % 3 !== 1 && !Number.isFinite(v)))
            bad.push(
              `${what} kind ${A.kind[s]} at ${A.pos[s * 4]},${A.pos[s * 4 + 2]}: ${way.slice(0, 12).join(' ')} … of ${way.length}`,
            );
        }
      }
      expect(told).toBeGreaterThan(50);
      expect(bad.slice(0, 20)).toEqual([]);
    } finally {
      back();
    }
  });
});
