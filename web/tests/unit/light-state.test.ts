// The sun against the values of the lighting brief (2026-12-23) and the smoothness of the light curves.
import { describe, expect, it } from 'vitest';
import { pragueParts } from '../../src/core/clock';
import { sunAt } from '../../src/core/sun';
import { crossing, HORIZON_DEG, momentTime, pragueDate, solarNoon } from '../../src/core/sun-moments';
import { dayOfYear, lightAt, lightState, seasonWeights } from '../../src/render/light-state';
import { EFFECTS_OFF } from '../../src/render/light-config';
import { effectsFor } from '../../src/render/sky';

const hhmm = (h: number) => h * 60; // minutes

describe('sun over Prague', () => {
  it.each([
    [3, 21, 40, [18, 16], 271],
    [6, 21, 63, [21, 16], 310],
    [12, 21, 16.5, [16, 3], 233],
  ] as const)('%i/%i: noon %f°, sunset and its azimuth', (m, d, noonEl, [h, min], az) => {
    const noon = solarNoon(2026, m, d);
    expect(Math.abs(sunAt(new Date(noon)).altitudeDeg - noonEl)).toBeLessThan(0.6);
    expect(Math.abs(sunAt(new Date(noon)).azimuthDeg - 180)).toBeLessThan(0.5);
    const set = crossing(noon, HORIZON_DEG, 1);
    expect(Math.abs(hhmm(pragueParts(set).hours) - (h * 60 + min))).toBeLessThan(3);
    expect(Math.abs(sunAt(new Date(set)).azimuthDeg - az)).toBeLessThan(1.5);
    // scene axes: x east, z south, so a western sun has x < 0
    expect(sunAt(new Date(set)).dir[0]).toBeLessThan(-0.7);
  });

  it('keeps the wall clock when the date crosses the change to summer time', () => {
    for (const iso of ['2026-03-28', '2026-03-30', '2026-12-21'])
      expect(pragueParts(pragueDate(iso, 15.5)!).hours).toBeCloseTo(15.5, 5);
    expect(pragueDate('2026-02-30', 12)).toBeNull();
  });
});

describe('light curves', () => {
  const flat = (el: number, az: number, day: number): number[] => {
    const s = lightAt(el, az, day, lightState());
    return Object.values(s).flatMap((v) => (typeof v === 'number' ? [v === s.air ? v / 10000 : v] : v));
  };
  const jump = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

  it('never jumps through a whole day, in any season', () => {
    for (const [m, d] of [[3, 21], [6, 21], [10, 21], [12, 21]] as const) {
      const t0 = Date.UTC(2026, m - 1, d);
      let last: number[] | null = null;
      // one minute of game time is a second at 1×, so a frame sees 1/60 of this; the largest is the sun
      // coming up (0.23 of 3.7), everything else stays under 0.07
      for (let i = 0; i < 1440; i++) {
        const t = t0 + i * 60_000;
        const s = sunAt(new Date(t));
        const now = flat(s.altitudeDeg, s.azimuthDeg, dayOfYear(t));
        if (last) expect(jump(now, last)).toBeLessThan(0.25);
        last = now;
      }
    }
  }); // prettier-ignore

  it('never jumps from day to day, over the turn of the year too', () => {
    for (let day = 0; day < 365; day++)
      expect(jump(flat(12, 230, day), flat(12, 230, (day + 1) % 365))).toBeLessThan(0.12);
    const w = seasonWeights(200, { winter: 0, spring: 0, summer: 0, autumn: 0 });
    expect(w).toEqual({ winter: 0, spring: 0, summer: 1, autumn: 0 });
  });

  it('gets darker after sunset and lights the lamps only then', () => {
    const at = (el: number) => lightAt(el, 270, 80, lightState());
    const level = (el: number) => {
      const s = at(el);
      return (s.sunI * Math.max(Math.sin((el * Math.PI) / 180), 0) + s.skyI) * s.exposure;
    };
    for (const [a, b] of [[60, 20], [20, 5], [5, -3], [-3, -6], [-6, -12], [-12, -18]] as const)
      expect(level(b)).toBeLessThan(level(a)); // prettier-ignore
    expect(at(2).lamps).toBe(0);
    expect(at(-3).lamps).toBeGreaterThan(0.2);
    expect(at(-12).lamps).toBe(1);
  });

  it('golden hour: warm sun, blue fill; the morning is cooler and has mist', () => {
    const eve = lightAt(5, 260, 80, lightState());
    const morn = lightAt(5, 100, 80, lightState());
    expect(eve.sun[0] / eve.sun[2]).toBeGreaterThan(4);
    expect(eve.sky[2]).toBeGreaterThan(eve.sky[0] * 1.5);
    expect(morn.sun[0] / morn.sun[2]).toBeLessThan(eve.sun[0] / eve.sun[2]);
    expect(morn.mist).toBeGreaterThan(0);
    expect(eve.mist).toBe(0);
    expect(morn.grade).toBeLessThan(eve.grade);
  });

  it('presets fall in order and effects switch by name', () => {
    const [a, b, c, d] = (['morning', 'noon', 'golden', 'dusk'] as const).map((m) =>
      momentTime(2026, 10, 21, m),
    );
    expect(a! < b! && b! < c! && c! < d!).toBe(true);
    expect(sunAt(new Date(c!)).altitudeDeg).toBeCloseTo(5, 2);
    expect(effectsFor('medium', '-bloom,-soft')).toMatchObject({ bloom: false, soft: false, haze: true });
    for (const n of EFFECTS_OFF.low) expect(effectsFor('low', null)[n]).toBe(false);
    expect(effectsFor('low', 'bloom').bloom).toBe(true);
  });
});
