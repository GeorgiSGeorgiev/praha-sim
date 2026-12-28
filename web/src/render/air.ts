// The air between the camera and the city, the same in every material: haze in the colour of the sky
// behind it (glowing towards the sun), low morning mist, the picture's grade and the glints of the sun.
//
// All of it reads one block of numbers, `AIR`, which render/sky.ts fills every frame. The block is a
// Float32Array on purpose: three copies a material's uniforms when it builds its program but passes a
// typed array on by reference, so every material (ours, three's own, late ones) sees the same numbers.
//
// The haze is mixed in linear light before tone mapping. Three's own fog came after it, as one flat colour.
import * as THREE from 'three';
import { GLINT, MIST, PICTURE } from './light-config';

const ROWS = 16;
export const AIR = new Float32Array(ROWS * 4);

/** Row of `AIR` per value (each a vec4): the shader below names what is in x, y, z and w. */
export const AIR_ROW = {
  sun: 0, // direction to the sun; seconds for the river's ripples
  zenith: 1, // sky overhead; softness of far shadow edges
  horizon: 2, // sky at the horizon away from the sun; haze per metre
  glow: 3, // ... and what is added to it under the sun; haze switch
  halo: 4, // light round the sun
  mist: 5, // colour of the low mist; its density
  range: 6, // where the edge of the map dissolves (from, to); glint switch; turn of the shadows' taps in this picture (0: steady.ts is off)
  grade: 7, // highlight tint − 1; saturation − 1
  shade: 8, // shadow tint − 1; contrast
  glint: 9, // the sun's light for reflections
  side: 11, // towards the sun on the map (x, z), how much windows mirror their side of the sky; reach of the shadows' tap in this picture
  // what lies on the city and the day of the year on the ground (weather-look.ts)
  wet: 12, // wetness, puddles, snow on the ground, on roofs
  street: 13, // snow on carriageways, ice, rainfall, cloud cover
  grass: 14, // tint of living grass; its share
  canopy: 15, // colour of far tree canopies
  lit: 10, // light on flat ground for unlit things (markings, sprites); 1 / exposure
} as const;

export const airUniform = { value: AIR };

/** The uniform block; harmless when a material has no `uAir` (all zeros: no grade, no haze). */
export const AIR_DECL = /* glsl */ `
#ifndef PRAHA_AIR
#define PRAHA_AIR
uniform vec4 uAir[${ROWS}];
#endif
`;

/** `airSky(direction)`: the sky without the sun's disc, in linear light before exposure. Every vertex of the
 * city asks for it (haze is the sky behind, and changes slowly over a triangle): no branch, exp or pow. */
export const AIR_SKY = /* glsl */ `
#ifndef PRAHA_SKY
#define PRAHA_SKY
float airSide(vec2 xz) { // 0 away from the sun … 1 under it
  float az = 0.5 + 0.5 * dot(xz, uAir[11].xy) * inversesqrt(max(dot(xz, xz), 1e-6));
  az *= az;
  return az * az;
}
vec3 airSky(vec3 d) {
  float h = max(d.y, 0.015); // (below the horizon: as just above it, so the map's edge meets the sky)
  // (not divided by the length: only near the zenith, where the glow has gone, does it differ from 1)
  float az = 0.5 + 0.5 * dot(d.xz, uAir[11].xy);
  az *= az;
  vec3 c = uAir[2].rgb + uAir[3].rgb * (az * az / (1.0 + h * (4.2 + 8.8 * h)));
  c = mix(c, uAir[1].rgb, sqrt(h) * (0.72 + 0.28 * h));
  float m = max(dot(d, uAir[0].xyz), 0.0);
  m *= m;
  m *= m;
  float m16 = m * m;
  m16 *= m16;
  return c + uAir[4].rgb * (0.09 * m + 0.5 * m16 * m16);
}
#endif
`;

/**
 * Vertex stage: haze between the camera and a point `w` from it (scene axes), as the light it adds (rgb) and
 * what is left of the surface (a). The city's triangles are small against the distances haze needs, so it is
 * worked out per vertex; a pixel only multiplies and adds. Surfaces of huge triangles (river, the ground
 * beyond the map) set the define HAZE_PIXEL and work it out per pixel.
 */
