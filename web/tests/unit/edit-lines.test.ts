import { describe, expect, it } from 'vitest';
import { LINE_KIND, QMARGIN, QSCALE, type TileLines } from '../../src/data/tile';
import { applyTileLines, clipPolyline, lineTiles, sanitizeLines } from '../../src/edits/lines';
import { editNetwork, edgeRemoved, nearestEdge } from '../../src/sim/data/edit-network';
import { EDGE_NARROW, type NetworkData } from '../../src/sim/data/network';
import { buildLinks } from '../../src/sim/traffic/links';

const q = (m: number) => Math.round((m + QMARGIN) * QSCALE);

/** Tile (0, 0) lines: each [kind, cls, [x, z, ...]] in tile metres. */
function tileLines(lines: [number, number, number[]][]): TileLines {
  const xz: number[] = [];
  for (const [, , p] of lines) for (const v of p) xz.push(q(v));
  return {
    count: lines.length,
    kind: Uint8Array.from(lines, (l) => l[0]),
    cls: Uint8Array.from(lines, (l) => l[1]),
    flags: new Uint8Array(lines.length),
    width: Uint8Array.from(lines, () => 28),
    vertCount: Uint16Array.from(lines, (l) => l[2].length / 2),
    xz: Uint16Array.from(xz),
    heights: new Uint16Array(0),
  };
}

const metres = (L: TileLines) => Array.from(L.xz, (v) => v / QSCALE - QMARGIN);

/** A straight network: nodes at x = 0, 100, 200 (z = 0), edges 0–1 and 1–2. */
function line3(): NetworkData {
  return {
    nodeX: Float32Array.from([0, 100, 200]),
    nodeZ: new Float32Array(3),
    nodeFlags: new Uint8Array(3),
    nodeId: Uint32Array.from([1, 2, 3]),
    edgeFrom: Uint32Array.from([0, 1]),
    edgeTo: Uint32Array.from([1, 2]),
    edgeId: Uint32Array.from([10, 11]),
    edgeCls: Uint8Array.from([7, 7]),
    lanesFwd: Uint8Array.from([1, 1]),
    lanesBwd: Uint8Array.from([1, 1]),
    speed: Float32Array.from([8, 8]),
    edgeFlags: new Uint8Array(2),
    length: Float32Array.from([100, 100]),
    vertStart: Uint32Array.from([0, 2, 4]),
    vx: Float32Array.from([0, 100, 100, 200]),
    vz: new Float32Array(4),
    vy: Float32Array.from([NaN, NaN, NaN, NaN]),
    vflags: new Uint8Array(4),
  };
}

