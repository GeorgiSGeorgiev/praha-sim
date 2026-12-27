// The flight through the year (core/flight-year.ts): the light goes on evenly, a year goes by with all its seasons, and
// the weather fits the month.
import { describe, expect, it } from 'vitest';
import { pragueParts } from '../../src/core/clock';
import { DAYS, YEAR_S, yearTime, yearWeather } from '../../src/core/flight-year';
import { sunAt } from '../../src/core/sun';
import { possible } from '../../src/core/weather-climate';

describe('through the year', () => {
  for (const start of [Date.UTC(2026, 5, 17, 10), Date.UTC(2026, 11, 26, 21, 40), Date.UTC(2027, 2, 27, 2)])
    it(`begins with the light of the moment and goes on without a jump (${new Date(start).toISOString()})`, () => {
      const seasons = new Set<string>();
      let nights = 0;
      let was = sunAt(new Date(yearTime(start, 0)));
      expect(Math.abs(was.altitudeDeg - sunAt(new Date(start)).altitudeDeg)).toBeLessThan(3);
      for (let s = 0.1; s < YEAR_S; s += 0.1) {
        const t = yearTime(start, s);
        const sun = sunAt(new Date(t));
        // (the sun moves by a few degrees a second at most, also over midnight and the change to summer time)
        expect(Math.abs(sun.altitudeDeg - was.altitudeDeg), `at ${s.toFixed(1)}`).toBeLessThan(3);
        if (sun.altitudeDeg < -6 !== was.altitudeDeg < -6) nights++;
        seasons.add(`${Math.floor((pragueParts(t).month % 12) / 3)}`);
        expect(possible(yearWeather(t), pragueParts(t).month)).toBe(true);
        was = sun;
      }
      expect(seasons.size).toBe(4);
      expect(nights).toBeGreaterThanOrEqual(2 * DAYS - 1);
    });
});
