// The calendar of the markets and festivals.
import { describe, expect, it } from 'vitest';
import {
  busyAt,
  easterDay,
  fairAt,
  nextOpen,
  weekday,
  type FairState,
  type Schedule,
} from '../../src/core/fairs';
import { pragueDate } from '../../src/core/sun-moments';

const st = (): FairState => ({ stands: false, open: false, since: 0, left: 0 });
const at = (s: Schedule, iso: string, h: number) => fairAt(s, pragueDate(iso, h)!, st());
const xmas: Schedule = { from: '11-28', to: '01-06', hours: [10, 22], special: { '12-24': [10, 14] } };

describe('fair calendar', () => {
  it('knows Easter and the days of the week', () => {
    for (const [y, m, d] of [[2024, 3, 31], [2025, 4, 20], [2026, 4, 5], [2027, 3, 28], [2038, 4, 25]] as const) {
      expect(easterDay(y)).toBe(Date.UTC(y, m - 1, d) / 86_400_000);
      expect(weekday(easterDay(y))).toBe(7);
    }
  }); // prettier-ignore

  it('Christmas markets stand over the turn of the year, and close early on Christmas Eve', () => {
    expect(at(xmas, '2026-11-27', 12).stands).toBe(false);
    expect(at(xmas, '2026-11-28', 12).open).toBe(true);
    expect(at(xmas, '2026-12-24', 13).open).toBe(true);
    expect(at(xmas, '2026-12-24', 15)).toMatchObject({ open: false, stands: true });
    expect(at(xmas, '2027-01-03', 21).open).toBe(true);
    expect(at(xmas, '2027-01-06', 23)).toMatchObject({ open: false, stands: true });
    expect(at(xmas, '2027-01-08', 12).stands).toBe(false);
  });

  it('a Saturday market comes for the morning only', () => {
    const s: Schedule = { from: '02-01', to: '12-19', days: [6], hours: [8, 14] };
    expect(at(s, '2026-05-16', 9).open).toBe(true);
    expect(at(s, '2026-05-16', 7.5)).toMatchObject({ open: false, stands: true });
    expect(at(s, '2026-05-16', 18).stands).toBe(false);
    expect(at(s, '2026-05-15', 9).stands).toBe(false);
  });

  it('a yearly festival falls on its weekdays once a year', () => {
    const s: Schedule = { near: '06-19', days: [5, 6], hours: [14, 21] };
    for (const y of [2026, 2027, 2028, 2029]) {
      let n = 0;
      for (let d = 1; d <= 30; d++) if (at(s, `${y}-06-${String(d).padStart(2, '0')}`, 16).open) n++;
      expect(n, String(y)).toBe(2);
    }
  });

  it('hours past midnight belong to the evening before', () => {
    const s: Schedule = { from: '12-31', to: '12-31', hours: [18, 25] };
    expect(at(s, '2027-01-01', 0.5).open).toBe(true);
    expect(at(s, '2027-01-01', 2.5).stands).toBe(false);
    const lights: Schedule = { from: '11-29', to: '01-06', hours: [16, 7] };
    expect(at(lights, '2026-12-10', 3).open).toBe(true);
    expect(at(lights, '2026-12-10', 12).open).toBe(false);
  });

  it('fills up and empties, and tells when it opens next', () => {
    const t = pragueDate('2026-12-12', 18)!;
    expect(busyAt(xmas, fairAt(xmas, t, st()), 18)).toBeGreaterThan(0.95);
    expect(busyAt(xmas, at(xmas, '2026-12-12', 10.1), 10.1)).toBeLessThan(0.1);
    expect(nextOpen(xmas, pragueDate('2026-07-01', 12)!)).toBe(pragueDate('2026-11-28', 10)!);
  });
});
