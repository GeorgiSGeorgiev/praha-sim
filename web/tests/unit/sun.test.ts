import { describe, expect, it } from 'vitest';
import { moonAt, sunAt } from '../../src/core/sun';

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

describe('moonAt (Prague)', () => {
  const apart = (day: number): number => {
    const t = new Date(Date.UTC(2026, 7, day, 21));
    const [s, m] = [sunAt(t).dir, moonAt(t).dir];
    return (Math.acos(s[0] * m[0] + s[1] * m[1] + s[2] * m[2]) * 180) / Math.PI;
  };
  it('stands with the sun at new moon and opposite it at full moon', () => {
    // (12 August 2026: the total eclipse of the sun; 28 August: the partial eclipse of the moon)
    expect(apart(12)).toBeLessThan(12);
    expect(apart(28)).toBeGreaterThan(165);
  });
});