describe('road and rail edits', () => {
  it('a drawn line is clipped to each tile it crosses', () => {
    const runs = clipPolyline([-100, 500, 1200], [500, 500, 500], 0, 0, 1000, 1000);
    expect(runs).toHaveLength(1);
    expect(runs[0]![0]).toEqual([0, 500, 1000]);
    const L = tileLines([]);
    expect(
      applyTileLines(L, 0, 0, [{ op: 'add', kind: 'tram', cls: 1, w: 2.6, pts: [-100, 500, 1200, 500] }]),
    ).toBe(1);
    expect(L.count).toBe(1);
    expect(L.kind[0]).toBe(LINE_KIND.rail);
    expect(L.cls[0]).toBe(2); // tram
    expect(metres(L)).toEqual([0, 500, 1000, 500]);
    expect(
      lineTiles({ op: 'add', kind: 'road', cls: 7, w: 7, pts: [900, 500, 1100, 500] }, 1000),
    ).toHaveLength(2);
  });

  it('a moved vertex moves in every line that has it', () => {
    const L = tileLines([
      [LINE_KIND.road, 7, [0, 0, 100, 0]],
      [LINE_KIND.road, 7, [100, 0, 100, 100]],
    ]);
    applyTileLines(L, 0, 0, [{ op: 'move', x: 100, z: 0, nx: 110, nz: 5 }]);
    expect(metres(L)).toEqual([0, 0, 110, 5, 110, 5, 100, 100]);
  });

  it('a cut removes the road between its junctions only', () => {
    // a T: the main road 0–100–200 and a side road at x = 100
    const L = tileLines([
      [LINE_KIND.road, 7, [0, 0, 50, 0, 100, 0, 150, 0, 200, 0]],
      [LINE_KIND.road, 7, [100, 0, 100, 100]],
    ]);
    applyTileLines(L, 0, 0, [{ op: 'cut', x: 160, z: 1 }]);
    expect(L.count).toBe(2);
    expect(metres(L).slice(0, 6)).toEqual([0, 0, 50, 0, 100, 0]); // the west half stays
    // along a network polyline, only the road kind is cut
    const M = tileLines([
      [LINE_KIND.road, 7, [0, 0, 100, 0]],
      [LINE_KIND.rail, 2, [0, 0.5, 100, 0.5]],
    ]);
    applyTileLines(M, 0, 0, [{ op: 'cut', x: 50, z: 0, pts: [0, 0, 100, 0], on: 'rail' }]);
    expect(Array.from(M.kind)).toEqual([LINE_KIND.road]);
  });

  it('only well-formed line edits load', () => {
    const ok = sanitizeLines([
      { op: 'move', x: 0, z: 0, nx: 1, nz: 1 },
      { op: 'add', kind: 'road', cls: 7, w: 7, pts: [0, 0] },
      { op: 'add', kind: 'boat', cls: 7, w: 7, pts: [0, 0, 1, 1] },
      { op: 'cut', x: 1, z: NaN },
      { op: 'cut', x: 1, z: 2 },
    ]);
    expect(ok.map((e) => e.op)).toEqual(['move', 'cut']);
  });

  it('a drawn road joins the car network, splitting the road under its end', () => {
    const net = editNetwork(line3(), [{ op: 'add', kind: 'road', cls: 7, w: 7, pts: [50, 2, 50, 100] }]);
    expect(net.edgeFrom.length).toBe(4); // edge 0 split + the new road
    expect(net.nodeX.length).toBe(5);
    expect(net.edgeTo[0]).toBe(3); // edge 0 now ends at the split node (index kept)
    expect(net.nodeX[3]).toBeCloseTo(50);
    expect(net.edgeFrom[3]).toBe(3);
    expect(net.length[3]).toBeCloseTo(100);
    expect(Array.from(net.origin!)).toEqual([0, 1, 0, -1]); // the split piece keeps edge 0's flows
    const L = buildLinks(net);
    expect(L.valid[6]).toBe(1);
    expect(L.valid[7]).toBe(1);
  });

  it('a narrow street (no kerb parking) stays open to cars, with and without edits', () => {
    // EDGE_NARROW was the editor's "closed" bit too: every narrow street lost its links (2026-12-16)
    const base = line3();
    base.edgeFlags[1] = EDGE_NARROW;
    for (const net of [base, editNetwork(base, [{ op: 'move', x: 100, z: 0, nx: 100, nz: 5 }])]) {
      expect(edgeRemoved(net, 1)).toBe(false);
      const L = buildLinks(net);
      expect(L.valid[2]).toBe(1);
      expect(L.valid[3]).toBe(1);
      expect(net.edgeFlags[1]! & EDGE_NARROW).toBe(EDGE_NARROW);
    }
  });

  it('a cut closes the edge for cars, and a move bends it', () => {
    const net = editNetwork(line3(), [
      { op: 'cut', x: 150, z: 1 },
      { op: 'move', x: 100, z: 0, nx: 100, nz: 30 },
    ]);
    expect(edgeRemoved(net, 1)).toBe(true);
    expect(edgeRemoved(net, 0)).toBe(false);
    const L = buildLinks(net);
    expect(L.valid[2]).toBe(0);
    expect(L.valid[3]).toBe(0);
    expect(net.nodeZ[1]).toBe(30);
    expect(net.length[0]).toBeCloseTo(Math.hypot(100, 30));
    expect(nearestEdge(net, 150, 0, 5)).toBeNull(); // the closed edge is not picked
    // footpaths are drawn but not driven
    expect(
      editNetwork(line3(), [{ op: 'add', kind: 'road', cls: 11, w: 2, pts: [0, 50, 100, 50] }]).edgeFrom
        .length,
    ).toBe(2);
  });
});
