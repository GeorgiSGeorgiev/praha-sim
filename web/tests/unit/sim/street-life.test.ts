import { describe, expect, it } from 'vitest';
import { parseStreetLife, type BuskerPlace } from '../../../src/sim/data/street-life';
import { pedsFromNetwork, SPOT, type PedData } from '../../../src/sim/data/peds';
import { PedSystem } from '../../../src/sim/peds';
import { ARCH, POSE } from '../../../src/sim/peds/archetypes';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { grid } from './grid';

const PLACE: BuskerPlace = [500, 520, 9, 21, 1, 1]; // odd hours
const LIFE = {
  version: 1,
  buskers: [PLACE],
  audience: 4,
  drunk: {
    share: Array.from({ length: 24 }, (_, h) => (h < 5 ? 0.5 : 0)),
    weekend: 1.6,
    areas: [],
    area: 1,
  },
  homeless: { perM: 0.004, winterNight: 0.5 },
};

function data(): PedData {
  const d = pedsFromNetwork(grid());
  d.spotKind = Uint8Array.from([SPOT.food, SPOT.bench]);
  d.spotEdge = Uint32Array.from([22, 24]);
  d.spotS = Float32Array.from([120, 100]);
  d.spotWeight = Uint8Array.from([200, 200]);
  d.spotX = new Float32Array(2);
  d.spotZ = new Float32Array(2);
  d.density = new Float32Array(d.net.edgeFrom.length).fill(12); // a busy place
  return d;
}

function run(time: number, ticks: number) {
  const w = createWorld(7, { vehicles: 0, peds: 500 }, {}, 1000);
  w.streetLife = parseStreetLife(LIFE);
  const sys = new PedSystem();
  void sys.init(w, 2);
  sys.setData(data(), 500);
  const poly = [400, 400, 600, 400, 600, 600, 400, 600];
  w.window.set({ poly, camX: 500, camZ: 500, camY: 300, draw: 600 });
  w.time = time;
  w.speed = 1;
  const seen = new Array<number>(ARCH.busker + 1).fill(0);
  let heard = 0;
  let facing = 1;
  for (let t = 0; t < ticks; t++) {
    w.tick++;
    w.dt = 0.1;
    sys.tick(w, 0.1);
    const P = sys.P!;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      seen[P.arch[i]!] = Math.max(seen[P.arch[i]!]!, 1);
      const b = P.hears[i]! - 1;
      if (b < 0 || !P.settled[i]) continue;
      heard++;
      const o = 4 * P.slot[i]!;
      const pos = w.agents.pos;
      const to = Math.atan2(P.dispZ[b]! - pos[o + 2]!, P.dispX[b]! - pos[o]!);
      facing = Math.min(facing, Math.cos(to - pos[o + 3]!));
    }
    w.agents.endTick(FLAG_SOURCE);
  }
  return { w, sys, seen, heard, facing };
}

describe('street life', () => {
  it('a busker plays at the allowed place in the allowed hour, and people stop to listen', () => {
    const r = run(Date.UTC(2026, 6, 2, 11, 10), 1500); // 13:10 Prague
    const P = r.sys.P!;
    const buskers = [...Array(P.n).keys()].filter((i) => P.alive[i] && P.arch[i] === ARCH.busker);
    expect(buskers.length).toBe(1);
    expect(P.pose[buskers[0]!]).toBe(POSE.stand);
    expect(Math.hypot(P.dispX[buskers[0]!]! - 500, P.dispZ[buskers[0]!]! - 520)).toBeLessThan(15);
    expect(r.heard).toBeGreaterThan(0);
    expect(r.facing).toBeGreaterThan(0.95);
    expect(r.seen[ARCH.drunk]).toBe(0); // not at one in the afternoon
  });

  it('nobody plays in the other bank’s hour, or at night', () => {
    expect(run(Date.UTC(2026, 6, 2, 12, 10), 200).seen[ARCH.busker]).toBe(0);
    expect(run(Date.UTC(2026, 6, 2, 23, 10), 200).seen[ARCH.busker]).toBe(0);
  });

  it('some people near bars have had a drink at night, none by day', () => {
    expect(run(Date.UTC(2026, 6, 2, 23, 10), 1500).seen[ARCH.drunk]).toBe(1); // 01:10
  });

  it('people without a home are as many as the density gives, everywhere alike', () => {
    const { sys } = run(Date.UTC(2026, 6, 2, 11, 10), 400);
    const life = sys.life!;
    const L = sys.links!;
    let want = 0;
    let len = 0;
    for (let e = 0; e < L.length.length / 2; e++) {
      want += life.target(e);
      len += L.length[2 * e]!;
      expect(life.count[e]!).toBeGreaterThanOrEqual(0);
    }
    expect(want / len).toBeGreaterThan(0.004 * 0.7);
    expect(want / len).toBeLessThan(0.004 * 1.3);
  });

  it('is deterministic', () => {
    const a = run(Date.UTC(2026, 6, 2, 11, 10), 200).w.agents.pos;
    expect(Array.from(a)).toEqual(Array.from(run(Date.UTC(2026, 6, 2, 11, 10), 200).w.agents.pos));
  });
});
