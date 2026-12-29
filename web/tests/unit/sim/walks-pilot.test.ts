// Every crossing with a light lets people start in each cycle of its junction, long enough for a group to step off
// (seven people stood at Dvorecký Bridge, ring 1 2026-12-29: this says whether they wait or are shut out).
import { describe, expect, it } from 'vitest';
import { hasPilot, pilotSim } from '../pilot';

/** Seconds per cycle in which one may start. */
const LEAST_S = 2;

describe.skipIf(!hasPilot)('lights of the crossings', () => {
  it('everybody gets over in every cycle', { timeout: 120_000 }, async () => {
    const { core, sys } = await pilotSim(Date.UTC(2026, 5, 17, 10));
    for (let k = 0; k < 3000 && !sys('peds').xsig?.list.length; k++) core.step(100, () => 0);
    const X = sys('peds').xsig;
    const sig = sys('traffic').signals;
    const bad: string[] = [];
    const waits: number[] = [];
    const seen = new Set<number>();
    for (const e of X.list as Int32Array) {
      const n = X.item[e]!;
      if (seen.has(n)) continue;
      seen.add(n);
      const c = sig.ctrlList[X.ctrl[e]!]!;
      const cycle = sig.stages.cycle[c]!;
      let [may, red, most] = [0, 0, 0];
      for (let t = 0; t < 2 * cycle; t += 0.5)
        if (sig.left(n, 1000 + t) > X.clear[e]!) [may, red] = [may + 0.25, 0];
        else most = Math.max(most, (red += 0.5));
      waits.push(most);
      if (may < LEAST_S)
        bad.push(
          `${sig.ctrlX[X.ctrl[e]!]!.toFixed(0)},${sig.ctrlZ[X.ctrl[e]!]!.toFixed(0)} ${may} s of ${cycle.toFixed(0)}, needs ${X.clear[e]!.toFixed(0)}`,
        );
    }
    waits.sort((a, b) => b - a);
    if (process.env.SHOW) console.log('WALKS', seen.size, waits.slice(0, 5), waits[waits.length >> 1]);
    expect(seen.size).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  });
});
