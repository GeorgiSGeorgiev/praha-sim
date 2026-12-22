// The mobile flood barriers bar the streets they cross (traffic/gates.ts), and walkways the water cuts off
// from the rest are shut with the flooded ones (peds/closed.ts).
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { NEVER_Q, type FloodData } from '../../../src/sim/data/flood';
import { pedsFromNetwork } from '../../../src/sim/data/peds';
import { CLOSE_PED, REASON } from '../../../src/sim/closures';
import { FloodSystem } from '../../../src/sim/events/flood';
import { PedSystem } from '../../../src/sim/peds';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { findGates } from '../../../src/sim/traffic/gates';
import { createWorld } from '../../../src/sim/world';

/** A barrier along x = 870 across the street z = 1000 (and no other). */
function data(edges: number): FloodData {
  const never = () => new Uint16Array(edges).fill(NEVER_Q);
  return {
    q: Uint16Array.from([1500, 3000]),
    chainX: Float32Array.from([0, 2000]),
    chainZ: Float32Array.from([1000, 1000]),
    wse: Float32Array.from([190, 193, 189, 192]),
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
    roadQ: never(),
    roadQBar: never(),
    walkQ: never(),
    walkQBar: never(),
    barStart: Uint32Array.from([0, 2]),
    barX: Float32Array.from([870, 870]),
    barZ: Float32Array.from([950, 1050]),
    barTop: Float32Array.from([192]),
    barMobile: Uint8Array.from([1]),
  };
}

describe('flood barriers across a street', () => {
  it('close it while they stand', () => {
    const net = grid(8, 250);
    const w = createWorld(3, { vehicles: 100, peds: 0 }, {}, 1200);
    const traffic = new TrafficSystem();
    void traffic.init(w, 0);
    traffic.setNetwork(net, 250);
    w.time = Date.UTC(2026, 11, 2, 9, 0);
    w.speed = 1;
    const flood = new FloodSystem();
    flood.setData(w, data(net.edgeFrom.length));
    const step = () => {
      w.tick++;
      w.dt = 0.5;
      w.time += 500;
      flood.tick(w);
      traffic.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    };
    step();
    const shut = () => w.closures.list.filter((c) => c.reason === REASON.flood);
    expect(shut().length).toBe(0);
    flood.onCommand(w, { t: 'flood', barriers: 'up' });
    step();
    const links = shut().filter((c) => c.link >= 0);
    expect(links.length).toBe(2);
    expect(links[0]!.link >> 1).toBe(links[1]!.link >> 1);
    // 120 m along the edge from x = 750, seen from each end
    expect(links.map((c) => Math.round((c.s0 + c.s1) / 2)).sort((a, b) => a - b)).toEqual([120, 130]);
    expect(shut().some((c) => c.modes & CLOSE_PED)).toBe(true);
    flood.onCommand(w, { t: 'flood', barriers: 'remove', deployS: 4 });
    for (let k = 0; k < 20; k++) step();
    expect(shut().length).toBe(0);
  });

  it('leave a bridge over them open', () => {
    const net = grid(8, 250);
    net.vy.fill(200);
    const w = createWorld(3, { vehicles: 0, peds: 0 }, {}, 1200);
    new FloodSystem().setData(w, data(net.edgeFrom.length));
    expect(findGates(net, w.flood.panels!).length).toBe(0);
    net.vy.fill(191);
    expect(findGates(net, w.flood.panels!).length).toBe(1);
  });
});

describe('walkways the water cuts off', () => {
  it('are shut with those under water, and the rest stays open', () => {
    const net = grid(4, 100);
    const w = createWorld(5, { vehicles: 0, peds: 100 }, {}, 1000);
    const sys = new PedSystem();
    void sys.init(w, 2);
    sys.setData(pedsFromNetwork(net), 100);
    w.time = Date.UTC(2026, 6, 2, 11, 0);
    w.speed = 1;
    const d = data(net.edgeFrom.length);
    // everything into the two nodes (100, 100) and (200, 100) floods; the walkway between them does not
    let dry = -1;
    for (let e = 0; e < net.edgeFrom.length; e++) {
      const at = [net.edgeFrom[e]!, net.edgeTo[e]!].map(
        (n) => net.nodeZ[n] === 100 && (net.nodeX[n] === 100 || net.nodeX[n] === 200),
      );
      if (at[0] && at[1]) dry = e;
      else if (at[0] || at[1]) d.walkQ[e] = d.walkQBar[e] = 1000;
    }
    const flood = new FloodSystem();
    flood.setData(w, d);
    const step = () => {
      w.tick++;
      w.dt = 0.5;
      sys.tick(w, 0.5);
      w.agents.endTick(FLAG_SOURCE);
    };
    step();
    expect(sys.shut(dry)).toBe(false);
    flood.onCommand(w, { t: 'flood', q: 2000 });
    step();
    expect(sys.shut(dry)).toBe(true);
    let shut = 0;
    for (let e = 0; e < net.edgeFrom.length; e++) if (sys.shut(e)) shut++;
    expect(shut).toBe(7);
  });
});
