// An open market fills the walkways round it, a shut one does not (sim/peds/fair-crowds.ts).
import { describe, expect, it } from 'vitest';
import type { Fair } from '../../../src/core/fairs';
import { FairCrowds } from '../../../src/sim/peds/fair-crowds';
import { hasPilot, pilotSim } from '../pilot';

const FAIR = {
  id: 'test-market',
  kind: 'xmas',
  x: 0,
  z: 15,
  from: '11-28',
  to: '01-06',
  hours: [10, 22],
  crowd: 8000,
  stalls: [],
} as unknown as Fair;

async function evening(day: number, fair: boolean) {
  const { core, sys } = await pilotSim(Date.UTC(2026, 11, day, 16), { vehicles: 0, peds: 1500, parked: 0 });
  const peds = sys('peds');
  peds.fairs = fair ? new FairCrowds(peds.data, [FAIR]) : null;
  const r = 420;
  const view = { poly: [-r, -r, r, -r, r, r, -r, r], camX: 0, camZ: 0, camY: 300, draw: 900 };
  await core.handle({ t: 'jump', view });
  let near = 0;
  let looks = 0;
  for (let k = 0; k < 600; k++) {
    if (k % 20 === 0) await core.handle({ t: 'window', view });
    core.step(100, () => 0);
    if (k < 300 || k % 20) continue;
    looks++;
    const P = peds.P;
    for (let i = 0; i < P.n; i++) if (P.alive[i] && Math.hypot(P.dispX[i], P.dispZ[i] - 15) < 60) near++;
  }
  return { near: near / looks, open: peds.fairs?.open ?? 0 };
}

describe.skipIf(!hasPilot)('people round a market on the pilot data', () => {
  it('are more while it is open', { timeout: 90000 }, async () => {
    const without = await evening(12, false);
    const now = await evening(12, true);
    console.log(JSON.stringify({ without, now }));
    expect(now.open).toBe(1);
    expect(now.near).toBeGreaterThan(1.3 * without.near);
  });
});
