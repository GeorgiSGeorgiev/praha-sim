// Units that go round what stands in their lane (M6b Part 4b, traffic/overtake.ts), and the sides of a
// burning building (traffic/sides.ts).
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { KIND, KIND_LOOK } from '../../../src/sim/kinds';
import { overlap } from '../../../src/sim/obb';
import { FLAG_SOURCE } from '../../../src/sim/protocol';
import { TrafficSystem } from '../../../src/sim/traffic';
import { buildLinks } from '../../../src/sim/traffic/links';
import { sideSites } from '../../../src/sim/traffic/sides';
import { createWorld } from '../../../src/sim/world';

/** A narrow two-way street (z = 750, x 750 → 1000) with a lorry held in the lane and a police car behind it. */
function setup() {
  const net = grid(8, 250);
  const w = createWorld(3, { vehicles: 100, peds: 0 }, {}, 600);
  const sys = new TrafficSystem();
  void sys.init(w, 0);
  sys.setNetwork(net, 100);
  w.window.set({
    poly: [700, 700, 1050, 700, 1050, 800, 700, 800],
    camX: 875,
    camZ: 750,
    camY: 200,
    draw: 400,
  });
  w.time = Date.UTC(2026, 11, 2, 2, 0);
  w.speed = 1;
  const step = () => {
    w.tick++;
    w.dt = 0.1;
    sys.tick(w, 0.1);
    w.agents.endTick(FLAG_SOURCE);
  };
  step();
  const L = sys.links!;
  const V = sys.veh!;
  for (let j = 0; j < V.n; j++) if (V.alive[j]) sys.remove(w, j, false);
  let l = -1;
  for (let k = 0; k < L.n; k++) {
    const a = L.from[k]!;
    const b = L.to[k]!;
    if (net.nodeX[a] === 750 && net.nodeZ[a] === 750 && net.nodeX[b] === 1000 && net.nodeZ[b] === 750) l = k;
  }
  const win = sys['window']!;
  const add = (kind: number, link: number, s: number, v: number) =>
    win.spawnAt(w, V, 0, kind, link, 0, s, v, 0);
  const lorry = add(KIND.truck, l, 100, 0);
  V.hold[lorry] = 100;
  const unit = add(KIND.police, l, 60, 5);
  V.blue[unit] = 1;
  V.keep[unit] = V.keep[lorry] = 1;
  return { w, sys, step, V, L, l, lorry, unit, add };
}

const body = (s: ReturnType<typeof setup>, i: number) => {
  const o = s.V.slot[i]! * 4;
  const k = KIND_LOOK[s.V.kind[i]!]!;
  const P = s.w.agents.pos;
  return [P[o]!, P[o + 2]!, P[o + 3]!, k.length / 2 - 0.1, k.width / 2 - 0.1] as const;
};

describe('a unit held behind a lorry on a narrow street', () => {
  it('goes round it on the empty oncoming lane, touching nothing, and back into its own', () => {
    const s = setup();
    let touched = false;
    let past = -1;
    for (let k = 0; k < 600 && past < 0; k++) {
      s.step();
      if (!s.V.alive[s.unit]) break;
      touched ||= overlap(...body(s, s.unit), ...body(s, s.lorry));
      if (s.V.s[s.unit]! - s.V.len[s.unit]! > 104 || s.V.link[s.unit] !== s.l) past = k;
    }
    expect(s.sys.stats().overtakesOncoming).toBeGreaterThan(0);
    expect(past).toBeGreaterThan(0);
    expect(touched).toBe(false);
    for (let k = 0; k < 60; k++) s.step();
    if (s.V.link[s.unit] === s.l) expect(s.V.over[s.unit]).toBe(0);
  });

  it('never takes the oncoming lane while a car is coming, and touches nothing', () => {
    const s = setup();
    // oncoming, held 60 m beyond the lorry: it could set off at any moment
    const o = s.add(KIND.car, s.l ^ 1, s.L.length[s.l]! - 150, 0);
    s.V.hold[o] = s.V.s[o]!;
    s.V.keep[o] = 1;
    // (it may still squeeze by between the two, both pulled over: the corridor)
    let touched = false;
    for (let k = 0; k < 200; k++) {
      s.step();
      if (!s.V.alive[s.unit] || !s.V.alive[o] || s.V.link[s.unit] !== s.l) break;
      touched ||= overlap(...body(s, s.unit), ...body(s, s.lorry));
      touched ||= overlap(...body(s, s.unit), ...body(s, o));
    }
    expect(s.sys.stats().overtakesOncoming).toBe(0);
    expect(touched).toBe(false);
  });
});

describe('the sides of a burning building', () => {
  const net = grid(4, 250);
  const L = buildLinks(net);
  /** The link of edge a → b on the street through (x, z). */
  const main = () => {
    for (let l = 0; l < L.n; l++) {
      const a = L.from[l]!;
      const b = L.to[l]!;
      if (net.nodeZ[a] === 250 && net.nodeZ[b] === 250 && net.nodeX[a] === 250 && net.nodeX[b] === 500)
        return { l, s: 20, x: 270, z: 250 };
    }
    throw new Error('no street');
  };

  it('a corner house has a second stand on the side street, one in mid-block none', () => {
    // 20 × 20 m, 10 m off both streets of the corner (250, 250)
    const corner = [260, 260, 280, 260, 280, 280, 260, 280];
    const sides = sideSites(net, L, corner, main());
    expect(sides.length).toBe(1);
    expect(sides[0]!.x).toBeCloseTo(250, -1);
    expect(Math.abs(sides[0]!.z - 270)).toBeLessThan(6);
    // the same outline the other way round
    const back = [260, 260, 260, 280, 280, 280, 280, 260];
    expect(sideSites(net, L, back, main()).length).toBe(1);
    const mid = [370, 260, 390, 260, 390, 280, 370, 280];
    expect(sideSites(net, L, mid, main())).toEqual([]);
  });
});
