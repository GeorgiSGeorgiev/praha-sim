// What the sky shader is told: clouds white by day and gold at sunset, stars and a bright moon only in the dark, a
// rainbow only with sun and rain together, clouds that drift without a jump.
import { describe, expect, it } from 'vitest';
import { KIND_ROW, type Air, type WeatherKind } from '../../src/core/weather-climate';
import type { GradientSky } from '../../src/render/gradient-sky';
import { lightAt, lightState } from '../../src/render/light-state';
import { skyLook } from '../../src/render/sky-look';
import { weatherLight } from '../../src/render/weather-light';

const vec4 = (): object => ({ x: 0, y: 0, z: 0, w: 0, set(x: number, y: number, z: number, w: number) { Object.assign(this, { x, y, z, w }); } }); // prettier-ignore
type V = { x: number; y: number; z: number; w: number };
const FULL_MOON = Date.UTC(2026, 7, 27, 23);

function look(
  el: number,
  a: Air,
  seconds = 0,
  flash = 0,
): Record<'drift' | 'sun' | 'foot' | 'moon' | 'night' | 'strike', V> {
  const sky = {
    look: { drift: vec4(), sun: vec4(), foot: vec4(), moon: vec4(), night: vec4(), strike: vec4() },
  };
  const L = lightAt(el, 230, 200, lightState());
  weatherLight(L, a);
  skyLook(sky as unknown as GradientSky, L, a, el, FULL_MOON, seconds, flash);
  return sky.look as never;
}
const air = (k: WeatherKind): Air => ({ ...KIND_ROW[k], temp: 15 });

describe('the look of the sky', () => {
  it('lights the clouds white by day, warm at sunset, hardly at night', () => {
    const [noon, dusk, night] = [
      look(55, air('clear')).sun,
      look(2, air('clear')).sun,
      look(-15, air('clear')).sun,
    ];
    expect(noon.x / noon.z).toBeLessThan(1.35);
    expect(dusk.x / dusk.z).toBeGreaterThan(1.8);
    expect(night.x).toBe(0);
  });
  it('shows stars only in the dark and not through a closed sky', () => {
    expect(look(20, air('clear')).night.x).toBe(0);
    expect(look(-16, air('clear')).night.x).toBeGreaterThan(0.4);
    expect(look(-16, air('rain')).night.x).toBe(0);
  });
  it('has a moon that is brighter by night', () => {
    expect(look(-16, air('clear')).moon.w).toBeGreaterThan(2 * look(40, air('clear')).moon.w);
  });
  it('draws a rainbow only when the sun is out, low, and it rains', () => {
    const shower: Air = { ...air('clear'), cloud: 0.4, rain: 2 };
    expect(look(20, shower).night.w).toBeGreaterThan(0.3);
    expect(look(20, air('clear')).night.w).toBe(0);
    expect(look(20, air('storm')).night.w).toBeLessThan(0.02);
    expect(look(60, shower).night.w).toBe(0);
  });
});
