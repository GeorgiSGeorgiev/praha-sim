// The happiness of the houses on the built pilot data (M8 part 6): values in a sensible range, spread by
// place, moved by a finished project near it and by nothing far away, and cheap.
import { describe, expect, it } from 'vitest';
import type { MoodSystem } from '../../src/sim/mood';
import type { DistrictMood } from '../../src/sim/mood';
import { hasPilot, pilotSim } from './pilot';

describe.skipIf(!hasPilot)('happiness on the pilot', () => {
  it('spreads over the houses, follows the projects and costs little', { timeout: 120_000 }, async () => {
    const { w, sys } = await pilotSim(Date.UTC(2026, 5, 3, 9));
    const mood = sys('mood') as MoodSystem;
    const run = (ticks: number): number => {
      const t0 = performance.now();
      for (let i = 0; i < ticks; i++) {
        w.tick++;
        mood.tick(w, 0.1);
      }
      return (performance.now() - t0) / ticks;
    };
    run(3000);
    const v = [...mood.view('happiness')!.value].sort((a, b) => a - b);
    expect(v.length).toBeGreaterThan(5000);
    expect(v[0]!).toBeGreaterThan(20);
    expect(v.at(-1)!).toBeLessThan(95);
    expect(v[Math.floor(v.length * 0.95)]! - v[Math.floor(v.length * 0.05)]!).toBeGreaterThan(8);
    const districts = mood.districts() as DistrictMood[];
    expect(districts.length).toBe(10); // (the municipal districts the area reaches into)
    for (const d of districts) expect(d.reasons.length, d.name).toBeGreaterThanOrEqual(3);

    const near = mood.around(500, 700, 250).value;
    const far = mood.around(1200, -2300, 250).value;
    const send = (cmd: object): void => {
      for (const n of ['transit', 'traffic', 'mood']) sys(n).onCommand(w, { t: 'projects', ...cmd });
    };
    send({ done: ['con-wenceslas-tram'], finished: [[400, 500, 600, 900]] });
    run(6000);
    expect(mood.around(500, 700, 250).value).toBeGreaterThan(near + 1);
    expect(Math.abs(mood.around(1200, -2300, 250).value - far)).toBeLessThan(0.3);
    send({ done: [] });
    run(6000);
    expect(mood.around(500, 700, 250).value).toBeCloseTo(near, 1);
    expect(run(500)).toBeLessThan(1.5); // 0.1 ms on the dev PC; the budget of M8 is 0.3
  });
});
