// Lanes lie over where houses stand close (user 2026-12-28: "cars can go through building corners";
// traffic/house-room.ts). The whole city is driven in walls-pilot.test.ts.
import { describe, expect, it } from 'vitest';
import { HOUSE_FREE, type NetworkData } from '../../../src/sim/data/network';
import { roomBetweenHouses } from '../../../src/sim/traffic/house-room';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks } from '../../../src/sim/traffic/links';
import { TurnPath } from '../../../src/sim/traffic/path';

const LEN = 60;
const ROWS = LEN / 3 + 1;

/** A straight two-way yard way along +x with the free room `right` and `left` (cm) from 27 to 33 m, else open. */
function lane(right: number, left: number): NetworkData {
  const side = (v: number): Int16Array =>
    Int16Array.from({ length: ROWS }, (_, k) => (k >= 9 && k <= 11 ? v : HOUSE_FREE));
  return {
    nodeX: Float32Array.of(0, LEN),
    nodeZ: Float32Array.of(0, 0),
    nodeFlags: new Uint8Array(2),
    nodeId: Uint32Array.of(1, 2),
    edgeFrom: Uint32Array.of(0),
    edgeTo: Uint32Array.of(1),
    edgeId: Uint32Array.of(0),
    edgeCls: Uint8Array.of(9),
    lanesFwd: Uint8Array.of(1),
    lanesBwd: Uint8Array.of(1),
    speed: Float32Array.of(8),
    edgeFlags: Uint8Array.of(0),
    length: Float32Array.of(LEN),
    vertStart: Uint32Array.of(0, 2),
    vx: Float32Array.of(0, LEN),
    vz: Float32Array.of(0, 0),
    vy: Float32Array.of(NaN, NaN),
    vflags: new Uint8Array(2),
    houses: { edge: Uint32Array.of(0), start: Uint32Array.of(0, ROWS), right: side(right), left: side(left) },
  };
}
function laid(net: NetworkData): { T: TurnPath; links: number } {
  const L = buildLinks(net);
  const T = new TurnPath(net, L, new Junctions(net, L));
  return { T, links: roomBetweenHouses(net, L, T) };
}

describe('lanes between houses', () => {
  it('a corner on one side moves only the lane that passes it, and eases in and out', () => {
    const { T, links } = laid(lane(150, HOUSE_FREE));
    expect(links).toBe(1);
    // (scene z points south: right of travel along +x; half a car and a hand's breadth to the wall)
    expect(T.laneLat(0, 0, 30)).toBeCloseTo(1.5 - 1.15, 2);
    expect(T.laneLat(0, 0, 0)).toBeCloseTo(1.6, 2);
    expect(T.laneLat(1, 0, 30)).toBeCloseTo(1.6, 2);
    for (let s = 1; s <= LEN; s++)
      expect(Math.abs(T.laneLat(0, 0, s) - T.laneLat(0, 0, s - 1))).toBeLessThan(0.17);
  });

  it('against the line, right and left change over', () => {
    const { T } = laid(lane(150, HOUSE_FREE));
    const { T: other } = laid(lane(HOUSE_FREE, 150));
    expect(other.laneLat(1, 0, 30)).toBeCloseTo(T.laneLat(0, 0, 30), 2);
    expect(other.laneLat(0, 0, 30)).toBeCloseTo(1.6, 2);
  });

  it('in a passage narrower than two cars both drive in its middle', () => {
    const { T } = laid(lane(100, 100));
    expect(T.laneLat(0, 0, 30)).toBeCloseTo(0, 2);
    expect(T.laneLat(1, 0, 30)).toBeCloseTo(0, 2);
  });

  it('where the line itself runs a little inside a house the lane leads round it', () => {
    const { T } = laid(lane(-50, HOUSE_FREE));
    expect(T.laneLat(0, 0, 30)).toBeCloseTo(-0.5 - 1.15, 2);
  });
});
