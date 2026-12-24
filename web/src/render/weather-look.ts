// The weather in the shaders: two rows of the shared air block (air.ts) for what lies on the city, two for
// the day of the year on the ground, and the GLSL that reads them. With dry, snowless weather every branch
// here is skipped.
import type { Season } from '../core/season';
import type { Stores } from '../core/weather-climate';
import { AIR_DECL, AIR_ROW, setAir } from './air';
import { linear, seasonWeights } from './light-state';
import { GROUND_YEAR, LEAF_YEAR, SNOW, WET } from './weather-config';

const NAMES = ['winter', 'spring', 'summer', 'autumn'] as const;
const YEAR = NAMES.map((n) => ({
  tint: linear(GROUND_YEAR[n].tint),
  share: GROUND_YEAR[n].share,
  canopy: linear(GROUND_YEAR[n].canopy),
}));
const w: Record<Season, number> = { winter: 0, spring: 0, summer: 0, autumn: 0 };

/** Day of the year the leaves are at (fractional): the shaders of trees, vines and beds read it. */
export const uLeafDay = { value: 200 };

/** Snow (cm) to the share of the ground it covers. */
export const snowCover = (cm: number, full: number): number => (cm <= 0 ? 0 : 1 - Math.exp(-cm / full));

/** Fill the rows; returns the roofs' snow cover 0 – 1. */
export function setSurface(s: Stores, rain: number, cloud: number): number {
  const roofs = snowCover(s.roofs, SNOW.roofs);
  setAir(AIR_ROW.wet, s.wet, s.puddles, snowCover(s.ground, SNOW.ground), roofs);
  setAir(AIR_ROW.street, snowCover(s.road, SNOW.road), s.ice, Math.min(1, rain / 6), cloud);
  return roofs;
}

/** The ground's colours for a day of the year; they change a little every day. */
export function setGroundYear(day: number): void {
  seasonWeights(day, w);
  let [r, g, b, k, cr, cg, cb] = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const y = YEAR[i]!;
    const v = w[NAMES[i]!];
    const ks = v * y.share;
    r += ks * y.tint[0];
    g += ks * y.tint[1];
    b += ks * y.tint[2];
    k += ks;
    cr += v * y.canopy[0];
    cg += v * y.canopy[1];
    cb += v * y.canopy[2];
  }
  const f = k > 0 ? 1 / k : 0;
  setAir(AIR_ROW.grass, r * f, g * f, b * f, k);
  setAir(AIR_ROW.canopy, cr, cg, cb, 0);
}

/** Some tree is bare or part grown: the near model then needs its twigs. */
export function twigsOn(day: number): boolean {
  const half = LEAF_YEAR.spread / 2;
  return day < LEAF_YEAR.grow[1] + half || day > LEAF_YEAR.fall[0] - half;
}

/**
 * Codes in the alpha of the baked ground (tile-view.ts): cut away, paved, living green, and the same two
 * under tree crowns, at the far ends so that no blend between neighbours passes for a crown.
 */
export const GROUND_CODE = { water: 0, avenue: 180, paved: 205, green: 230, canopy: 255 } as const;

const f = (v: number): string => v.toFixed(3);
const vec = (c: readonly number[]): string => `vec3(${c.map(f).join(', ')})`;
const args = (c: readonly number[]): string => c.map(f).join(', ');

/** Needs `airSky` and `airWay` (lit materials with fog). */
export const WEATHER_GLSL = /* glsl */ `
#ifndef PRAHA_WEATHER
#define PRAHA_WEATHER
${AIR_DECL}
float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** Snow lies in patches first and closes over them. */
float wSnow(vec2 p, float cover) {
  float n = 0.55 * (0.6 * wNoise(p * 0.13) + 0.4 * wNoise(p * 0.9));
  return smoothstep(n, n + 0.45, cover);
}
float wPuddle(vec2 p) {
  float full = 1.04 - 0.5 * uAir[12].y;
  return uAir[12].y <= 0.0 ? 0.0 : smoothstep(full, full + 0.08, 0.6 * wNoise(p * 0.11) + 0.4 * wNoise(p * 0.47));
}
float wMirror = 0.0; // how much of the sky this pixel mirrors
/** Ground or street in the weather. c: dry colour, p: metres, up: normal, green: 1 lawn … 0 paved, road: carriageway. */
vec3 wGround(vec3 c, vec2 p, float up, float green, float road) {
  float wet = uAir[12].x;
  if (wet > 0.0) {
    float level = smoothstep(0.985, 0.998, up);
    float pud = wPuddle(p) * level * (1.0 - green);
    c *= 1.0 - wet * mix(mix(${f(WET.paving)}, ${f(WET.asphalt)}, road), ${f(WET.grass)}, green);
    c *= 1.0 - 0.35 * pud;
    wMirror = max(wet * ${f(WET.mirror)} * (1.0 - green) * level, pud * ${f(WET.puddle)});
  }
  float lies = mix(uAir[12].z * mix(0.62, 1.0, green), uAir[13].x, road);
  if (lies > 0.0) {
    float s = wSnow(p, lies) * smoothstep(0.45, 0.75, up);
    // driven and walked over: greyer on streets than on lawns
    c = mix(c, ${vec(SNOW.colour)} * mix(0.78, 1.0, green), 0.96 * s);
    wMirror *= 1.0 - s;
  }
  // black ice: a thin gloss on what is not under snow
  wMirror = max(wMirror, uAir[13].y * 0.4 * (1.0 - green) * (1.0 - lies));
  return c;
}
#endif
`;

/** After the lights: the sky in wet ground (skipped when dry). */
export const WET_MIRROR = /* glsl */ `
#ifdef USE_FOG
if (wMirror > 0.004) {
  vec3 wd = normalize(airWay());
  float wf = 1.0 + wd.y; // 1 - cos
  wf = 0.05 + 0.95 * wf * wf * wf;
  airAdd += airSky(vec3(wd.x, abs(wd.y), wd.z)) * wf * wMirror;
}
#endif`;

/** The year of one broadleaf tree (vertex stage). */
export const LEAF_GLSL = /* glsl */ `
uniform float uLeafDay;
/** x leaves on the tree, y fresh spring green, z autumn colour, w blossom (0 - 1); rnd: the tree's own number. */
vec4 leafYear(float rnd) {
  float d = uLeafDay + (fract(rnd * 7.31) - 0.5) * ${f(LEAF_YEAR.spread)};
  return vec4(
    smoothstep(${args(LEAF_YEAR.grow)}, d) * (1.0 - smoothstep(${args(LEAF_YEAR.fall)}, d)),
    1.0 - smoothstep(${args(LEAF_YEAR.fresh)}, d),
    smoothstep(${args(LEAF_YEAR.turn)}, d),
    smoothstep(${args(LEAF_YEAR.blossom.slice(0, 2))}, d) * (1.0 - smoothstep(${args(LEAF_YEAR.blossom.slice(2))}, d)));
}
`;
