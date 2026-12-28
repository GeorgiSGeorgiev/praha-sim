import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppHandle } from '../../src/render/app';
import { KIND } from '../../src/sim/kinds';
import { getOff, getOn, ride, stillOff } from '../../src/ui/ride';

// Riding along at any frame rate: the view used to close 8 % of the gap each frame, so that on a slow PC a tram
// drove away from under it and the ride ended by itself (CI, 2026-12-28).

/** A tram that drives off at `v` m/s, 100 m from the view; the view's distance from it after `secs` at `fps`. */
async function rideFor(fps: number, v: number, secs: number): Promise<{ off: number; riding: boolean }> {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const view = { x: 0, z: 100 };
  const pos = new Float32Array([0, 0, 0, 0]);
  const sim = {
    n: 1,
    id: [7],
    kind: [KIND.tramHead],
    flags: [0],
    pos,
    query: () => Promise.resolve([0, 0, 0, 9, 1]),
  };
  Object.assign(app, {
    agents: { sim },
    target: () => ({ ...view }),
    moveTarget: (x: number, z: number) => Object.assign(view, { x, z }),
  });
  await getOn(app as unknown as AppHandle, () => Promise.resolve({ routes: [['9', '']], stops: ['A'] }));
  for (let i = 0; i < secs * fps; i++) {
    now += 1000 / fps;
    pos[0]! += v / fps;
    step();
  }
  return { off: Math.hypot(view.x - pos[0]!, view.z), riding: ride.value !== null };
}
let step = (): void => {};
const app = {
  onFrame: (cb: () => void) => (step = cb),
  follow: { stop: () => {} },
};

describe('riding along', () => {
  afterEach(() => {
    getOff();
    vi.restoreAllMocks();
  });
  it('holds the vehicle at 60 frames a second and at one, also at 4 times the speed', async () => {
    vi.stubGlobal('window', globalThis);
    for (const fps of [60, 20, 1.5, 1]) {
      const r = await rideFor(fps, 48, 5);
      expect(r.riding, `${fps} fps`).toBe(true);
      expect(r.off, `${fps} fps`).toBeLessThan(0.1);
    }
  });
  it('eases on the same way in one long frame as in many short ones', () => {
    expect(stillOff(0.5)).toBeCloseTo(stillOff(0.05) ** 10, 6);
  });
});
