// The small stones of Prague's pavements and the granite kerb, drawn by the shader near the camera.

/**
 * Joints of a pavement and of its kerb, near the camera: the small stones Prague lays, in the shades of its
 * mosaic, and long granite kerb stones. (By vertex colour: ribbons.ts PAVING and GRANITE.)
 */
export const PAVING_GLSL = /* glsl */ `
if (distance(vColor.rgb, vec3(0.442, 0.399, 0.330)) < 0.02) diffuseColor.rgb = pavingAt(vLampP);
else if (distance(vColor.rgb, vec3(0.311, 0.307, 0.298)) < 0.012)
  diffuseColor.rgb *= 0.94 + 0.12 * wNoise(vLampP * 3.0);`;

/** Needs WEATHER_GLSL. */
export const PAVING_FN = /* glsl */ `
vec3 pavingAt(vec2 p) {
  float fine = fwidth(p.x) + fwidth(p.y);
  // greyer and lighter patches wherever the ground was opened and laid again
  vec3 c = mix(vec3(0.442, 0.399, 0.330), vec3(0.36, 0.355, 0.345), 0.4 + 0.45 * wNoise(floor(p / 7.0) * 3.7));
  float near = 1.0 - smoothstep(0.05, 0.14, fine);
  if (near <= 0.0) return c;
  vec2 q = p / 0.11;
  q.x += 0.5 * mod(floor(q.y), 2.0);
  vec2 e = abs(fract(q) - 0.5);
  float stone = wHash(mod(floor(q), 997.0));
  return c * mix(1.0, (0.9 + 0.2 * stone) * (1.0 - 0.25 * smoothstep(0.38, 0.47, max(e.x, e.y))), near);
}
`;
