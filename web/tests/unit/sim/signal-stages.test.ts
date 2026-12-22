// Lights that direct (user 2026-12-22): left-arrow stages, right arrows, and pedestrian greens that
// never meet the green of the road they cross.
import { describe, expect, it } from 'vitest';
import { WALK } from '../../../src/sim/data/peds';
import { CrossingSignals } from '../../../src/sim/peds/crossing-signals';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks } from '../../../src/sim/traffic/links';
import { ARROW_L, ARROW_R, ARROW_S, Movements } from '../../../src/sim/traffic/movements';
import { AMBER, GREEN, LEFT0, RED, RIGHT0, SignalStages } from '../../../src/sim/traffic/signal-stages';
import { Signals } from '../../../src/sim/traffic/signals';
import { grid } from './grid';

describe('signal stages', () => {
  it('never show two crossing greens, and give each its turn', () => {
    const st = new SignalStages(1, Uint8Array.of(2));
    st.lay(0, 0b01);
    const seen = new Set<number>();
    for (let t = 0; t < st.cycle[0]!; t += 0.5) {
      const go = (c: number): boolean => st.state(0, c, t) !== RED;
      // the two axes and the left arrow exclude each other
      expect([go(0), go(1), go(LEFT0)].filter(Boolean).length).toBeLessThanOrEqual(1);
      // the other axis's right arrow goes with that left stage, never with the main stage it crosses
      if (st.state(0, RIGHT0 + 1, t) === GREEN) expect(st.state(0, 0, t)).toBe(RED);
      for (const c of [0, 1, LEFT0, RIGHT0 + 1]) if (st.state(0, c, t) === GREEN) seen.add(c);
    }
    expect(seen).toEqual(new Set([0, 1, LEFT0, RIGHT0 + 1]));
    expect(st.state(0, LEFT0 + 1, 10)).toBe(RED); // no such stage
    expect(AMBER).not.toBe(GREEN);
  });

  function laneNet() {
    // the primary road's approaches to the centre: three lanes, left / straight / right
    const net = grid(4, 250);
    net.lanesFwd = net.lanesFwd.map((n, e) => (net.edgeCls[e] === 3 ? 3 : n));
    net.lanesBwd = net.lanesBwd.map((n, e) => (net.edgeCls[e] === 3 ? 3 : n));
    net.turns = new Uint16Array(2 * net.edgeFrom.length);
    const mask = ARROW_L | (ARROW_S << 3) | (ARROW_R << 6);
    for (let e = 0; e < net.edgeFrom.length; e++)
      if (net.edgeCls[e] === 3) net.turns[2 * e] = net.turns[2 * e + 1] = mask;
    const L = buildLinks(net);
    const J = new Junctions(net, L);
    const M = new Movements(net, L, J);
    return { net, L, J, M, sig: new Signals(net, L, J, M) };
  }

  it('give an approach with a left lane its arrow, and lanes keep to their arrows', () => {
    const { net, L, M, sig } = laneNet();
    const centre = 12;
    let arrows = 0;
    for (let k = L.inStart[centre]!; k < L.inStart[centre + 1]!; k++) {
      const l = L.inList[k]!;
      if (net.edgeCls[l >> 1] !== 3) continue;
      expect(sig.own[l]! & ARROW_L).toBe(ARROW_L);
      expect(M.allows(l, 0, ARROW_L)).toBe(true);
      expect(M.allows(l, 0, ARROW_S)).toBe(false);
      expect(M.laneFor(l, 0, ARROW_R, 0)).toBe(2);
      arrows++;
    }
    expect(arrows).toBe(2);
  });

  it('people walk only while the road under the crossing stands', () => {
    const { net, L, sig } = laneNet();
    const cx = net.nodeX[12]!;
    const cz = net.nodeZ[12]!;
    // a slanted crossing over the primary road (east-west) 12 m from the centre
    const walk = {
      ...net,
      edgeFrom: Uint32Array.of(0),
      edgeTo: Uint32Array.of(1),
      nodeX: Float32Array.of(cx + 8, cx + 18),
      nodeZ: Float32Array.of(cz - 12, cz + 12),
      edgeCls: Uint8Array.of(WALK.crossing),
      length: Float32Array.of(26),
      vertStart: Uint32Array.of(0, 2),
      vx: Float32Array.of(cx + 8, cx + 18),
      vz: Float32Array.of(cz - 12, cz + 12),
    };
    const X = new CrossingSignals(walk, sig);
    expect(X.ctrl[0]).toBeGreaterThanOrEqual(0);
    let l = -1;
    for (let k = L.inStart[12]!; k < L.inStart[13]!; k++)
      if (net.edgeCls[L.inList[k]! >> 1] === 3) l = L.inList[k]!;
    let green = 0;
    for (sig.t = 0; sig.t < 200; sig.t += 0.5) {
      if (!X.walk(0)) continue;
      green++;
      for (const turn of [0, 1, 2]) expect(sig.state(L, l, sig.t, turn)).toBe(RED);
    }
    expect(green).toBeGreaterThan(20);
  });
});
