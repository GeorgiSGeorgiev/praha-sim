// Roof surfaces (kinds 1 and 3) for the building material: rows of tiles or slates and their patched,
// weathered tones on pitched roofs, sheets and stains on flat ones. The measured roof colour stays the
// mean of it all, and every pattern fades out before it gets smaller than a pixel.
export const ROOF_VERTEX_DECL = 'varying vec3 vRoofP;';

export const ROOF_FRAGMENT = /* glsl */ `
varying vec3 vRoofP;
float roofHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float roofNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(roofHash(i), roofHash(i + vec2(1.0, 0.0)), f.x), mix(roofHash(i + vec2(0.0, 1.0)), roofHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 roofShade(vec3 roof, float up) {
  vec3 fp = fwidth(vRoofP);
  float px = max(fp.x, max(fp.y, fp.z)); // metres per pixel
  float far = 1.0 - smoothstep(0.7, 2.2, px);
  if (far <= 0.0) return roof;
  float k = 0.0;
  if (up > 0.97) { // flat: roofing sheets, puddle stains
    k += (roofNoise(vRoofP.xz * 0.22) - 0.5) * 0.3 * far;
    float seam = abs(fract(vRoofP.x * 0.33 + 0.12 * vRoofP.z) - 0.5) / 0.33;
    k -= 0.14 * (1.0 - smoothstep(0.05, 0.05 + px, seam)) * (1.0 - smoothstep(0.1, 0.35, px));
  } else if (up > 0.25) {
    float along = vRoofP.x + vRoofP.z;
    // rows ~0.33 m apart up the slope, tiles in slightly different burns, larger patches of repair
    float run = max(sqrt(max(1.0 - up * up, 0.0)), 0.2);
    float row = vRoofP.y / (0.33 * run);
    float near = 1.0 - smoothstep(0.05, 0.14, px);
    k += (roofHash(vec2(floor(row), floor(along * 2.2 + 0.5 * mod(floor(row), 2.0)))) - 0.5) * 0.22 * near;
    k -= 0.2 * near * (1.0 - smoothstep(0.1, 0.3, fract(row)));
    k += (roofNoise(vec2(along * 0.5, vRoofP.y * 0.9)) - 0.5) * 0.24 * far;
    k += (roofNoise(vec2(along * 1.7, vRoofP.y * 2.6)) - 0.5) * 0.16 * (1.0 - smoothstep(0.25, 0.7, px));
  }
  return roof * (1.0 + k);
}
`;
