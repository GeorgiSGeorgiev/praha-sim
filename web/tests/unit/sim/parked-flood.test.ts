// Parked cars and the flood (M6b Part 2): most cars parked on a street the water closes drive off, the
// rest stay marked damaged, nothing new parks there, and after the water the damaged ones are towed.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_DAMAGED, FLAG_PARKED, FLAG_SOURCE } from '../../../src/sim/protocol';
import { NEVER_Q } from '../../../src/sim/data/flood';

describe('parked cars in a flood', () => {
  it('mostly leave, the rest are damaged, and are towed after', () => {
    const net = grid(8, 250);
    const w = createWorld(5, { vehicles: 600, peds: 0 }, {}, 3000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(net, 500, 400);
    w.window.set({
      poly: [700, 700, 1300, 700, 1300, 1300, 700, 1300],
      camX: 1000,
      camZ: 1000,
      camY: 300,
      draw: 700,
    });
    w.time = Date.UTC(2026, 11, 2, 22, 0); // night: the streets full of parked cars
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 0.5;
      w.time += 500;
      sys.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 200; k++) step();
    const parked = () => {
      let n = 0;
      let d = 0;
      for (let s = 0; s < w.agents.count; s++)
        if (w.agents.id[s] && w.agents.flags[s]! & FLAG_PARKED) {
          n++;
          if (w.agents.flags[s]! & FLAG_DAMAGED) d++;
        }
      return [n, d] as const;
    };
    const [n0] = parked();
    expect(n0).toBeGreaterThan(30);
    // every street floods at 1000 m³/s
    const E = net.edgeFrom.length;
    w.flood.roadQ = new Uint16Array(E).fill(1000);
    w.flood.roadQBar = new Uint16Array(E).fill(NEVER_Q);
    w.flood.q = 2000;
    w.flood.rev++;
    for (let k = 0; k < 120; k++) step();
    const [n1, d1] = parked();
    expect(d1).toBeGreaterThan(0);
    expect(d1).toBeLessThan(n0 * 0.35);
    expect(n1 - d1).toBeLessThan(n0 * 0.2);
    // the water goes: the damaged ones are taken away
    w.flood.q = 0;
    w.flood.rev++;
    for (let k = 0; k < 400; k++) step();
    const [, d2] = parked();
    expect(d2).toBeLessThan(d1);
  });
});
