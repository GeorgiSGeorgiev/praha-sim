import { describe, expect, it } from 'vitest';
import { wgs84ToLocal } from '../../src/core/coords';
import { parsePoint, pointEntry } from '../../src/data/point-query';

const near = (q: string, x: number, z: number, m = 1) => {
  const p = parsePoint(q);
  expect(p, q).not.toBeNull();
  expect(Math.hypot(p!.x - x, p!.z - z), q).toBeLessThan(m);
};

describe('coordinates typed into the search', () => {
  it('reads scene metres as the coordinates notice writes them, and shorter', () => {
    near('x=-315.6 z=-504.4 y=186.2 (50.092035, 14.416790)', -315.6, -504.4);
    for (const q of [
      '-315.6 -504.4',
      '-315.6, -504.4',
      'x -315.6 z -504.4',
      'X: −315.6, Z: −504.4',
      'z=-504.4 x=-315.6',
    ])
      near(q, -315.6, -504.4);
  });
  it('reads GPS in the usual notations, in either order', () => {
    const { x, z } = wgs84ToLocal(50.08881, 14.41885);
    for (const q of [
      '50.08881, 14.41885',
      '50.08881 14.41885',
      '(50.08881, 14.41885)',
      '14.41885, 50.08881',
      '50.0888100N, 14.4188500E',
      'N 50.08881 E 14.41885',
      '50,08881 14,41885',
      '50.08881° N, 14.41885° E',
      '50°05\'19.72"N 14°25\'07.86"E',
      '50° 5′ 19.72″ N, 14° 25′ 7.86″ E',
    ])
      near(q, x, z);
  });
  it('leaves names alone and refuses points off the map', () => {
    for (const q of ['Maiselova 10', 'Vinohrady 12', '', '17. listopadu', '28. října 5', 'x', '100'])
      expect(parsePoint(q), q).toBeNull();
    const box = { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 };
    expect(pointEntry('9000 0', box)).toBeNull();
    expect(pointEntry('843 909', box)?.slice(2, 4)).toEqual([843, 909]);
  });
});
