// The colours of buildings, and the city's own light at night.
//
// Street light: a warm, uneven glow on paved ground and on the foot of the street walls, from dusk on
// and only where the power is on. It does not follow the single lamps of furniture.json (render/props/furniture.ts).
export { VIVID } from './light-config';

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
