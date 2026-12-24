// The drawn weather keeps Prague's climate, repeats for the same date and never steps.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { airAt, dayWeather, storesAt, WeatherNow } from '../../src/core/weather';
import { CLIMATE, WEATHER_KINDS, possible, type Air, type Stores } from '../../src/core/weather-climate';

const HOUR = 3_600_000;
const air = (): Air => ({ cloud: 0, rain: 0, snow: 0, fog: 0, wind: 0, temp: 0, thunder: 0 });
const stores = (): Stores => ({ wet: 0, puddles: 0, ground: 0, roofs: 0, road: 0, ice: 0 });

/** 40 Januaries … Decembers, every hour. */
const months = (() => {
  const m = Array.from({ length: 12 }, () => ({
    max: 0,
    min: 0,
    mm: 0,
    days: 0,
    wet: 0,
    storm: 0,
    cover: 0,
  }));
  const a = air();
  const s = stores();
  for (let y = 2000; y < 2040; y++)
    for (let mo = 0; mo < 12; mo++) {
      const from = Date.UTC(y, mo, 1);
      for (let d = 0; d < 28; d += 1) {
        let [hi, lo, mm] = [-99, 99, 0];
        for (let h = 0; h < 24; h += 1) {
          airAt(from + (24 * d + h) * HOUR, a);
          hi = Math.max(hi, a.temp);
          lo = Math.min(lo, a.temp);
          mm += a.rain + 1.8 * a.snow;
        }
        const r = m[mo]!;
        r.max += hi;
        r.min += lo;
        r.mm += mm;
        r.days++;
        if (mm >= 1) r.wet++;
        if (dayWeather(from / (24 * HOUR) + d).storm) r.storm++;
        if (y < 2010 && storesAt(from + (24 * d + 12) * HOUR, s).ground >= 1) r.cover++;
      }
    }
  return m;
})();

describe('weather', () => {
  test('the climate table equals data/curated/weather.yaml', () => {
    const y = readFileSync(new URL('../../../data/curated/weather.yaml', import.meta.url), 'utf8');
    const row = (k: string): number[] => {
      const m = new RegExp(`\\b${k}:(?:\\s*\\{)?\\s*values: \\[([^\\]]+)\\]`).exec(y);
      return m![1]!.split(',').map(Number);
    };
    expect([...CLIMATE.maxC]).toEqual(row('temp_max_c'));
    expect([...CLIMATE.minC]).toEqual(row('temp_min_c'));
    expect([...CLIMATE.mm]).toEqual(row('precip_mm'));
    expect([...CLIMATE.wetDays]).toEqual(row('precip_days_1mm'));
    expect([...CLIMATE.sunH]).toEqual(row('sunshine_h'));
    expect([...CLIMATE.fogDays]).toEqual(row('fog_days'));
    expect([...CLIMATE.stormDays]).toEqual(row('storm_days'));
  });

  test('forty drawn years keep the monthly temperatures, wet days and rain', () => {
    months.forEach((m, i) => {
      expect(Math.abs(m.max / m.days - CLIMATE.maxC[i]!), `max ${i + 1}`).toBeLessThan(2);
      expect(Math.abs(m.min / m.days - CLIMATE.minC[i]!), `min ${i + 1}`).toBeLessThan(2);
      const wet = (m.wet / m.days) * 30.4;
      expect(wet / CLIMATE.wetDays[i]!, `wet days ${i + 1}`).toBeGreaterThan(0.65);
      expect(wet / CLIMATE.wetDays[i]!, `wet days ${i + 1}`).toBeLessThan(1.45);
      const mm = (m.mm / m.days) * 30.4;
      expect(mm / CLIMATE.mm[i]!, `mm ${i + 1}`).toBeGreaterThan(0.6);
      expect(mm / CLIMATE.mm[i]!, `mm ${i + 1}`).toBeLessThan(1.6);
    });
  });

  test('snow lies in winter only', () => {
    const cover = months.map((m) => (m.cover / 280) * 30);
    expect(cover[0]! + cover[1]! + cover[11]!).toBeGreaterThan(4);
    expect(cover[0]! + cover[1]! + cover[11]!).toBeLessThan(35);
    for (let i = 4; i < 9; i++) expect(cover[i]).toBe(0);
  });

  test('the same moment always has the same weather', () => {
    const t = Date.UTC(2026, 10, 3, 14);
    const a = { ...airAt(t, air()) };
    for (let d = 0; d < 200; d++) dayWeather(20000 + d);
    expect(airAt(t, air())).toEqual(a);
  });

  test('nothing steps: half a year minute by minute, and every change of choice', () => {
    const [a, b] = [air(), air()];
    let last = airAt(Date.UTC(2026, 9, 1), a);
    let next = b;
    for (let t = Date.UTC(2026, 9, 1); t < Date.UTC(2027, 3, 1); t += 5 * 60_000) {
      airAt(t, next);
      expect(Math.abs(next.temp - last.temp)).toBeLessThan(0.8);
      expect(Math.abs(next.cloud - last.cloud)).toBeLessThan(0.25);
      expect(Math.abs(next.fog - last.fog)).toBeLessThan(0.12);
      [last, next] = [next, last];
    }
    const w = new WeatherNow();
    const t = Date.UTC(2027, 0, 10, 12);
    w.jump(t);
    for (const k of WEATHER_KINDS) {
      w.choice = k;
      for (let i = 0; i < 90; i++) {
        const [cloud, ground] = [w.cloud, w.ground];
        w.step(t, 1 / 60);
        expect(Math.abs(w.cloud - cloud)).toBeLessThan(0.01);
        expect(Math.abs(w.ground - ground)).toBeLessThan(0.06);
      }
    }
  });

  test('a chosen kind is what its name says, in every month that knows it', () => {
    const w = new WeatherNow();
    for (let mo = 0; mo < 12; mo++)
      for (const k of WEATHER_KINDS) {
        if (!possible(k, mo + 1)) continue;
        w.choice = k;
        w.jump(Date.UTC(2026, mo, 14, 13));
        const got = w.kind;
        // a clear day under 30 °C may be a hot one
        expect(k === 'clear' && got === 'heat' ? k : got, `${k} in month ${mo + 1}`).toBe(k);
      }
  });
});
