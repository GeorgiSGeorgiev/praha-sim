// The squares of the city put together (sim/region): all of them are the files of the whole area, and a street keeps
// its number however much is added.
import { describe, expect, it } from 'vitest';
import { decodeMacro } from '../../../src/sim/data/macro';
import { decodeNetwork, NODE_BOUNDARY } from '../../../src/sim/data/network';
import { decodePeds } from '../../../src/sim/data/peds';
import { zebraLines } from '../../../src/sim/peds/zebra-lines';
import { regionOf } from '../../../src/sim/region/order';
import { decodeSquare, squareCorner } from '../../../src/sim/region/squares';
import type { SolidsFile } from '../../../src/sim/peds/solids';
import { hasPilot, pilotBytes, pilotIndex } from '../pilot';

const whole = (k: string): ArrayBuffer =>
  pilotBytes((pilotIndex().globals as unknown as Record<string, string>)[k]!);
const squares = () => {
  const s = pilotIndex().squares!;
  return Object.keys(s.bytes).map((q) => decodeSquare(pilotBytes(s.path.replace('{q}', q))));
};
const text = (b: ArrayBuffer): unknown => JSON.parse(new TextDecoder().decode(b));
const byRow = (rows: number[][]): string[] => rows.map((r) => r.join()).sort();

describe.skipIf(!hasPilot)('a region of the city', () => {
  it('all squares in one batch are the files of the whole area', () => {
    const r = regionOf([squares()]);
    const net = decodeNetwork(whole('network'));
    const { walls: a, ...streets } = r.net;
    const { walls: b, ...all } = net;
    expect(streets).toEqual(all);
    expect([a!.x.length, a!.start.length]).toEqual([b!.x.length, b!.start.length]);
    expect(r.macro).toEqual(decodeMacro(whole('macro'), 2 * net.edgeFrom.length));
    const p = decodePeds(whole('peds'));
    expect(r.peds.net).toEqual(p.net);
    for (const k of ['side', 'width', 'walkFlags', 'density', 'tourist'] as const)
      expect(r.peds[k], k).toEqual(p[k]);
    const spots = (d: typeof p): string[] =>
      byRow(Array.from(d.spotX, (x, i) => [x, d.spotZ[i]!, d.spotKind[i]!, d.spotEdge[i]!, d.spotS[i]!]));
    expect(spots(r.peds)).toEqual(spots(p));
    expect(byRow(r.solids.lines)).toEqual(byRow((text(whole('solids')) as SolidsFile).lines));
  });

  it('a second batch leaves the numbers of the first as they were', () => {
    const all = squares();
    const near = all.filter((s) => {
      const [x, z] = squareCorner(s.no);
      return Math.hypot(x + 500, z + 500) < 1500;
    });
    const rest = all.filter((s) => !near.includes(s));
    const [a, b] = [regionOf([near]), regionOf([near, rest])];
    expect(a.net.edgeFrom.length).toBeLessThan(b.net.edgeFrom.length / 2);
    for (const k of ['nodeX', 'edgeFrom', 'edgeTo', 'edgeId', 'length', 'vx', 'vy', 'turns'] as const)
      expect(b.net[k]!.slice(0, a.net[k]!.length), k).toEqual(a.net[k]);
    for (const k of ['spotX', 'spotEdge', 'side'] as const)
      expect(b.peds[k].slice(0, a.peds[k].length), k).toEqual(a.peds[k]);
    // cars come and go where the region ends, and no more once the streets go on
    const ends = (f: Uint8Array, n: number): number => f.slice(0, n).filter((v) => v & NODE_BOUNDARY).length;
    const n = a.net.nodeFlags.length;
    expect(ends(a.net.nodeFlags, n)).toBeGreaterThan(ends(b.net.nodeFlags, n) + 50);
  });

  it('the file of the crossings alone paints the same zebras', () => {
    const [few, all] = [decodePeds(whole('crossings')), decodePeds(whole('peds'))];
    const paint = (d: typeof all): unknown[] =>
      zebraLines(d.net).map((z) => [z.pieces, z.length, d.width[z.edges[0]!], d.walkFlags[z.edges[0]!]]);
    expect(paint(few)).toEqual(paint(all));
    expect(few.net.edgeFrom.length).toBeLessThan(all.net.edgeFrom.length / 4);
  });
});
