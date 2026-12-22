// Evacuees and onlookers at a fire (M6 Part 4, peds/gather.ts): residents come out and wait 60–100 m
// away, onlookers come once help is there, and all of them fade out when the fire is over.
import { describe, expect, it } from 'vitest';
import { PedSystem } from '../../../src/sim/peds';
import { pedsFromNetwork } from '../../../src/sim/data/peds';
import type { Walkers } from '../../../src/sim/peds/walkers';
import { ROLE } from '../../../src/sim/peds/gather';
import { createWorld } from '../../../src/sim/world';
import { EVENT, FLAG_SOURCE, STAGE, type SimEvent } from '../../../src/sim/protocol';
import { grid } from './grid';

describe('people at a fire', () => {
  it.each([2, 9])('residents leave and wait, onlookers come, all go when it is over (seed %i)', (seed) => {
    const w = createWorld(seed, { vehicles: 0, peds: 300 }, {}, 800);
    const sys = new PedSystem();
    void sys.init(w, 2);
    sys.setData(pedsFromNetwork(grid()), 300);
    w.window.set({
      poly: [300, 300, 900, 300, 900, 700, 300, 700],
      camX: 600,
      camZ: 500,
      camY: 300,
      draw: 600,
    });
    w.time = Date.UTC(2026, 6, 2, 11, 0);
    w.speed = 1;
    const P = (sys as unknown as { P: Walkers }).P;
    const step = () => {
      w.tick++;
      w.dt = 0.5;
      sys.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let t = 0; t < 100; t++) step();
    const fx = 610;
    const fz = 515;
    const row: SimEvent = {
      id: w.events.newId(),
      kind: EVENT.fire,
      x: fx,
      z: fz,
      stage: STAGE.reported,
      level: 0.2,
      units: 4,
      onSite: 0,
      age: 0,
      items: [],
      people: 30,
      // a third out so far: a third of the drawn ones (M6b: the building empties over minutes)
      evacuated: 10,
    };
    w.events.set(row);
    for (let t = 0; t < 20; t++) step();
    const roles = (r: number) => {
      const out: number[] = [];
      for (let i = 0; i < P.n; i++) if (P.alive[i] && P.role[i] === r) out.push(i);
      return out;
    };
    const ev = roles(ROLE.evacuee);
    expect(ev.length).toBe(10);
    // they walk off and wait, standing, 60–100 m (as the walkways allow) from the building
    for (let t = 0; t < 400; t++) step();
    let waiting = 0;
    for (const i of roles(ROLE.evacuee)) {
      const o = P.slot[i]! * 4;
      const d = Math.hypot(w.agents.pos[o]! - fx, w.agents.pos[o + 2]! - fz);
      if (P.timer[i]! > 1000 && d > 35 && d < 140) waiting++;
    }
    expect(waiting).toBeGreaterThanOrEqual(5);
    w.events.set({ ...row, stage: STAGE.onSite });
    for (let t = 0; t < 20; t++) step();
    // (placed at random points, kept where this small grid has a walkway: 1 to 6 over 20 seeds)
    expect(roles(ROLE.onlooker).length).toBeGreaterThanOrEqual(1);
    // everybody out: 30 drawn (the cap)
    w.events.set({ ...row, stage: STAGE.onSite, evacuated: 30 });
    for (let t = 0; t < 20; t++) step();
    expect(roles(ROLE.evacuee).length).toBe(30);
    w.events.set({ ...row, stage: STAGE.over });
    for (let t = 0; t < 20; t++) step();
    expect(roles(ROLE.evacuee).length + roles(ROLE.onlooker).length).toBe(0);
    expect(sys.stats().leftEvents).toBeGreaterThan(10);
  });
});
