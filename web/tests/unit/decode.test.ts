import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeContainer, isGzip, maybeGunzip, type TypedArray } from '../../src/data/decode';
import { BFLAG, parseTile, qToLocal } from '../../src/data/tile';

// Synthetic tile written by the pipeline's real encoders (pipeline/tests/fixtures/make_tile_fixture.py).
const dir = new URL('../../../pipeline/tests/fixtures/', import.meta.url);
const blob = readFileSync(fileURLToPath(new URL('tile_fixture.bin.gz', dir)));
const expected = JSON.parse(readFileSync(fileURLToPath(new URL('tile_fixture.json', dir)), 'utf8')) as {
  kind: number;
  sections: Record<string, { dtype: string; values: number[] }[]>;
};

const CTOR: Record<string, string> = {
  '|u1': 'Uint8Array',
  '<u2': 'Uint16Array',
  '<u4': 'Uint32Array',
  '<i2': 'Int16Array',
  '<i4': 'Int32Array',
  '<f4': 'Float32Array',
};

function bytes(): ArrayBuffer {
  return blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength) as ArrayBuffer;
}

async function load() {
  const buf = bytes();
  return decodeContainer(await maybeGunzip(buf));
}

describe('PRGS decoder', () => {
  it('detects gzip and decodes every array exactly like the Python reader', async () => {
    expect(isGzip(bytes())).toBe(true);
    const c = await load();
    expect(c.kind).toBe(expected.kind);
    expect([...c.sections.keys()].sort((a, b) => a - b)).toEqual(
      Object.keys(expected.sections)
        .map(Number)
        .sort((a, b) => a - b),
    );
    for (const [id, arrays] of Object.entries(expected.sections)) {
      const got = c.sections.get(Number(id)) as TypedArray[];
      expect(got).toHaveLength(arrays.length);
      arrays.forEach((want, i) => {
        const a = got[i] as TypedArray;
        expect(a.constructor.name).toBe(CTOR[want.dtype]);
        if (want.dtype === '<f4') want.values.forEach((v, k) => expect(a[k]).toBeCloseTo(v, 5));
        else expect(Array.from(a)).toEqual(want.values);
      });
    }
  });

  it('passes through bytes that are no longer gzip', async () => {
    const raw = await maybeGunzip(bytes());
    expect(await maybeGunzip(raw)).toBe(raw);
  });

  it('parses the fixture tile into typed sections', async () => {
    const t = parseTile(await load());
    expect([t.tx, t.tz, t.lod, t.base]).toEqual([0, -1, 0, 180]);
    expect(t.terrain.n).toBe(3);
    expect(t.terrain.h).toHaveLength(25);
    expect(t.landuse.size).toBe(8);
    const b = t.buildings;
    expect(Array.from(b.id)).toEqual([1001, 2147483900]);
    expect(b.flags[1]! & BFLAG.heightEstimate).toBeTruthy();
    expect(Array.from(b.rings)).toEqual([2, 1]);
    expect(Array.from(b.faces)).toEqual([4, 0]);
    // first footprint vertex is a corner of the courtyard building (100, -900) in tile (0, -1)
    const xs = [0, 1, 2, 3].map((k) => qToLocal(b.xz[2 * k]!));
    const zs = [0, 1, 2, 3].map((k) => qToLocal(b.xz[2 * k + 1]!) - 1000);
    expect(new Set(xs)).toEqual(new Set([100, 140]));
    expect(new Set(zs)).toEqual(new Set([-900, -870]));
    expect(b.roofMin[0]).toBe(1500);
    expect(t.lines.count).toBe(3);
    expect(t.lines.heights).toHaveLength(3);
    expect(t.water.level[0]).toBe(625);
  });
});
