// A turn begins later, or swings out, where a house stands at the corner (traffic/house-turns.ts; user 2026-12-28).
import { describe, expect, it } from 'vitest';
import { CORNER_UNIT_M, type NetworkData } from '../../../src/sim/data/network';
import { cornersOf, turnsPastHouses } from '../../../src/sim/traffic/house-turns';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks } from '../../../src/sim/traffic/links';
import { TurnPath } from '../../../src/sim/traffic/path';

/** Two yard ways that meet at a right angle at (0, 0), and a house whose corner is `gap` m from both lines. */
function bend(gap: number): NetworkData {
  const wall: number[][] = [];
  for (let d = 0; d < 10; d += 0.6) wall.push([-gap - d, gap], [-gap, gap + d]);
  const u8 = (i: number): Uint8Array => Uint8Array.from(wall, (p) => 128 + Math.round(p[i]! / CORNER_UNIT_M));
  return {
    nodeX: Float32Array.of(-50, 0, 0),
    nodeZ: Float32Array.of(0, 0, 50),
    nodeFlags: new Uint8Array(3),
    nodeId: Uint32Array.of(1, 2, 3),
    edgeFrom: Uint32Array.of(0, 1),
    edgeTo: Uint32Array.of(1, 2),
    edgeId: Uint32Array.of(0, 1),
    edgeCls: Uint8Array.of(9, 9),
    lanesFwd: Uint8Array.of(1, 1),
    lanesBwd: Uint8Array.of(1, 1),
    speed: Float32Array.of(5, 5),
    edgeFlags: new Uint8Array(2),
    length: Float32Array.of(50, 50),
    vertStart: Uint32Array.of(0, 2, 4),
    vx: Float32Array.of(-50, 0, 0, 0),
    vz: Float32Array.of(0, 0, 0, 50),
    vy: new Float32Array(4).fill(NaN),
    vflags: new Uint8Array(4),
    corners: { node: Uint32Array.of(1), start: Uint32Array.of(0, wall.length), dx: u8(0), dz: u8(1) },
  };
}

describe('a turn past a corner house', () => {
  it('cuts into it at first, and then passes it both ways', () => {
    const net = bend(2.8);
    const L = buildLinks(net);
    const T = new TurnPath(net, L, new Junctions(net, L));
    const r = T.turnIn(0);
    const [before, after] = turnsPastHouses(L, T, cornersOf(net));
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(0);
    expect(T.turnIn(0)).toBeLessThanOrEqual(r);
  });

  it('a corner far enough away changes nothing', () => {
    const net = bend(6);
    const L = buildLinks(net);
    const T = new TurnPath(net, L, new Junctions(net, L));
    const r = [T.turnIn(0), T.turnOut(2), T.room.size];
    expect(turnsPastHouses(L, T, cornersOf(net))).toEqual([0, 0]);
    expect([T.turnIn(0), T.turnOut(2), T.room.size]).toEqual(r);
  });
});
