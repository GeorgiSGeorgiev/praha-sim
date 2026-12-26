// Lights that direct (user 2026-12-22): left-arrow stages, right arrows, and pedestrian greens that
// never meet the green of the road they cross.
import { describe, expect, it } from 'vitest';
import { WALK } from '../../../src/sim/data/peds';
import { CrossingSignals } from '../../../src/sim/peds/crossing-signals';
import { Junctions, TURN_LEFT } from '../../../src/sim/traffic/junctions';
import { buildLinks } from '../../../src/sim/traffic/links';
import { ARROW_L, ARROW_R, ARROW_S, Movements } from '../../../src/sim/traffic/movements';
import { AMBER, GREEN, RED, SignalStages } from '../../../src/sim/traffic/signal-stages';
import { Signals } from '../../../src/sim/traffic/signals';
import { grid } from './grid';

describe('signal stages', () => {
  it('take turns with amber and all red between them, and stay green over two stages in a row', () => {
    const st = new SignalStages(1);
    st.lay(0, [10, 12, 14], 2);
    expect(st.cycle[0]).toBe(51);
    const at = (mask: number, t: number): number => st.state(0, mask, t);
    expect([at(1, 0), at(1, 9.9), at(1, 10), at(1, 12.9), at(1, 13), at(1, 50)]).toEqual([
      GREEN,
      GREEN,
      AMBER,
      AMBER,
      RED,
      RED,
    ]);
    for (let t = 0; t < 51; t += 0.5)
      expect([1, 2, 4].filter((m) => at(m, t) !== RED).length).toBeLessThanOrEqual(1);
    for (let t = 0; t < 27; t += 0.5) expect(at(0b011, t)).toBe(GREEN);
    expect(at(0b101, 50)).toBe(GREEN); // over the end of the cycle
    expect(st.left(0, 0b011, 5)).toBe(22);
    expect(st.left(0, 0b001, 5)).toBe(5);
    expect(st.left(0, 0b111, 5)).toBe(Infinity);
    expect(st.left(0, 0b010, 5)).toBe(0);
  });

  /** The links into the middle of the town by the way they go (0 east, 1 south, 2 west, 3 north). */
  function arms(net: ReturnType<typeof grid>, L: ReturnType<typeof buildLinks>): number[] {
    const out: number[] = [];
    for (let k = L.inStart[12]!; k < L.inStart[13]!; k++) {
      const l = L.inList[k]!;
      const dx = net.nodeX[12]! - net.nodeX[L.from[l]!]!;
      const dz = net.nodeZ[12]! - net.nodeZ[L.from[l]!]!;
      out[dx > 1 ? 0 : dz > 1 ? 1 : dx < -1 ? 2 : 3] = l;
    }
    return out;
  }

  it('let one direction go first and then the opposite one where cars turn left from a shared lane', () => {
    const net = grid(4, 250);
    const L = buildLinks(net);
    const sig = new Signals(net, L);
    const a = arms(net, L);
    const seen = new Set<number>();
    for (let t = 0; t < 200; t += 0.5) {
      const go = [0, 1, 2, 3].filter((k) => sig.state(a[k]!, t, 1) === GREEN);
      expect(go.length).toBeLessThanOrEqual(1);
      go.forEach((k) => seen.add(k));
    }
    expect(seen.size).toBe(4);
  });

  it('let opposite directions go together, then both turn left, where they have lanes for it', () => {
    const { net, L, sig } = laneNet();
    const [e, , w] = arms(net, L) as [number, number, number];
    const [LEFT, STRAIGHT] = [TURN_LEFT, 0];
    const n = { straight: 0, left: 0 };
    for (let t = 0; t < 200; t += 0.5) {
      const go = (l: number, turn: number): boolean => sig.state(l, t, turn) === GREEN;
      expect(go(e, STRAIGHT) && go(w, LEFT)).toBe(false);
      expect(go(w, STRAIGHT) && go(e, LEFT)).toBe(false);
      if (go(e, STRAIGHT) && go(w, STRAIGHT)) n.straight++;
      if (go(e, LEFT) && go(w, LEFT)) n.left++;
    }
    expect(n.straight).toBeGreaterThan(20);
    expect(n.left).toBeGreaterThan(20);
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
      expect(sig.state(l, sig.t, 0)).toBe(RED); // (those turning over it give way)
    }
    expect(green).toBeGreaterThan(20);
  });
});
