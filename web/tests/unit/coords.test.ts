import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LOCAL_PROJ, localToWgs84, tileOf, wgs84ToLocal } from '../../src/core/coords';

// Reference values computed with pyproj by the pipeline (pipeline/tests/fixtures/make_coords_samples.py).
const fixturePath = fileURLToPath(
  new URL('../../../pipeline/tests/fixtures/coords_samples.json', import.meta.url),
);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
  local_proj: string;
  samples: { name: string; lat: number; lon: number; x: number; z: number }[];
};

describe('coords', () => {
  it('uses the same projection string as the pipeline', () => {
    expect(fixture.local_proj).toBe(LOCAL_PROJ);
  });

  it.each(fixture.samples)('matches pyproj within 1 cm at $name', (s) => {
    const p = wgs84ToLocal(s.lat, s.lon);
    expect(Math.abs(p.x - s.x)).toBeLessThan(0.01);
    expect(Math.abs(p.z - s.z)).toBeLessThan(0.01);
  });

  it('round-trips local -> wgs84 -> local within 1 mm', () => {
    for (const s of fixture.samples) {
      const g = localToWgs84(s.x, s.z);
      const p = wgs84ToLocal(g.lat, g.lon);
      expect(Math.abs(p.x - s.x)).toBeLessThan(0.001);
      expect(Math.abs(p.z - s.z)).toBeLessThan(0.001);
    }
  });

  it('computes tile indices with floor semantics', () => {
    expect(tileOf(0, 0)).toEqual({ tx: 0, tz: 0 });
    expect(tileOf(-0.5, 999.9)).toEqual({ tx: -1, tz: 0 });
  });
});
