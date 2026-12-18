import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { KIND } from '../../../src/sim/kinds';
import { ACC_TRUCK35_DAY, ACC_TRUCK6 } from '../../../src/sim/data/network';
import { BAN, Freight } from '../../../src/sim/traffic/freight';
import { STOP_LIMIT_S } from '../../../src/sim/traffic/enforcement';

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

  // seeds 1, 2 and 12 failed before 2026-12-18 (the lorry left at the area's edge before the police came)
  it.each([1, 2, 11, 12])(
    'a lorry in a zone without a permit is stopped within 8 agent minutes and fined after the check (seed %i)',
    (seed) => {
      const net = grid(8, 250);
      const access = new Uint8Array(net.edgeFrom.length);
      for (let e = 0; e < access.length; e++) {
        const mx = (net.nodeX[net.edgeFrom[e]!]! + net.nodeX[net.edgeTo[e]!]!) / 2;
        if (mx > 800) access[e] = ACC_TRUCK6;
      }
      net.access = access;
      const w = createWorld(seed, { vehicles: 500, peds: 0 }, {}, 3000);
      const sys = new TrafficSystem();
      void sys.init(w, 0);
      sys.setNetwork(net, 500);
      w.window.set({
        poly: [850, 850, 1150, 850, 1150, 1150, 850, 1150],
        camX: 1000,
        camZ: 1000,
        camY: 300,
        draw: 600,
      });
      w.time = Date.UTC(2026, 11, 2, 9, 0);
      w.speed = 1;
      const step = () => {
        w.tick++;
        w.dt = 0.5;
        sys.tick(w, 0.5);
        w.agents.endTick(FLAG_SOURCE);
      };
      for (let k = 0; k < 60; k++) step();
      const R = sys.response!;
      R.accidents.rate.fill(0);
      R.violations.speedingP = R.violations.redRunP = 0; // this scenario, not the drivers' violations
      R.scenes.police = [{ x: 1000, z: 1600 }];
      let spawned = false;
      for (let k = 0; k < 12 && !spawned; k++) {
        const before = sys.stats().spawnedByEditor ?? 0;
        sys.onCommand(w, { t: 'spawn', kind: KIND.truck18, x: 1000, z: 1000 + 30 * k, violate: true });
        spawned = (sys.stats().spawnedByEditor ?? 0) > before;
      }
      expect(spawned).toBe(true);
      const E = R.enforcement;
      for (let k = 0; k < 2 * 20 * 60 && E.fines === 0; k++) step();
      expect(E.violations).toBeGreaterThanOrEqual(1);
      expect(E.stopped).toBeGreaterThanOrEqual(1);
      expect(Math.max(...E.delays)).toBeLessThanOrEqual(STOP_LIMIT_S);
      expect(E.fines).toBeGreaterThanOrEqual(1);
      expect(R.scenes.unitsArrived).toBeGreaterThanOrEqual(1);
    },
  );
});
