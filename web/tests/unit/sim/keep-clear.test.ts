// Stop lines before tram tracks (M6b Part 2): a track crossing an approach just before its junction
// moves the stop line back before it, so a car waiting at red never stands on the track.
import { describe, expect, it } from 'vitest';
import { grid } from './grid';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { buildLinks } from '../../../src/sim/traffic/links';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { keepTracksClear, nearTrack, trackIndex } from '../../../src/sim/traffic/keep-clear';
import { Parking } from '../../../src/sim/traffic/parking';
import { createWorld } from '../../../src/sim/world';

function tracks(lines: [number, number, number, number][], y = NaN): TransitData {
  const sx: number[] = [];
  const sz: number[] = [];
  const start = [0];
  for (const [ax, az, bx, bz] of lines) {
    sx.push(ax, bx);
    sz.push(az, bz);
    start.push(sx.length);
  }
  const n = lines.length;
  return {
    shapeStart: Uint32Array.from(start),
    sx: Float32Array.from(sx),
    sz: Float32Array.from(sz),
    sy: new Float32Array(sx.length).fill(y),
    svf: new Uint8Array(sx.length),
    tripRoute: new Uint16Array(n),
    routeMode: Uint8Array.from([MODE.tram]),
    tripProfile: Uint32Array.from(lines.map((_, i) => i)),
    profPattern: Uint16Array.from(lines.map((_, i) => i)),
    patShape: Uint16Array.from(lines.map((_, i) => i)),
  } as unknown as TransitData;
}

describe('stop lines before tram tracks', () => {
  const net = grid(4, 250);
  const L = buildLinks(net);
  // the approach from the west into the signalled centre (500, 500): along +x on row 2
  const into = (fx: number): number => {
    for (let l = 0; l < L.n; l++)
      if (
        L.valid[l] &&
        net.nodeX[L.to[l]!] === 500 &&
        net.nodeZ[L.to[l]!] === 500 &&
        net.nodeX[L.from[l]!] === fx
      )
        return l;
    return -1;
  };
  it('moves back before a track crossing just before the junction', () => {
    const J = new Junctions(net, L);
    const l = into(250);
    const before = J.stopBack[l]!;
    // a north–south track 8 m before the node
    expect(keepTracksClear(net, L, J, tracks([[492, 300, 492, 700]]))).toBeGreaterThan(0);
    expect(J.stopBack[l]!).toBeGreaterThan(8 + 1.5);
    expect(J.stopBack[l]!).toBeLessThan(8 + 3);
    expect(J.stopBack[l]!).toBeGreaterThan(before);
  });
  it('ignores a track along the lane, one far back, and one on a deck', () => {
    const J = new Junctions(net, L);
    const l = into(250);
    const before = J.stopBack[l]!;
    keepTracksClear(
      net,
      L,
      J,
      tracks([
        [300, 498, 499, 498], // along the approach
        [440, 300, 440, 700], // 60 m back: beyond the approach looked at
      ]),
    );
    expect(J.stopBack[l]!).toBe(before);
    keepTracksClear(net, L, J, tracks([[492, 300, 492, 700]], 12));
    expect(J.stopBack[l]!).toBe(before);
  });

  it('takes kerb spaces on a tram track out of use', () => {
    const w = createWorld(1, { vehicles: 50, peds: 0 }, {}, 400);
    const P = new Parking(net, L, 500, null);
    // a track along every street of row 1 (a residential street) at each kerb's parking line
    const lines: [number, number, number, number][] = [];
    for (const dz of [-1, 1])
      lines.push([0, 250 + dz * (1.6 + 1.6 + 1.1), 1000, 250 + dz * (1.6 + 1.6 + 1.1)]);
    const d = tracks(lines);
    const g = trackIndex(d);
    const off = P.avoidTracks(w, (x, z, r) => nearTrack(d, g, x, z, r));
    expect(off).toBeGreaterThan(0);
    // none on the other streets
    const P2 = new Parking(net, L, 500, null);
    const far = tracks([[0, 900, 1000, 900]]);
    const g2 = trackIndex(far);
    const before = P2.spaces;
    const off2 = P2.avoidTracks(w, (x, z, r) => nearTrack(far, g2, x, z, r));
    expect(off2).toBeLessThan(off);
    expect(before).toBe(P2.spaces);
  });
});
