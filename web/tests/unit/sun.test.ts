import { describe, expect, it } from 'vitest';
import { sunAt } from '../../src/core/sun';

describe('sunAt (Prague)', () => {
  it('puts the summer-solstice noon sun high in the south', () => {
    const s = sunAt(new Date(Date.UTC(2026, 5, 21, 11, 2))); // ~13:02 CEST, solar noon
    expect(s.altitudeDeg).toBeGreaterThan(62);
    expect(s.altitudeDeg).toBeLessThan(64.5);
    expect(Math.abs(s.azimuthDeg - 180)).toBeLessThan(5);
    expect(s.dir[2]).toBeGreaterThan(0); // south = +z because z = -north
  });

  it('puts the morning sun in the east and below horizon at midnight', () => {
    const morning = sunAt(new Date(Date.UTC(2026, 5, 21, 5, 0)));
    expect(morning.dir[0]).toBeGreaterThan(0); // east = +x
    const midnight = sunAt(new Date(Date.UTC(2026, 11, 21, 23, 0)));
    expect(midnight.altitudeDeg).toBeLessThan(0);
  });
});
