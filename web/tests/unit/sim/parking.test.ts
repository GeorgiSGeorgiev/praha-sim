import { describe, expect, it } from 'vitest';
import { TrafficSystem } from '../../../src/sim/traffic';
import { buildLinks } from '../../../src/sim/traffic/links';
import { DELIVERY_P, Parking } from '../../../src/sim/traffic/parking';
import { createWorld } from '../../../src/sim/world';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { ZONE_VISIBLE } from '../../../src/sim/lod-window';
import { grid } from './grid';
import type { TrafficWindow } from '../../../src/sim/traffic/window';
import type { Stepper } from '../../../src/sim/traffic/stepper';
import { KIND } from '../../../src/sim/kinds';
import { EDGE_BRIDGE } from '../../../src/sim/data/network';

describe('kerb parking', () => {
  it('estimates spaces by road class and has a sane occupancy profile', () => {
    const net = grid();
    const L = buildLinks(net);
    const P = new Parking(net, L, 1000, null);
    let main = 0;
    let side = 0;
    for (let l = 0; l < L.n; l++) {
      const c = P.spStart[l + 1]! - P.spStart[l]!;
      if (L.cls[l] === 3) main += c;
      else side += c;
      for (let k = P.spStart[l]!; k < P.spStart[l + 1]!; k++) {
        expect(P.spS[k]!).toBeGreaterThan(5);
        expect(P.spS[k]!).toBeLessThan(L.length[l]! - 5);
        expect(P.linkOf(k)).toBe(l);
      }
    }
    expect(main).toBe(0); // no kerb parking on main roads (estimate)
    expect(side).toBeGreaterThan(100);
    for (let h = 0; h < 24; h++) {
      expect(P.occupancy(h)).toBeGreaterThan(0);
      expect(P.occupancy(h)).toBeLessThanOrEqual(1);
    }
    expect(P.occupancy(3)).toBeGreaterThan(P.occupancy(10)); // fuller at night
  });

  it('has no kerb spaces on bridges, in tunnels or on deck ramps', () => {
    const net = grid();
    const before = new Parking(net, buildLinks(net), 1000, null);
    let e = 0;
    while (before.spStart[2 * e + 1]! === before.spStart[2 * e]!) e++; // an edge with spaces
    net.edgeFlags[e] = net.edgeFlags[e]! | EDGE_BRIDGE;
    const f = e + 1;
    net.vflags[net.vertStart[f]!] = 1; // one vertex of the next edge on a deck
    const P = new Parking(net, buildLinks(net), 1000, null);
    for (const x of [e, f])
      for (const l of [2 * x, 2 * x + 1]) expect(P.spStart[l + 1]! - P.spStart[l]!).toBe(0);
    expect(P.spaces).toBeGreaterThan(0);
  });

  it('fills hidden spaces only, and cars pull out and park keeping their agent id', () => {
    const w = createWorld(5, { vehicles: 400, peds: 0, parked: 600 }, {}, 3000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(grid(), 400, 600);
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 7, 0); // 08:00 Prague, peak turnover
    w.speed = 1;
    const P = sys.parking!;
    const seen = new Set<number>();
    const spawnedInView: number[] = [];
    const wasParked = new Set<number>();
    const wasMoving = new Set<number>();
    let unparked = 0;
    let parkedAfterMoving = 0;
    for (let t = 0; t < 3000; t++) {
      w.tick++;
      w.dt = 1;
      sys.tick(w, 1);
      for (let s = 0; s < w.agents.count; s++) {
        const id = w.agents.id[s]!;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        if (w.agents.flags[s]! & FLAG_SOURCE) continue;
        const o = s * 4;
        if (w.window.zone(w.agents.pos[o]!, w.agents.pos[o + 2]!) === ZONE_VISIBLE) spawnedInView.push(id);
      }
      w.agents.endTick(FLAG_SOURCE);
      const V = sys.veh!;
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i]) continue;
        const id = w.agents.id[V.slot[i]!]!;
        if (wasParked.has(id) && !wasMoving.has(id)) unparked++;
        wasMoving.add(id);
      }
      for (let k = 0; k < P.spaces; k++) {
        const slot = P.spSlot[k]!;
        if (slot < 0) continue;
        const id = w.agents.id[slot]!;
        if (wasMoving.has(id) && !wasParked.has(id)) parkedAfterMoving++;
        wasParked.add(id);
      }
    }
    expect(P.parked).toBeGreaterThan(50);
    expect(P.parked).toBeLessThanOrEqual(600);
    expect(spawnedInView).toEqual([]);
    expect(P.departed).toBeGreaterThan(0);
    expect(P.arrived).toBeGreaterThan(0);
    expect(unparked).toBeGreaterThan(0); // a parked car drove off as the same agent
    expect(parkedAfterMoving).toBeGreaterThan(0); // a moving car parked as the same agent
    // reservations are never leaked: every -2 belongs to a live vehicle heading for it
    const V = sys.veh!;
    const held = new Set<number>();
    for (let i = 0; i < V.n; i++) if (V.alive[i] && V.park[i]! >= 0) held.add(V.park[i]!);
    for (let k = 0; k < P.spaces; k++) if (P.spSlot[k] === -2) expect(held.has(k)).toBe(true);
  });

  it('vans and 3.5 t trucks stop to deliver and leave after 3-12 minutes, box trucks never side by side', () => {
    const w = createWorld(6, { vehicles: 400, peds: 0, parked: 600 }, {}, 3000);
    const sys = new TrafficSystem();
    void sys.init(w, 0);
    sys.setNetwork(grid(), 400, 600);
    w.window.set({
      poly: [400, 400, 600, 400, 600, 600, 400, 600],
      camX: 500,
      camZ: 500,
      camY: 400,
      draw: 600,
    });
    w.time = Date.UTC(2026, 11, 2, 8, 0); // 09:00 Prague
    w.speed = 1;
    const inner = sys as unknown as { window: TrafficWindow | null; stepper: Stepper | null };
    // every van and box truck stops at its first free space
    inner.window!.mix.stopFactor = 1 / DELIVERY_P;
    const P = sys.parking!;
    const start = new Map<number, number>();
    const dwell: number[] = [];
    for (let t = 0; t < 2400; t++) {
      w.tick++;
      w.dt = 1;
      sys.tick(w, 1);
      w.agents.endTick(FLAG_SOURCE);
      inner.window!.mix.stopFactor = 1 / DELIVERY_P;
      for (let k = 0; k < P.spaces; k++) {
        const on = P.spSlot[k]! >= 0 && P.spUntil[k]! > 0;
        if (on && !start.has(k)) start.set(k, inner.stepper!.t);
        if (!on && start.has(k)) {
          dwell.push(inner.stepper!.t - start.get(k)!);
          start.delete(k);
        }
        if (P.spSlot[k] !== -1 && P.spKind[k] === KIND.truck35 && k + 1 < P.spStart[P.linkOf(k) + 1]!)
          expect(P.spSlot[k + 1] !== -1 && P.spKind[k + 1] === KIND.truck35).toBe(false);
      }
    }
    expect(P.deliveries).toBeGreaterThan(5);
    const left = dwell.filter((d) => d > 0);
    expect(left.length).toBeGreaterThan(0);
    // dropped or filled-away stops end early; those that drove off waited their dwell
    expect(Math.max(...left)).toBeLessThan(12 * 60 + 30);
    expect(left.some((d) => d >= 180)).toBe(true);
  });
});
