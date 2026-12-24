import { describe, expect, it } from 'vitest';
import { pedsFromNetwork, SPOT, type PedData } from '../../../src/sim/data/peds';
import { PedSystem } from '../../../src/sim/peds';
import { ARCH } from '../../../src/sim/peds/archetypes';
import { schoolOuting } from '../../../src/sim/peds/school-groups';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { createWorld } from '../../../src/sim/world';
import { grid } from './grid';

function data(): PedData {
  const d = pedsFromNetwork(grid());
  d.spotKind = Uint8Array.from([SPOT.sight, SPOT.park]);
  d.spotEdge = Uint32Array.from([22, 24]);
  d.spotS = Float32Array.from([120, 100]);
  d.spotWeight = Uint8Array.from([200, 200]);
  d.spotX = new Float32Array(2);
  d.spotZ = new Float32Array(2);
  d.density = new Float32Array(d.net.edgeFrom.length).fill(2);
  return d;
}

/** The biggest class seen, and the mean distance of its children from their middle. */
function run(time: number, ticks: number): { most: number; spread: number } {
  const w = createWorld(7, { vehicles: 0, peds: 400 }, {}, 1000);
  const sys = new PedSystem();
  void sys.init(w, 2);
  sys.setData(data(), 400);
  w.window.set({
    poly: [450, 450, 550, 450, 550, 550, 450, 550],
    camX: 500,
    camZ: 500,
    camY: 300,
    draw: 600,
  });
  w.time = time;
  w.speed = 1;
  let most = 0;
  let sum = 0;
  let n = 0;
  for (let t = 0; t < ticks; t++) {
    w.tick++;
    w.dt = 0.1;
    sys.tick(w, 0.1);
    w.agents.endTick(FLAG_SOURCE);
    if (t % 50) continue;
    const P = sys.P!;
    const by = [0, 1].map(
      (c) =>
      [...Array(P.n).keys()].filter((i) => P.alive[i] && P.arch[i] === ARCH.pupil && (sys.school as never as { of: Uint8Array }).of[i] === c + 1), // prettier-ignore
    );
    for (const kids of by) {
      most = Math.max(most, kids.length);
      if (kids.length < 10) continue;
      const x = kids.reduce((a, i) => a + P.dispX[i]!, 0) / kids.length;
      const z = kids.reduce((a, i) => a + P.dispZ[i]!, 0) / kids.length;
      sum += kids.reduce((a, i) => a + Math.hypot(P.dispX[i]! - x, P.dispZ[i]! - z), 0) / kids.length;
      n++;
    }
  }
  return { most, spread: sum / Math.max(n, 1) };
}

describe('school classes (B17)', () => {
  it('are out on weekday mornings in term time only', () => {
    expect(schoolOuting(10, 14, 3, 10)).toBe(true);
    expect(schoolOuting(10, 17, 6, 10)).toBe(false);
    expect(schoolOuting(7, 15, 3, 10)).toBe(false);
    expect(schoolOuting(12, 24, 4, 10)).toBe(false);
    expect(schoolOuting(10, 14, 3, 15)).toBe(false);
  });

  it('walk together and stay together', () => {
    const r = run(Date.UTC(2026, 9, 14, 8, 0), 3000); // Wednesday 10:00
    expect(r.most).toBe(14);
    expect(r.spread).toBeLessThan(8);
    expect(run(Date.UTC(2026, 6, 15, 8, 0), 1000).most).toBe(0);
  });
});
