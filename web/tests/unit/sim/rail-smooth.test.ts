import { describe, expect, it } from 'vitest';
import { MODE, type TransitData } from '../../../src/sim/data/transit';
import { smoothRailShapes } from '../../../src/sim/transit/smooth';

/** One shape along x every 5 m whose snapped track hops between two tracks 4.5 m apart. */
function hopping(mode: number, hopEvery = 25): TransitData {
  const n = 81;
  const sx = new Float32Array(n);
  const sz = new Float32Array(n);
  const sd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    sx[i] = i * 5;
    sd[i] = i * 5;
    sz[i] = Math.floor((i * 5) / hopEvery) % 2 ? 4.5 : 0;
  }
  return {
    routeMode: new Uint8Array([mode]),
    shapeStart: new Uint32Array([0, n]),
    sx,
    sz,
    sy: new Float32Array(n).fill(NaN),
    svf: new Uint8Array(n),
    sd,
    patShape: new Uint16Array([0]),
    profPattern: new Uint16Array([0]),
    tripRoute: new Uint16Array([0]),
    tripProfile: new Uint32Array([0]),
  } as unknown as TransitData;
}

const wiggle = (d: TransitData) => {
  let turn = 0;
  for (let i = 1; i + 1 < d.sx.length; i++) {
    const h0 = Math.atan2(d.sz[i]! - d.sz[i - 1]!, d.sx[i]! - d.sx[i - 1]!);
    const h1 = Math.atan2(d.sz[i + 1]! - d.sz[i]!, d.sx[i + 1]! - d.sx[i]!);
    turn += Math.abs(h1 - h0);
  }
  return turn;
};

describe('rail shape smoothing', () => {
  it('turns track hops into a steady line and keeps the ends', () => {
    const d = hopping(MODE.rail);
    const before = wiggle(d);
    smoothRailShapes(d);
    expect(wiggle(d)).toBeLessThan(before * 0.15);
    expect([d.sx[0], d.sz[0], d.sx[80], d.sz[80]]).toEqual([0, 0, 400, 0]);
    for (let i = 10; i < 70; i++) expect(Math.abs(d.sz[i]! - 2.25)).toBeLessThan(1.0);
  });

  it('leaves bus shapes alone', () => {
    const d = hopping(MODE.bus);
    const z = d.sz.slice();
    smoothRailShapes(d);
    expect(d.sz).toEqual(z);
  });

  it('smooths a tram shape only over a few metres: a 1 m kink goes, a track a few metres off stays', () => {
    // a tram shape every 1 m along x, with a 1 m sideways kink over 3 m at x = 50, and from x = 100
    // on a track 3.5 m to the side (a real change of track: kept, only its corner rounded)
    const n = 201;
    const d = hopping(MODE.tram);
    const sx = new Float32Array(n);
    const sz = new Float32Array(n);
    const sd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      sx[i] = i;
      sd[i] = i;
      sz[i] = (i >= 50 && i <= 52 ? 1 : 0) + (i >= 100 ? 3.5 : 0);
    }
    Object.assign(d, {
      sx,
      sz,
      sd,
      sy: new Float32Array(n).fill(NaN),
      svf: new Uint8Array(n),
      shapeStart: new Uint32Array([0, n]),
    });
    smoothRailShapes(d);
    expect(Math.max(...Array.from(d.sz.subarray(40, 62)))).toBeLessThan(0.6);
    expect(Math.abs(d.sz[62]!)).toBeLessThan(0.01);
    expect(d.sz[150]).toBeCloseTo(3.5, 5);
    expect(Math.abs(d.sz[88]!)).toBeLessThan(0.01);
  });
});
