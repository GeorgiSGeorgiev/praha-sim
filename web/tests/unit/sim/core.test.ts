import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SimCore } from '../../../src/sim/core';
import { AgentPool } from '../../../src/sim/agents';
import { LodWindow, ZONE_BUFFER, ZONE_OUTSIDE, ZONE_VISIBLE } from '../../../src/sim/lod-window';
import {
  FLAG_JUMP,
  FLAG_LEAVING,
  FLAG_SOURCE,
  SOURCE_TICKS,
  LEAVE_TICKS,
  PROTOCOL_VERSION,
  snapshotViews,
  type MainToSim,
  type SimView,
} from '../../../src/sim/protocol';
import type { SimSystem, SimWorld } from '../../../src/sim/world';
import { distancePresence, lerpAngle, modelShare } from '../../../src/render/agents/blend';
import { convexHull, footprintOf, simFootprint } from '../../../src/render/agents/footprint';
import { agentRate, parseSpeed, REAL_TIME } from '../../../src/core/clock';
import { hashString } from '../../../src/core/rng';

/** A test system: random walkers that spawn and despawn through the pool. */
function walkers(): SimSystem {
  let owner = 0;
  return {
    name: 'walkers',
    init: (_w, o) => {
      owner = o;
    },
    tick(w: SimWorld, dt: number) {
      const r = w.rng;
      if (w.agents.live < 50) {
        const s = w.agents.spawn(owner, 1);
        w.agents.set(s, r.range(-100, 100), 0, r.range(-100, 100), r.range(-3, 3));
      }
      for (let s = 0; s < w.agents.count; s++) {
        if (w.agents.owner[s] !== owner + 1) continue;
        const o = s * 4;
        w.agents.pos[o] = w.agents.pos[o]! + Math.cos(w.agents.pos[o + 3]!) * 10 * dt;
        w.agents.pos[o + 2] = w.agents.pos[o + 2]! + Math.sin(w.agents.pos[o + 3]!) * 10 * dt;
        if (r.next() < 0.02) w.agents.despawn(s, r.next() < 0.5);
      }
    },
  };
}

const view: SimView = { poly: [-50, -50, 50, -50, 50, 50, -50, 50], camX: 0, camZ: 0, camY: 300, draw: 1000 };

async function run(seed: number, ticks: number): Promise<string> {
  const core = new SimCore(() => [walkers()]);
  const init: MainToSim = {
    t: 'init',
    v: PROTOCOL_VERSION,
    seed,
    budget: { vehicles: 100, peds: 100 },
    data: {},
    time: 0,
    speed: 1,
  };
  await core.handle(init);
  await core.handle({ t: 'window', view });
  let hash = '';
  for (let i = 0; i < ticks; i++) {
    const m = core.step();
    if (m?.t !== 'snap') throw new Error('no snapshot');
    const v = snapshotViews(m.buf, (m.buf.byteLength / 22) | 0);
    const parts: string[] = [];
    for (let s = 0; s < m.count; s++) if (v.ids[s]) parts.push(`${v.ids[s]}:${v.pos[s * 4]!.toFixed(3)}`);
    hash = String(hashString(hash + parts.join(',')));
    await core.handle({ t: 'recycle', buf: m.buf });
  }
  return hash;
}

describe('sim core', () => {
  it('is deterministic: same seed, same commands → same snapshot hash', async () => {
    expect(await run(7, 200)).toBe(await run(7, 200));
    expect(await run(7, 200)).not.toBe(await run(8, 200));
  });

  it('rejects another protocol version', async () => {
    const core = new SimCore(() => []);
    const out = await core.handle({
      t: 'init',
      v: PROTOCOL_VERSION + 1,
      seed: 1,
      budget: { vehicles: 1, peds: 1 },
      data: {},
      time: 0,
      speed: 1,
    });
    expect(out[0]?.t).toBe('error');
  });
});

describe('agent pool', () => {
  it('keeps ids stable, never reuses them, and dissolves leaving agents for LEAVE_TICKS', () => {
    const p = new AgentPool(4);
    const a = p.spawn(0, 1);
    const b = p.spawn(0, 1);
    const idA = p.id[a];
    p.despawn(b, true);
    expect(p.flags[b]! & FLAG_LEAVING).toBeTruthy();
    for (let i = 0; i < LEAVE_TICKS - 1; i++) p.endTick(0);
    expect(p.id[b]).not.toBe(0);
    p.endTick(0);
    expect(p.id[b]).toBe(0);
    const c = p.spawn(0, 1);
    expect(c).toBe(b); // slot reused …
    expect(p.id[c]).toBeGreaterThan(idA!); // … under a fresh id
    expect(p.live).toBe(2);
    p.spawn(0, 1);
    p.spawn(0, 1);
    expect(p.spawn(0, 1)).toBe(-1); // full
  });
});

