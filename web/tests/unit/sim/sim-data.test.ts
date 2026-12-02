import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  decodeNetwork,
  EDGE_BRIDGE,
  EDGE_TUNNEL,
  NODE_BOUNDARY,
  NODE_SIGNAL,
} from '../../../src/sim/data/network';
import { decodeTransit } from '../../../src/sim/data/transit';
import { buildLinks } from '../../../src/sim/traffic/links';

// Synthetic network.bin / transit.bin written by the pipeline's real encoders
// (pipeline/tests/fixtures/make_sim_fixture.py); sim_fixture.json holds every decoded array.
const dir = new URL('../../../../pipeline/tests/fixtures/', import.meta.url);
type Arr = { dtype: string; values: number[] };
const expected = JSON.parse(readFileSync(fileURLToPath(new URL('sim_fixture.json', dir)), 'utf8')) as Record<
  'network' | 'transit',
  { kind: number; sections: Record<string, Arr[]> }
>;

function load(name: string): ArrayBuffer {
  const b = gunzipSync(readFileSync(fileURLToPath(new URL(name, dir))));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

const vals = (f: 'network' | 'transit', sec: number, i: number) =>
  expected[f].sections[String(sec)]![i]!.values;
const close = (a: ArrayLike<number>, b: number[], eps = 1e-3) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < b.length; i++) expect(Math.abs(a[i]! - b[i]!)).toBeLessThan(eps);
};
const evens = (v: number[]) => v.filter((_, i) => i % 2 === 0).map((x) => x / 100);
const odds = (v: number[]) => v.filter((_, i) => i % 2 === 1).map((x) => x / 100);

describe('network.bin decoder', () => {
  const net = decodeNetwork(load('network_fixture.bin.gz'));

  it('decodes nodes, edges and geometry like the Python reader', () => {
    close(net.nodeX, evens(vals('network', 1, 0)));
    close(net.nodeZ, odds(vals('network', 1, 0)));
    expect([...net.nodeFlags]).toEqual(vals('network', 1, 1));
    expect([...net.nodeId]).toEqual(vals('network', 1, 2));
    expect([...net.edgeFrom]).toEqual(vals('network', 2, 0));
    expect([...net.edgeTo]).toEqual(vals('network', 2, 1));
    expect([...net.edgeCls]).toEqual(vals('network', 2, 3));
    close(
      net.speed,
      vals('network', 2, 6).map((k) => k / 3.6),
    );
    close(
      net.length,
      vals('network', 2, 8).map((c) => c / 100),
    );
    expect([...net.vertStart]).toEqual(vals('network', 2, 9));
    close(net.vx, evens(vals('network', 3, 0)));
    close(net.vz, odds(vals('network', 3, 0)));
    expect([...net.vflags]).toEqual(vals('network', 3, 2));
    // heights: 0xFFFF drapes (NaN), others are cm − 15000
    vals('network', 3, 1).forEach((h, i) => {
      if (h === 0xffff) expect(Number.isNaN(net.vy[i]!)).toBe(true);
      else expect(net.vy[i]!).toBeCloseTo((h + 15000) / 100, 3);
    });
  });

  it('keeps flags meaningful: a signal, boundaries, a bridge deck and a tunnel', () => {
    expect(net.nodeFlags[0]! & NODE_SIGNAL).toBeTruthy();
    expect(net.nodeFlags[2]! & NODE_BOUNDARY).toBeTruthy();
    expect(net.edgeFlags[1]! & EDGE_BRIDGE).toBeTruthy();
    expect(net.edgeFlags[2]! & EDGE_TUNNEL).toBeTruthy();
    // negative coordinates survive the signed delta coding
    expect(net.nodeX[0]!).toBeCloseTo(-120.5, 2);
    expect(net.nodeZ[3]!).toBeCloseTo(-50, 2);
  });

  it('builds directed links whose lengths follow the polylines', () => {
    const L = buildLinks(net);
    for (let e = 0; e < net.edgeFrom.length; e++) {
      // the stored length (cm) and the polyline agree within rounding
      expect(Math.abs(L.length[2 * e]! - net.length[e]!)).toBeLessThan(0.05);
    }
  });
});

describe('transit.bin decoder', () => {
  const d = decodeTransit(load('transit_fixture.bin.gz'));

  it('decodes routes, stops, shapes, patterns, profiles and trips like the Python reader', () => {
    const meta = vals('transit', 0, 0);
    expect(d.days).toEqual(meta.slice(7, 10));
    expect([...d.routeMode]).toEqual(vals('transit', 1, 0));
    expect([...d.routeColor]).toEqual(vals('transit', 1, 1));
    close(d.stopX, evens(vals('transit', 2, 0)));
    close(d.stopZ, odds(vals('transit', 2, 0)));
    expect([...d.shapeStart]).toEqual(vals('transit', 3, 0));
    close(d.sx, evens(vals('transit', 3, 1)));
    close(d.sz, odds(vals('transit', 3, 1)));
    expect([...d.svf]).toEqual(vals('transit', 3, 3));
    expect([...d.patShape]).toEqual(vals('transit', 4, 0));
    expect([...d.patStart]).toEqual(vals('transit', 4, 1));
    expect([...d.patStop]).toEqual(vals('transit', 4, 2));
    close(
      d.patDist,
      vals('transit', 4, 3).map((c) => c / 100),
    );
    expect([...d.profPattern]).toEqual(vals('transit', 5, 0));
    expect([...d.profStart]).toEqual(vals('transit', 5, 1));
    expect([...d.arr]).toEqual(vals('transit', 5, 2));
    expect([...d.dep]).toEqual(vals('transit', 5, 3));
    expect([...d.tripRoute]).toEqual(vals('transit', 6, 0));
    expect([...d.tripProfile]).toEqual(vals('transit', 6, 1));
    expect([...d.tripStart]).toEqual(vals('transit', 6, 2));
    expect([...d.tripDays]).toEqual(vals('transit', 6, 3));
    expect(meta.slice(1, 7)).toEqual([
      d.routeMode.length,
      d.stopFlags.length,
      d.shapeStart.length - 1,
      d.patShape.length,
      d.profPattern.length,
      d.tripStart.length,
    ]);
  });

  it('has trips sorted by start and stops ordered along their shape', () => {
    for (let t = 1; t < d.tripStart.length; t++)
      expect(d.tripStart[t]!).toBeGreaterThanOrEqual(d.tripStart[t - 1]!);
    for (let p = 0; p + 1 < d.patStart.length; p++) {
      const s = d.patShape[p]!;
      const shapeLen = d.sd[d.shapeStart[s + 1]! - 1]!;
      for (let k = d.patStart[p]!; k < d.patStart[p + 1]!; k++) {
        if (k > d.patStart[p]!) expect(d.patDist[k]!).toBeGreaterThanOrEqual(d.patDist[k - 1]!);
        expect(d.patDist[k]!).toBeLessThanOrEqual(shapeLen * 1.02 + 1); // GTFS distances, scaled to the scene
      }
    }
  });
});
