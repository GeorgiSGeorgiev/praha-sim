// The weather over the light of the hour: nothing on a clear day, no steps on the way into a storm, and the
// order an eye expects (greyer, darker, shorter sight).
import { describe, expect, it } from 'vitest';
import { KIND_ROW, WEATHER_KINDS, type Air, type WeatherKind } from '../../src/core/weather-climate';
import { lightAt, lightState, type LightState } from '../../src/render/light-state';
import { weatherLight } from '../../src/render/weather-light';

const air = (k: WeatherKind): Air => ({ ...KIND_ROW[k], temp: 10 });
const noon = (): LightState => lightAt(50, 180, 150, lightState());
const night = (): LightState => lightAt(-20, 0, 10, lightState());
const under = (k: WeatherKind, s = noon()): LightState => {
  weatherLight(s, air(k));
  return s;
};
/** Every value; the sight as its haze (how the eye meets it). */
const flat = (s: LightState): number[] =>
  Object.values(s).flatMap((v) => (typeof v === 'number' ? [v === s.air ? 500 / v : v] : (v as number[])));

describe('weather light', () => {
  it('leaves a clear day as it is', () => {
    expect(flat(under('clear'))).toEqual(flat(noon()));
  });

  it('takes the sun away, and the sight', () => {
    const [clear, cloudy, rain, storm, fog] = (['clear', 'cloudy', 'rain', 'storm', 'fog'] as const).map(
      (k) => under(k),
    ) as [LightState, LightState, LightState, LightState, LightState];
    expect(cloudy.sunI).toBeLessThan(0.5 * clear.sunI);
    expect(storm.skyI).toBeLessThan(rain.skyI);
    expect(rain.air).toBeLessThan(cloudy.air);
    expect(fog.air).toBeLessThan(0.5 * rain.air);
    expect(fog.lamps).toBeGreaterThan(clear.lamps);
  });

  it('never gives light below zero or none at all, by day and by night', () => {
    for (const k of WEATHER_KINDS)
      for (const s of [under(k), under(k, night())]) {
        for (const v of flat(s)) expect(v, k).toBeGreaterThanOrEqual(0);
        expect(s.skyI, k).toBeGreaterThan(0.05);
        expect(s.air, k).toBeGreaterThan(50);
      }
  });

  it('comes up without a step', () => {
    for (const k of WEATHER_KINDS) {
      const a = air('clear');
      const b = air(k);
      let was = flat(noon());
      for (let t = 0; t <= 1.0001; t += 0.01) {
        const m = Object.fromEntries(
          Object.keys(a).map((q) => [q, a[q as 'rain'] + (b[q as 'rain'] - a[q as 'rain']) * t]),
        ) as unknown as Air;
        const s = noon();
        weatherLight(s, m);
        const now = flat(s);
        const step = Math.max(...now.map((v, i) => Math.abs(v - was[i]!)));
        expect(step, `${k} at ${t.toFixed(2)}`).toBeLessThan(0.3);
        was = now;
      }
    }
  });
});