describe('LOD window', () => {
  it('classifies visible, buffer and outside points', () => {
    const w = new LodWindow();
    expect(w.zone(0, 0)).toBe(ZONE_OUTSIDE); // no view yet
    w.set({ poly: [-100, -100, 100, -100, 100, 100, -100, 100], camX: 0, camZ: 0, camY: 200, draw: 500 });
    expect(w.zone(0, 0)).toBe(ZONE_VISIBLE);
    expect(w.zone(180, 0)).toBe(ZONE_BUFFER); // grown by at least 150 m
    expect(w.zone(400, 0)).toBe(ZONE_OUTSIDE);
    // whom the camera follows is kept, wherever it is still looking
    const view = {
      poly: [-100, -100, 100, -100, 100, 100, -100, 100],
      camX: 0,
      camZ: 0,
      camY: 200,
      draw: 500,
    };
    expect(w.farOutside(900, 0)).toBe(true);
    w.set({ ...view, keep: [900, 10] });
    expect([w.farOutside(900, 0), w.hidden(900, 0), w.zone(900, 0)]).toEqual([false, false, ZONE_BUFFER]);
    w.set(view);
    expect(w.farOutside(900, 0)).toBe(true);
    // reversed winding works the same
    w.set({ poly: [-100, 100, 100, 100, 100, -100, -100, -100], camX: 0, camZ: 0, camY: 200, draw: 500 });
    expect(w.zone(0, 0)).toBe(ZONE_VISIBLE);
    // beyond the draw distance inside the footprint is buffer, not visible
    w.set({ poly: [-50, 0, 50, 0, 2000, -3000, -2000, -3000], camX: 0, camZ: 0, camY: 50, draw: 500 });
    expect(w.zone(0, -400)).toBe(ZONE_VISIBLE);
    expect(w.zone(0, -600)).toBe(ZONE_BUFFER);
    expect(w.zone(0, -900)).toBe(ZONE_OUTSIDE);
  });
});

describe('blend helpers and clocks', () => {
  it('lerps angles the short way and fades by distance', () => {
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 1);
    expect(distancePresence(100, 1000)).toBe(1);
    expect(distancePresence(1000, 1000)).toBe(0);
    expect(modelShare(100, 320)).toBe(1);
    expect(modelShare(400, 320)).toBe(0);
  });

  it('agents move physically at real time and 1×, faster at 4× and 16×', () => {
    expect(agentRate(0)).toBe(0);
    expect(agentRate(REAL_TIME)).toBe(1);
    expect(agentRate(1)).toBe(1);
    expect(agentRate(16)).toBe(16);
    expect(parseSpeed('rt')).toBe(REAL_TIME);
    expect(parseSpeed('4')).toBe(4);
    expect(parseSpeed('3')).toBeNull();
  });
});

describe('LOD window polygon', () => {
  it('accepts a convex polygon of up to 8 corners in either winding', () => {
    const oct: number[] = [];
    for (let i = 0; i < 8; i++)
      oct.push(Math.cos((i * Math.PI) / 4) * 100, Math.sin((i * Math.PI) / 4) * 100);
    for (const poly of [oct, [...oct].reverse()]) {
      // reversing the flat list swaps x and z per corner: still the same octagon, opposite winding
      const w = new LodWindow();
      w.set({ poly, camX: 0, camZ: 0, camY: 200, draw: 500 });
      expect(w.zone(0, 0)).toBe(ZONE_VISIBLE);
      expect(w.zone(90, 0)).toBe(ZONE_VISIBLE);
      expect(w.zone(80, 80)).toBe(ZONE_BUFFER); // outside the octagon's diagonal edge, inside the grown one
      expect(w.zone(2000, 0)).toBe(ZONE_OUTSIDE);
    }
  });
});

describe('sim footprint', () => {
  it('convex hull keeps the outer corners only', () => {
    const h = convexHull([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [5, 5],
      [5, 0],
    ]);
    expect(h).toHaveLength(4);
    expect(h).toContainEqual([10, 10]);
  });

  it('covers hills inside the near edge and valleys beyond the far edge', () => {
    const cam = new THREE.PerspectiveCamera(50, 1.5, 1, 20000);
    cam.position.set(0, 300, 300);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const flat = footprintOf(cam, 0);
    // terrain from −40 m (far side) to +60 m (near side)
    const poly = simFootprint(cam, 0, (_x, z) => (z > 0 ? 60 : -40));
    const w = new LodWindow();
    w.set({ poly: poly.flat(), camX: 0, camZ: 300, camY: 300, draw: 5000 });
    const flatW = new LodWindow();
    flatW.set({ poly: flat.flat(), camX: 0, camZ: 300, camY: 300, draw: 5000 });
    // a hill top just nearer than the flat near edge is on screen
    const nearZ = Math.max(...flat.map((p) => p[1])) + 10;
    const p = new THREE.Vector3(0, 60, nearZ).project(cam);
    expect(Math.abs(p.x) < 1 && Math.abs(p.y) < 1).toBe(true);
    expect(flatW.zone(0, nearZ)).not.toBe(ZONE_VISIBLE);
    expect(w.zone(0, nearZ)).toBe(ZONE_VISIBLE);
  });
});

describe('source flag', () => {
  it('stays set for SOURCE_TICKS so a renderer skipping snapshots still dissolves the agent in', () => {
    const pool = new AgentPool(4);
    const s = pool.spawn(0, 1, FLAG_SOURCE);
    for (let t = 1; t < SOURCE_TICKS; t++) {
      pool.endTick(FLAG_JUMP);
      expect(pool.flags[s]! & FLAG_SOURCE).toBeTruthy();
    }
    pool.endTick(FLAG_JUMP);
    expect(pool.flags[s]! & FLAG_SOURCE).toBe(0);
  });
});
