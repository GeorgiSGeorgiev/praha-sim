// The small stones of Prague's pavements, the granite kerb and the asphalt, drawn by the shader near the camera.

/**
 * Joints of a pavement and of its kerb, near the camera: the small stones Prague lays, in the shades of its
 * mosaic, and long granite kerb stones. Asphalt has its repairs and lids.
 * (By vertex colour: ribbons.ts PAVING, GRANITE, ASPHALT, ASPHALT_MAJOR.)
 */
export const PAVING_GLSL = /* glsl */ `
if (distance(vColor.rgb, vec3(0.442, 0.399, 0.330)) < 0.02) diffuseColor.rgb = pavingAt(vLampP);
else if (distance(vColor.rgb, vec3(0.311, 0.307, 0.298)) < 0.012)
  diffuseColor.rgb *= 0.94 + 0.12 * wNoise(vLampP * 3.0);
else if (min(distance(vColor.rgb, vec3(0.087, 0.0915, 0.101)), distance(vColor.rgb, vec3(0.062, 0.0657, 0.0738))) < 0.005)
  diffuseColor.rgb = roadAt(vLampP, vColor.rgb);`;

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
/** Asphalt that has seen some years: paler and darker stretches, dug up places closed again, lids. Where these
 *  are is nobody's data: they only show that a street is not new. */
vec3 roadAt(vec2 p, vec3 base) {
  float px = fwidth(p.x) + fwidth(p.y);
  vec3 c = base * (0.93 + 0.14 * wNoise(p * 0.11));
  c *= 1.0 + 0.16 * (wHash(floor(p * 40.0)) - 0.5) * (1.0 - smoothstep(0.012, 0.05, px));
  vec2 cell = floor(p / 19.0);
  float h = wHash(cell);
  vec2 at = (cell + 0.3 + 0.4 * vec2(wHash(cell + 7.0), wHash(cell + 13.0))) * 19.0;
  float turn = 6.283 * wHash(cell + 3.0);
  vec2 d = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * (p - at);
  float near = 1.0 - smoothstep(0.08, 0.4, px);
  if (h < 0.4) {
    vec2 e = abs(d) - vec2(0.6 + 1.6 * wHash(cell + 5.0), 0.5 + 0.5 * wHash(cell + 9.0));
    float edge = max(e.x, e.y);
    float w = px + 0.01;
    c = mix(c, c * mix(0.72, 1.22, step(0.2, h)), near * (1.0 - smoothstep(-w, w, edge)));
    c *= 1.0 - 0.22 * near * (1.0 - smoothstep(0.02, 0.02 + w, abs(edge)));
  } else if (h > 0.72) {
    float far = length(d);
    float w = px + 0.005;
    float lid = 1.0 - smoothstep(0.31 - w, 0.31 + w, far);
    float ribs = 0.8 + 0.4 * step(0.5, fract(d.x * 14.0)) * step(0.5, fract(d.y * 14.0));
    c = mix(c, vec3(0.075, 0.072, 0.07) * mix(1.0, ribs, 1.0 - smoothstep(0.01, 0.04, px)), near * lid);
    c *= 1.0 - 0.5 * near * (1.0 - smoothstep(0.015, 0.015 + w, abs(far - 0.31)));
  }
  return c;
}
`;
