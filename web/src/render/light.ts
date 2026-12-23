// How bright the picture is, and the city's own light at night.
//
// Exposure: the eye (or a camera) opens up when the sun is low. Prague's December noon sun stands only
// 16° high and lights the ground a third as strongly as in June, yet the streets do not look like dusk.
//
// Street light: a warm, uneven glow on paved ground and on the foot of the street walls, from dusk on
// and only where the power is on. The lamps themselves are not placed (no lamp data is used).
import * as THREE from 'three';

/** Tone-mapping exposure for a sun altitude (degrees): 1.1 high in summer, up to 1.9 near the horizon. */
export function exposureAt(altitudeDeg: number): number {
  const day = THREE.MathUtils.clamp((altitudeDeg + 6) / 18, 0, 1);
  const low = 1 - THREE.MathUtils.clamp(altitudeDeg / 45, 0, 1);
  return 1.1 + 0.8 * Math.pow(low, 1.3) * day;
}

/**
 * Our tone mapping: colours pass unchanged up to 0.76, and brighter ones roll off to white, losing some
 * saturation. three's NeutralToneMapping has the same shoulder but first takes up to 0.04 off every
 * channel, for the reflection glossy materials add. Nothing here is glossy, so that turned grey asphalt
 * navy and shaded walls black (until 2026-12-23).
 */
const TONE_MAPPING = /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  // the city's plaster and tile colours a little stronger than flat diffuse light leaves them
  color = max( mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.24 ), 0.0 );
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < 0.76 ) return color;
  float d = 0.24;
  float top = 1.0 - d * d / ( peak + d - 0.76 );
  color *= top / peak;
  float g = 1.0 - 1.0 / ( 0.15 * ( peak - top ) + 1.0 );
  return mix( color, vec3( top ), g );
}`;
const STOCK = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

/** Put our curve in three's slot for one; false if three no longer has the slot (then: Neutral). */
export function installToneMapping(): boolean {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (chunk.includes(STOCK)) THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(STOCK, TONE_MAPPING);
  return THREE.ShaderChunk.tonemapping_pars_fragment.includes(TONE_MAPPING);
}

/**
 * How much stronger the colours of buildings are than their records (user 2026-12-23: "slightly more
 * vibrant", without touching trees, grass, roads or vehicles). Greys stay grey; roofs gain a little more
 * than walls, as Prague's red tiles stand out most.
 */
export const VIVID = { wall: 1.3, roof: 1.38 } as const;

/** `buildingColour(linear rgb, strength)`: more saturation at the same brightness. Colours that are strong
 * already (saturation over 0.75) gain less and less, so a brick red never turns signal red. */
export const VIVID_GLSL = /* glsl */ `
vec3 buildingColour(vec3 c, float k) {
  float hi = max(c.r, max(c.g, c.b));
  float sat = hi > 0.0 ? 1.0 - min(c.r, min(c.g, c.b)) / hi : 0.0;
  float kk = 1.0 + (k - 1.0) * (1.0 - smoothstep(0.75, 0.95, sat));
  return max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, kk), 0.0);
}
`;

/** The same on the CPU, for the landmark models' vertex colours. */
export function vivid(c: readonly [number, number, number], k: number): [number, number, number] {
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const hi = Math.max(...c);
  const t = Math.min(Math.max(((hi > 0 ? 1 - Math.min(...c) / hi : 0) - 0.75) / 0.2, 0), 1);
  const kk = 1 + (k - 1) * (1 - t * t * (3 - 2 * t));
  const f = (v: number): number => Math.max(l + (v - l) * kk, 0);
  return [f(c[0]), f(c[1]), f(c[2])];
}

/** Colour of the street lighting (linear). */
const LAMP = 'vec3(1.0, 0.70, 0.40)';

/** Needs `uNight` and `uOutage[MAX_OUTAGES]`; `p` in scene metres (x, z). */
export const STREET_LIGHT_GLSL = /* glsl */ `
float lampPower(vec2 p) {
  float on = 1.0;
  for (int i = 0; i < MAX_OUTAGES; i++)
    on *= 1.0 - uOutage[i].w * (1.0 - smoothstep(uOutage[i].z - 12.0, uOutage[i].z + 12.0, distance(p, uOutage[i].xy)));
  return on;
}
// light on paved ground: pools about 25 m apart
vec3 lampGround(vec3 albedo, vec2 p) {
  float a = sin(p.x * 0.231 + p.y * 0.097) * sin(p.y * 0.243 - p.x * 0.088);
  a *= 0.6 + 0.4 * sin(p.x * 0.071 - p.y * 0.053);
  float paved = 1.0 - smoothstep(0.02, 0.09, max(albedo.g - max(albedo.r, albedo.b), 0.0) / max(albedo.g, 0.01));
  return albedo * ${LAMP} * (0.62 + 0.2 * a) * uNight * lampPower(p) * paved;
}
`;

/** Light of the street lamps on a wall `y` metres above its foot (0 – 1, times the albedo). */
export const WALL_LIGHT_GLSL = /* glsl */ `
vec3 lampWall(vec3 albedo, float y, float share) {
  return albedo * ${LAMP} * (0.05 + 0.5 * exp(-max(y, 0.0) / 6.5)) * share;
}
`;
