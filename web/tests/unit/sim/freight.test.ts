import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { KIND } from '../../../src/sim/kinds';
import { ACC_TRUCK35_DAY, ACC_TRUCK6 } from '../../../src/sim/data/network';
import { BAN, Freight } from '../../../src/sim/traffic/freight';

describe('truck zones', () => {
  it('lorries without a permit never turn into a zone link unless there is no other way on', () => {
    const net = grid();
    // the east part of the town (edge middles east of x = 600) is an over-6 t zone
    const access = new Uint8Array(net.edgeFrom.length);
    for (let e = 0; e < access.length; e++) {
      const mx = (net.nodeX[net.edgeFrom[e]!]! + net.nodeX[net.edgeTo[e]!]!) / 2;
      if (mx > 600) access[e] = ACC_TRUCK6;
    }
    net.access = access;
    const w = createWorld(9, { vehicles: 400, peds: 0 }, {}, 2000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(net, 400);
    w.window.set({ poly: [0, 0, 1000, 0, 1000, 1000, 0, 1000], camX: 500, camZ: 500, camY: 600, draw: 900 });
    w.time = Date.UTC(2026, 11, 2, 9, 0); // Wednesday 10:00 Prague
    w.speed = 1;
    const step = () => {
      w.tick++;
      w.dt = 0.1;
      sys.tick(w, 0.1);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 30; k++) step();
    for (let k = 0; k < 24; k++)
      sys.onCommand(w, { t: 'spawn', kind: KIND.truck18, x: 60 + (k % 6) * 80, z: 250 * (k % 4) });
    const V = sys.veh!;
    const fr = sys['window']!.freight!;
    const barred = new Set<number>();
    const inside = new Set<number>();
    for (let k = 0; k < 900; k++) {
      step();
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i] || V.kind[i] !== KIND.truck18) continue;
        const slot = V.slot[i]!;
        if (fr.permit[slot]) continue;
        const id = w.agents.id[slot]!;
        barred.add(id);
        if (access[V.link[i]! >> 1]! & ACC_TRUCK6) inside.add(id);
      }
    }
    expect(barred.size).toBeGreaterThan(3);
    expect(inside.size).toBeLessThanOrEqual(fr.forcedIn);
  });

  it('bans over 3.5 t from the historic centre only on weekdays 08-18; spawned inside means a permit', () => {
    const f = new Freight(4);
    f.admit(0, KIND.truck, 0, 0.9); // outside, no permit
    f.admit(1, KIND.truck, ACC_TRUCK35_DAY, 0.9); // delivering inside
    f.setTime(2026, 12, 2, 10); // Wednesday
    expect(f.forbid(KIND.truck, 0) & ACC_TRUCK35_DAY).toBeTruthy();
    expect(f.forbid(KIND.truck, 1)).toBe(0);
    f.setTime(2026, 12, 2, 19);
    expect(f.forbid(KIND.truck, 0) & ACC_TRUCK35_DAY).toBe(0);
    f.setTime(2026, 12, 5, 10); // Saturday
    expect(f.forbid(KIND.truck, 0) & ACC_TRUCK35_DAY).toBe(0);
    expect(f.forbid(KIND.truck, 0) & ACC_TRUCK6).toBeTruthy();
    expect(BAN[KIND.truck35]).toBe(0);
    expect(f.forbid(KIND.car, 0)).toBe(0);
  });
});