const HAZE_AT = /* glsl */ `
vec4 airHazeAt(vec3 w) {
  float d2 = max(dot(w, w), 1e-4);
  float k = inversesqrt(d2);
  float d = d2 * k;
  float y = cameraPosition.y + w.y;
  float high = max(0.5 * (cameraPosition.y + y) - 230.0, 0.0);
  float clear = exp(-d * uAir[2].w / (1.0 + 0.0015 * high)) * (1.0 - smoothstep(uAir[6].x, uAir[6].y, d));
  vec4 haze = vec4(airSky(w * k) * (1.0 - clear), clear);
  if (uAir[5].w > 0.0) {
    float path = min(d, ${(3 * MIST.thickness).toFixed(1)} / max(abs(w.y * k), 0.02));
    float low = exp(-max(y - ${MIST.base.toFixed(1)}, 0.0) / ${MIST.thickness.toFixed(1)});
    float m = exp(-path * uAir[5].w * low);
    haze.rgb += uAir[5].rgb * (1.0 - m) * clear;
    haze.a *= m;
  }
  return haze;
}
`;

const HAZE = /* glsl */ `
vec3 airGlint = vec3(0.0); // light of the sun mirrored towards the camera ...
vec3 airAdd = vec3(0.0); // ... and other light a surface sends
float airSunLit = 1.0; // the sun's shadow here (materials.ts, shadow cascades)
/** Camera to here in scene axes, from three's own view position (lit materials only). */
#define airWay() ( ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz )
/** How exactly a mirror with normal n (view space) throws the sun at the camera, 0 - 1. */
float airMirror(vec3 way, vec3 n) {
  return max(dot(reflect(normalize(way), (vec4(n, 0.0) * viewMatrix).xyz), uAir[0].xyz), 0.0);
}
`;

/**
 * Our tone mapping: colours a little stronger than flat diffuse light leaves them, a touch of contrast,
 * the grade (warm highlights, cool shadows), and brights that roll off to white instead of clipping.
 */
const TONE_MAPPING = /* glsl */ `${AIR_DECL}
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  float lum = max( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0001 );
  color = max( mix( vec3( lum ), color, ${PICTURE.saturation.toFixed(3)} * ( 1.0 + uAir[7].w ) ), 0.0 );
  // brights a little up, darks a little down, never under 0.9 of themselves
  color *= ( ${(1 - 2 * PICTURE.contrast).toFixed(3)} + ${(3.2 * PICTURE.contrast).toFixed(3)} * lum / ( lum + 0.18 ) ) * ( 1.0 + 1.5 * uAir[8].w * ( lum - 0.3 ) );
  color *= 1.0 + mix( uAir[8].rgb, uAir[7].rgb, smoothstep( 0.04, 0.55, lum ) );
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < ${PICTURE.shoulder.toFixed(2)} ) return color;
  float d = 1.0 - ${PICTURE.shoulder.toFixed(2)};
  float top = 1.0 - d * d / ( peak + d - ${PICTURE.shoulder.toFixed(2)} );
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

/** Puts the haze into three's shared fog chunks, so terrain, buildings, cars and trees all get it. */
export function installAir(): void {
  const C = THREE.ShaderChunk;
  if (C.fog_pars_fragment.includes('vHaze')) return;
  C.fog_pars_vertex = `#ifdef USE_FOG
varying vec4 vHaze;
${AIR_DECL}${AIR_SKY}${HAZE_AT}
#endif`;
  C.fog_vertex = '#ifdef USE_FOG\nvHaze = airHazeAt((vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz);\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG
varying vec4 vHaze;
${AIR_DECL}${AIR_SKY}${HAZE}
#ifdef HAZE_PIXEL
${HAZE_AT}
#endif
#endif`;
  // lit materials: glints and haze in linear light, then tone mapping
  C.tonemapping_fragment = `#if defined( USE_FOG ) && defined( PRAHA_SKY )
#ifdef HAZE_PIXEL
vec4 haze = airHazeAt( airWay() );
#else
vec4 haze = vHaze;
#endif
gl_FragColor.rgb = ( gl_FragColor.rgb + airGlint * airSunLit + airAdd ) * haze.a + haze.rgb;
#define AIR_DONE
#endif
${C.tonemapping_fragment}`;
  // our small unlit shaders (markings, floodwater) write screen colours: dim them with the day first
  C.fog_fragment = `#if defined( USE_FOG ) && ! defined( AIR_DONE )
gl_FragColor.rgb = pow( gl_FragColor.rgb, vec3( 2.2 ) ) * uAir[10].rgb * uAir[10].w * vHaze.a + vHaze.rgb;
#if defined( TONE_MAPPING )
gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif
gl_FragColor.rgb = pow( gl_FragColor.rgb, vec3( 1.0 / 2.2 ) );
#endif`;
  const U = THREE.UniformsLib.fog as Record<string, THREE.IUniform>;
  U.uAir = airUniform;
  for (const lib of Object.values(THREE.ShaderLib)) lib.uniforms.uAir = airUniform;
}
installAir();

