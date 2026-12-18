// The flood (M6 Part 5): the discharge closes the roads whose closing discharge it reaches (cars stop
// short and reroute, trams and buses get a band), the barriers keep them open once they are all up,
// and the event board shows it. The water-surface profile interpolates between the ladder's steps.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { NEVER_Q, wseAt, type FloodData } from '../../../src/sim/data/flood';
import { FloodSystem } from '../../../src/sim/events/flood';
import { FloodMetro, METRO_CLOSE_Q, metroLines } from '../../../src/sim/events/flood-metro';
import { CLOSE_BUS, REASON } from '../../../src/sim/closures';
import { EVENT, FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { createWorld } from '../../../src/sim/world';
import type { NetworkData } from '../../../src/sim/data/network';

/** Roads along z = 1000 close at 3000 m³/s without barriers and never with them. */
function floodFor(net: NetworkData): { d: FloodData; row: number[] } {
  const E = net.edgeFrom.length;
  const roadQ = new Uint16Array(E).fill(NEVER_Q);
  const roadQBar = new Uint16Array(E).fill(NEVER_Q);
  const row: number[] = [];
  for (let e = 0; e < E; e++) {
    const v0 = net.vertStart[e]!;
    const v1 = net.vertStart[e + 1]! - 1;
    if (Math.abs(net.vz[v0]! - 1000) < 1 && Math.abs(net.vz[v1]! - 1000) < 1) {
      roadQ[e] = 3000;
      row.push(e);
    }
  }
  const q = Uint16Array.from([1500, 3000, 6000]);
  return {
    row,
    d: {
      q,
      chainX: Float32Array.from([0, 2000]),
      chainZ: Float32Array.from([1000, 1000]),
      wse: Float32Array.from([190, 193, 197, 189, 192, 196]),
      x0: 0,
      z0: 0,
      cell: 5,
      nx: 400,
      nz: 400,
      index: new Uint32Array(0),
      ground: new Float32Array(0),
      chain: new Uint16Array(0),
      wetQ: new Uint16Array(0),
      wetQBar: new Uint16Array(0),
      roadQ,
      roadQBar,
      walkQ: new Uint16Array(0),
      walkQBar: new Uint16Array(0),
      barStart: Uint32Array.from([0]),
      barX: new Float32Array(0),
      barZ: new Float32Array(0),
      barTop: new Float32Array(0),
      barMobile: new Uint8Array(0),
    },
  };
}

describe('the flood', () => {
  it('interpolates the water surface between steps and clamps outside', () => {
    const { d } = floodFor(grid(4, 250));
    expect(wseAt(d, 0, 1000)).toBe(190);
    expect(wseAt(d, 0, 2250)).toBeCloseTo(191.5, 5);
    expect(wseAt(d, 1, 4500)).toBeCloseTo(194, 5);
    expect(wseAt(d, 1, 9000)).toBe(196);
  });

  it('closes the flooded roads at their discharge, lifts them behind the barriers and shows on the board', () => {
    const net = grid(8, 250);
    const w = createWorld(3, { vehicles: 200, peds: 0 }, {}, 1200);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(net, 250);
    w.window.set({
      poly: [600, 700, 1600, 700, 1600, 1300, 600, 1300],
      camX: 1100,
      camZ: 1000,
      camY: 300,
      draw: 900,
    });
    w.time = Date.UTC(2026, 11, 2, 9, 0);
    w.speed = 1;
    const flood = new FloodSystem();
    const { d, row } = floodFor(net);
    expect(row.length).toBeGreaterThan(3);
    flood.setData(w, d);
    const step = (dt: number) => {
      w.tick++;
      w.dt = dt;
      w.time += dt * 1000;
      traffic.tick(w, dt);
      flood.tick(w);
      w.agents.endTick(FLAG_SOURCE);
    };
    for (let k = 0; k < 100; k++) step(0.5);
    const floodClosures = () => w.closures.list.filter((c) => c.reason === REASON.flood);

    flood.onCommand(w, { t: 'flood', q: 2000 });
    step(0.5);
    expect(floodClosures().length).toBe(0);
    const ev = w.events.list().find((e) => e.kind === EVENT.flood);
    expect(ev?.items[0]).toBe(2000);

    flood.onCommand(w, { t: 'flood', q: 3500 });
    step(0.5);
    const cars = floodClosures().filter((c) => c.link >= 0);
    // both directions of every flooded edge (on valid links), and a transit band for the primary road
    expect(cars.length).toBeGreaterThanOrEqual(row.length);
    for (const c of cars) expect(row).toContain(c.link >> 1);
    expect(floodClosures().some((c) => c.modes & CLOSE_BUS)).toBe(true);
    expect(w.events.list().find((e) => e.kind === EVENT.flood)?.items[3]).toBe(row.length);
    // nobody is left driving on a flooded link after a few minutes
    for (let k = 0; k < 600; k++) step(0.5);
    const V = traffic.veh!;
    let onFlooded = 0;
    for (let i = 0; i < V.n; i++) if (V.alive[i] && row.includes(V.link[i]! >> 1) && V.v[i]! > 1) onFlooded++;
    expect(onFlooded).toBe(0);

    // the barriers go up over the deployment time and keep the water out once complete
    flood.onCommand(w, { t: 'flood', barriers: 'deploy', deployS: 60 });
    step(0.5);
    expect(floodClosures().length).toBeGreaterThan(0);
    for (let k = 0; k < 140; k++) step(0.5);
    expect(w.flood.barriers).toBe(true);
    step(0.5);
    expect(floodClosures().length).toBe(0);

    // the flood ends: the board row goes once the barriers are down too
    flood.onCommand(w, { t: 'flood', q: 0, barriers: 'remove', deployS: 10 });
    for (let k = 0; k < 40; k++) step(0.5);
    expect(w.events.list().find((e) => e.kind === EVENT.flood)).toBeUndefined();
  });
});

describe('metro stations in the flood', () => {
  it('reads the lines from the Czech name', () => {
    expect(metroLines('Metro Florenc (trasy B, C)')).toEqual(['B', 'C']);
    expect(metroLines('Metro Malostranská (trasa A)')).toEqual(['A']);
    expect(metroLines('Metro Nowhere')).toEqual([]);
  });

  it('closes the stations on the plan at the trigger and runs buses between them', () => {
    const w = createWorld(1, { vehicles: 0, peds: 0 }, {}, 100);
    w.flood.metro = [
      { id: 'a', x: 0, z: 0, name: 'Metro A1 (trasa B)', closes: true },
      { id: 'b', x: 900, z: 0, name: 'Metro A2 (trasa B)', closes: true },
      { id: 'c', x: 400, z: 0, name: 'Metro A3 (trasa B)', closes: true },
      { id: 'd', x: 0, z: 500, name: 'Metro Dry (trasa A)', closes: false },
    ];
    const m = new FloodMetro();
    w.dt = 0.1;
    w.flood.q = METRO_CLOSE_Q - 100;
    w.flood.rev++;
    m.tick(w, null);
    expect(m.closed).toEqual([]);
    w.flood.q = METRO_CLOSE_Q;
    w.flood.rev++;
    m.tick(w, null);
    expect(m.closed).toEqual([0, 1, 2]);
    // chained along the line: 2 pairs, a bus each way
    expect(w.closures.busAsks.length).toBe(4 * 4);
    expect(m.names(w)).toContain('Metro A3 (trasa B)');
  });
});
