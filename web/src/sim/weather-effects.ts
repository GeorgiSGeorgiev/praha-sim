// How the weather changes what people and traffic do. The factors are those of data/curated/weather.yaml
// (records effect-*; most are estimates, tests/unit/sim/weather-effects.test.ts compares the two), on a dry,
// mild day all are 1. Several at once: the strongest counts, they are not multiplied.
import type { Air, Stores } from '../core/weather-climate';
import { IDM } from './traffic/idm';

export type SkyState = Air & Stores;

export interface WeatherFactors {
  /** Free speed and time headway of vehicles. */
  speed: number;
  headway: number;
  /** Braking friction of the road (0.72 dry asphalt). */
  friction: number;
  /** People on foot, on bicycles, tourists, and sitting outdoors. */
  peds: number;
  cyclists: number;
  tourists: number;
  seating: number;
  /** Walking speed. */
  walk: number;
  /** Share of walkers under an umbrella (the renderer draws them). */
  umbrella: number;
  /** Crash risk beyond the road surface (fog, heat, gusts); the surface has its own rates (accidents.ts). */
  crash: number;
  /** Share of walks that end at a stop instead (people take the tram), and that go to a park for its shade. */
  transit: number;
  shade: number;
}

// prettier-ignore
export const EFFECT = {
  light_rain:   { speed: 0.92, headway: 1.05, friction: 0.5,  peds: 0.9,  cyclists: 0.8,  tourists: 0.93, seating: 0.4,  walk: 1.03, umbrella: 0.35, crash: 1, transit: 0.05, shade: 0 },
  heavy_rain:   { speed: 0.87, headway: 1.12, friction: 0.45, peds: 0.7,  cyclists: 0.55, tourists: 0.8,  seating: 0.1,  walk: 1.07, umbrella: 0.6,  crash: 1, transit: 0.12, shade: 0 },
  snow_falling: { speed: 0.8,  headway: 1.25, friction: 0.25, peds: 0.75, cyclists: 0.4,  tourists: 0.85, seating: 0.05, walk: 0.92, umbrella: 0.2,  crash: 1, transit: 0.15, shade: 0 },
  snow_packed:  { speed: 0.65, headway: 1.3,  friction: 0.22, peds: 0.8,  cyclists: 0.35, tourists: 0.9,  seating: 0.1,  walk: 0.92, umbrella: 0,    crash: 1, transit: 0.12, shade: 0 },
  ice:          { speed: 0.6,  headway: 1.45, friction: 0.1,  peds: 0.65, cyclists: 0.25, tourists: 0.85, seating: 0.05, walk: 0.87, umbrella: 0.2,  crash: 1, transit: 0.2, shade: 0 },
  fog:          { speed: 0.89, headway: 1.05, friction: 0.6,  peds: 1,    cyclists: 0.95, tourists: 0.97, seating: 0.7,  walk: 1,    umbrella: 0,    crash: 1.2, transit: 0, shade: 0 },
  heat_30c:     { speed: 1,    headway: 1,    friction: 0.72, peds: 0.85, cyclists: 0.9,  tourists: 0.95, seating: 1.1,  walk: 0.95, umbrella: 0.02, crash: 1.05, transit: 0.03, shade: 0.15 },
  strong_wind:  { speed: 0.97, headway: 1,    friction: 0.72, peds: 0.9,  cyclists: 0.75, tourists: 0.95, seating: 0.6,  walk: 0.97, umbrella: 0.1,  crash: 1.1, transit: 0.05, shade: 0 },
} as const satisfies Record<string, WeatherFactors>;

/** A dry, mild day. */
export const CALM: Readonly<WeatherFactors> = {
  speed: 1,
  headway: 1,
  friction: 0.72,
  peds: 1,
  cyclists: 1,
  tourists: 1,
  seating: 1,
  walk: 1,
  umbrella: 0,
  crash: 1,
  transit: 0,
  shade: 0,
};
const KEYS = Object.keys(CALM) as (keyof WeatherFactors)[];

/** Road surface as the accident model counts it (traffic/accidents.ts). */
export const SURFACE = { dry: 0, wet: 1, icy: 2 } as const;
/** Ice on the street, and snow on the carriageway (cm), from which it counts as slippery. */
const ICY = 0.4;
const SNOWY_CM = 0.8;
export function surfaceOf(a: Stores): number {
  if (a.ice > ICY || a.road > SNOWY_CM) return SURFACE.icy;
  return a.wet > 0.4 ? SURFACE.wet : SURFACE.dry;
}

const ramp = (from: number, to: number, x: number): number =>
  Math.min(1, Math.max(0, (x - from) / (to - from)));

/** Blend `row` in with weight k: the value further from a calm day's wins. */
function add(out: WeatherFactors, row: WeatherFactors, k: number): void {
  if (k <= 0) return;
  for (const key of KEYS) {
    const v = CALM[key] + (row[key] - CALM[key]) * k;
    if (Math.abs(v - CALM[key]) > Math.abs(out[key] - CALM[key])) out[key] = v;
  }
}

/** The factors of a moment's weather. Rain counts as heavy from 4 mm/h on. */
export function factorsOf(a: SkyState, out: WeatherFactors): WeatherFactors {
  for (const key of KEYS) out[key] = CALM[key];
  add(out, EFFECT.light_rain, ramp(0.05, 0.6, a.rain));
  add(out, EFFECT.heavy_rain, ramp(1.5, 4, a.rain));
  add(out, EFFECT.snow_falling, ramp(0.03, 0.5, a.snow));
  add(out, EFFECT.snow_packed, ramp(0.1, 1.5, a.road));
  add(out, EFFECT.ice, ramp(0.1, 0.8, a.ice));
  add(out, EFFECT.fog, ramp(0.1, 0.8, a.fog));
  add(out, EFFECT.heat_30c, ramp(27, 30, a.temp));
  add(out, EFFECT.strong_wind, ramp(7, 11, a.wind));
  return out;
}

/** Gentlest braking drivers plan with on ice (m/s²; estimate): they drive slower and leave longer gaps. */
const B_MIN = 1.1;
/** Friction from which drivers brake as on a dry road. */
const GRIP = 0.45;

export class SimWeather implements WeatherFactors {
  speed = 1;
  headway = 1;
  friction = 0.72;
  peds = 1;
  cyclists = 1;
  tourists = 1;
  seating = 1;
  walk = 1;
  umbrella = 0;
  crash = 1;
  transit = 0;
  shade = 0;
  surface: number = SURFACE.dry;
  temp = 15;
  /** Fog 0 – 1; snow lying on lawns and pavements (cm). */
  fog = 0;
  snowCm = 0;

  /** New weather: the factors, and the car-following model's headway, braking and free speed. */
  set(a: SkyState): void {
    factorsOf(a, this);
    this.surface = surfaceOf(a);
    this.temp = a.temp;
    this.fog = a.fog;
    this.snowCm = a.ground;
    IDM.speed = this.speed;
    IDM.T = IDM_DRY.T * this.headway;
    IDM.b = Math.max(B_MIN, IDM_DRY.b * Math.min(1, this.friction / GRIP));
  }
}
const IDM_DRY = { T: IDM.T, b: IDM.b };