/** Glint of the low sun on paving, and more on steel rails (vertex colour of ribbon-details.ts STEEL). */
export const STREET_GLINT = /* glsl */ `
#ifdef USE_FOG
if (uAir[6].z > 0.0) {
  float gm = airMirror(airWay(), normalize(vNormal));
  float steel = step(0.006, vColor.b - vColor.r) * step(vColor.b - vColor.r, 0.03) * step(0.19, vColor.r) * step(vColor.r, 0.25);
  gm *= gm; gm *= gm;
  airGlint = uAir[9].rgb * uAir[6].z * (gm * gm * ${GLINT.paving.toFixed(3)} + steel * gm * gm * ${GLINT.rails.toFixed(3)});
}
#endif`;

/** The river: the sky mirrored in slow ripples, and the sun's path on it. */
export const RIVER_GLINT = /* glsl */ `
#ifdef USE_FOG
{
  vec3 wv = airWay();
  float wd = length(wv);
  vec3 dir = wv / max(wd, 1e-3);
  vec2 wp = cameraPosition.xz + wv.xz;
  float t = uAir[0].w;
  // ripples flatten with distance, so they never shimmer
  float calm = 1.0 / (1.0 + wd / 260.0);
  vec2 rip = vec2(sin(wp.x * 0.83 + wp.y * 0.31 + t * 0.9) + sin(wp.x * 0.37 - wp.y * 0.71 - t * 0.7),
                  sin(wp.y * 0.91 - wp.x * 0.27 + t * 0.8) + sin(wp.y * 0.43 + wp.x * 0.66 - t * 0.6)) * calm;
  // broken up by slow gusts, so the pattern never lines up
  rip *= 0.55 + 0.45 * sin(wp.x * 0.047 + 1.7 * sin(wp.y * 0.031 + t * 0.05)) * sin(wp.y * 0.053 - 1.3 * sin(wp.x * 0.023));
  vec3 n = normalize(vec3(rip.x * 0.035, 1.0, rip.y * 0.035));
  vec3 r = reflect(dir, n);
  r.y = abs(r.y);
  float f = 1.0 - max(-dot(dir, n), 0.0);
  f = 0.12 + 0.88 * f * f * f;
  // the mirror takes the place of the water's own colour: never more of it than the light shows (at night
  // green and blue would fall under zero and leave a red river)
  vec3 own = min(diffuseColor.rgb * 0.6, (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * 0.6);
  airAdd = (airSky(r) - own) * f * ${GLINT.riverSky.toFixed(2)};
  // the sun's path: long towards the sun, narrow across it
  vec3 s = uAir[0].xyz;
  float across = dot(r.xz, vec2(-s.z, s.x)) / max(length(s.xz), 1e-3);
  float path = exp(-across * across * 90.0) * smoothstep(0.0, 0.35, dot(normalize(r.xz + 1e-5), normalize(s.xz + 1e-5)));
  path *= exp(-abs(r.y - s.y) * 4.5) * (0.65 + 0.35 * rip.x * rip.y);
  airGlint = uAir[9].rgb * uAir[6].z * path * ${GLINT.river.toFixed(2)};
}
#endif`;

/** Vertex stage of a facade: the colour (brightness 1) of the side of the sky its windows mirror. */
export const GLASS_VERTEX = /* glsl */ `
vec3 airGlassTint(vec3 wp, vec3 n) {
  vec3 r = reflect(normalize(wp - cameraPosition), n);
  vec3 s = uAir[2].rgb + uAir[3].rgb * airSide(r.xz);
  s /= max(dot(s, vec3(0.2126, 0.7152, 0.0722)), 1e-3);
  return mix(vec3(0.85, 1.02, 1.21), s, 0.7);
}
`;

/** Fragment stage: the low sun flares in the windows. */
export const GLASS_GLSL = /* glsl */ `
varying vec3 vGlass;
// panes never stand quite alike: each window (seed 0 - 1) catches the sun a little earlier or later
void airFlare(float share, float seed) {
#ifdef USE_FOG
  if (uAir[6].z * share > 0.0)
    airGlint += uAir[9].rgb * uAir[6].z * share * ${GLINT.windows.toFixed(2)} * pow(airMirror(airWay(), normalize(vNormal)), 14.0 + 30.0 * seed);
#endif
}
`;

/** Pack three numbers and a fourth into a row. */
export function setAir(row: number, r: number, g: number, b: number, w: number): void {
  AIR[4 * row] = r;
  AIR[4 * row + 1] = g;
  AIR[4 * row + 2] = b;
  AIR[4 * row + 3] = w;
}

export const GRADE_TINT = {
  highlights: PICTURE.highlights.map((v) => v - 1) as [number, number, number],
  shadows: PICTURE.shadows.map((v) => v - 1) as [number, number, number],
};
