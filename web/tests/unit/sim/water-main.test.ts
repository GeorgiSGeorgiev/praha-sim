// A burst water main (M6 Part 6): snapped to the nearest street, it closes the street there to every
// vehicle, its puddle grows, and once repaired the street opens and the event goes.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { WaterMainSystem } from '../../../src/sim/events/water-main';
import { CLOSE_CAR, CLOSE_TRAM, REASON } from '../../../src/sim/closures';
import { EVENT, FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';

describe('a burst water main', () => {
  it('closes the street at the burst, grows a puddle and opens after the repair', () => {
    const w = createWorld(4, { vehicles: 120, peds: 0 }, {}, 600);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(grid(8, 250), 120);
    w.window.set({
      poly: [600, 700, 1600, 700, 1600, 1300, 600, 1300],
      camX: 1100,
      camZ: 1000,
      camY: 300,
      draw: 900,
    });
    w.time = Date.UTC(2026, 11, 2, 9, 0);
    w.speed = 1;
    const sys = new WaterMainSystem();
    const step = (dt: number) => {
      w.tick++;
      w.dt = dt;
      w.time += dt * 1000;
      traffic.tick(w, dt);
      sys.tick(w);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 20; k++) step(0.5);
    // 30 m off the street along z = 1000: snapped onto it
    sys.onCommand(w, { t: 'waterMain', x: 1130, z: 1030, repairS: 1800 });
    const c = w.closures.list.find((k) => k.reason === REASON.waterMain);
    expect(c).toBeDefined();
    expect(c!.modes & CLOSE_CAR && c!.modes & CLOSE_TRAM).toBeTruthy();
    expect(Math.abs(c!.line[1]! - 1000)).toBeLessThan(1);
    const row = () => w.events.list().find((e) => e.kind === EVENT.waterMain);
    expect(row()).toBeDefined();
    for (let k = 0; k < 600; k++) step(0.5);
    const r = row()!.items[0]!;
    expect(r).toBeGreaterThan(3);
    expect(r).toBeLessThanOrEqual(16);
    // 1800 game s after the burst it is repaired (300 stepped so far)
    for (let k = 0; k < 3100; k++) step(0.5);
    expect(w.closures.list.some((k) => k.reason === REASON.waterMain)).toBe(false);
    expect(row()).toBeUndefined();
    expect(sys.stats().repaired).toBe(1);
  });
});
