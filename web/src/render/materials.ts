// Materials: Lambert (cheap on integrated GPUs, keeps fog and shadows) with small shader injections.
import * as THREE from 'three';
import { FIELD, FIELD_DECL } from './field-lens';
import { GARAGE_DECL, GARAGE_UNIFORMS, garageDiscard } from './tiles/garage-ramps';
import {
  FACADE_FRAGMENT_DECL,
  FACADE_VERTEX_DECL,
  FACADE_VERTEX_MAIN,
  KIT_VERTEX_MAIN,
  SIGN_COLOR,
} from './buildings/facade-shader';
import { FADE_NOISE_GLSL } from './fade';
import { AIR_DECL, AIR_SKY, GLASS_GLSL, GLASS_VERTEX, RIVER_GLINT, STREET_GLINT } from './air';
import { SOFT_SHADOW } from './light-config';
import { WEATHER_GLSL, WET_MIRROR } from './weather-look';
import { WET } from './weather-config';
import { STREET_LIGHT_GLSL, WALL_LIGHT_GLSL, VIVID, VIVID_GLSL } from './light';

export const RECORD_WIDTH = 256; // texels per row of a building record texture
export const TEXELS_PER_BUILDING = 10; // [wall rgb + flags], [roof rgb + lens value], 8 × facade record

/** Power outages drawn at a time (fx/power.ts). */
export const MAX_OUTAGES = 4;

/** Uniforms shared by every building material (lens mode, palette, night, detail level). */
export const shared = {
  uLens: { value: 0 },
  uLensPalette: { value: null as THREE.Texture | null },
  uNight: { value: 0 }, // 0 day … 1 night (window lights)
  uOutage: { value: Array.from({ length: MAX_OUTAGES }, () => new THREE.Vector4()) }, // x, z, radius, dark 0–1
  uDetail: { value: 1 }, // facade detail: 0 low, 1 medium, 2 high (graphics tier)
  uFacade: { value: 1 }, // 0 = facade shading off (profiling override ?facade=0)
  uKitRadius: { value: new THREE.Vector3() }, // LOD0 kit radius per band (far, mid, near), metres
  uSnow: { value: 0 }, // 0 … 1 snow cover on up-facing surfaces (winter with snow)
};

/**
 * The x-ray (underground) view: 1 while it is on. The terrain and water then turn into a fine screen
 * (every other pixel discarded, no blending or sorting) and the tubes and underground vehicles are
 * depth tested: they show through the ground, under the streets, and stay hidden behind buildings.
 * Before 2026-12-03 they were drawn over everything, so the metro looked as if it ran on the roofs
 * (user item 10).
 */
export const XRAY = { value: 0 };
export const XRAY_DECL = /* glsl */ `uniform float uXray;`;
export const XRAY_DISCARD = /* glsl */ `if (uXray > 0.5 && mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) < 0.5) discard;`;

/** Snow on a surface by its upward normal (linear colour): roofs and ledges, not walls. */
export const SNOW_GLSL = /* glsl */ `
vec3 snowCover(vec3 c, float up, float snow) {
  return mix(c, vec3(0.78, 0.8, 0.84), snow * 0.92 * smoothstep(0.3, 0.72, up));
}
`;

let detailOverride: number | null = null;

/** Profiling override: ?facade=0 turns the facade shader off, 1/2 force a detail level. */
export function facadeOverride(level: number): void {
  detailOverride = level;
  shared.uFacade.value = level > 0 ? 1 : 0;
}

export function detailLevel(tierLevel: number): number {
  return detailOverride !== null && detailOverride > 0 ? detailOverride - 1 : tierLevel;
}

const SRGB = 'vec3 srgb2lin(vec3 c) { return pow(c, vec3(2.2)); }';

/**
 * Shadows fade out towards the edge of the shadow map (directional lights only), so neither the
 * square of the shadow frustum nor shadows of casters entering it pop in when the camera moves.
 * Patched once into three's shared chunk, so terrain, roads and buildings all get it.
 */
function patchShadowEdges(): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes('shadowEdgeFade')) return;
  const cut = chunk.indexOf('getPointShadow');
  const head = cut > 0 ? chunk.slice(0, cut) : chunk;
  const tail = cut > 0 ? chunk.slice(cut) : '';
  const fade =
    'float shadowEdgeFade( vec4 c ) { vec2 e = min( c.xy, 1.0 - c.xy ); return smoothstep( 0.0, 0.15, min( e.x, e.y ) ); }\n';
  const patched = head.replaceAll(
    'return mix( 1.0, shadow, shadowIntensity );',
    'return mix( 1.0, shadow, shadowIntensity * shadowEdgeFade( shadowCoord ) );',
  );
  if (patched === head) return; // three changed the chunk: keep its behaviour rather than break shaders
  THREE.ShaderChunk.shadowmap_pars_fragment = fade + patched + tail;
}
patchShadowEdges();

const NEAR_R = SOFT_SHADOW.near.toFixed(2);
/** Five taps on three's Vogel disk, turned per pixel by one rotation (a, b) instead of five. */
const DISK = Array.from({ length: 5 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 5);
  const th = i * 2.399963229728653;
  const [u, v] = [(r * Math.cos(th)).toFixed(4), (r * Math.sin(th)).toFixed(4)];
  return `textureLod( map, vec3( c.xy + a * ${u} + b * ${v}, c.z ), 0.0 )`;
}).join(' + ');
const FAR_R = SOFT_SHADOW.far.toFixed(2);
/**
 * The sun's own map: five taps as three does it. At a low sun (uAir[1].w) a second look with a wider disk
 * sees only casters farther than SOFT_SHADOW.from metres up the ray (uAir[3].w, in depth units) and
 * softens the edges of their shadows: a kerb stays crisp, the shadow of a roof across the square does not.
 * textureLod, not texture: with gradients inside, D3D would run the branch for every pixel all day (5 ms).
 */
const SUN_SHADOW_GLSL = /* glsl */ `
${AIR_DECL}
float sunShadow( sampler2DShadow map, vec2 size, float bias, vec4 coord, float fade ) {
  vec3 c = coord.xyz / coord.w;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  const float toSun = 1.0;
  #else
  const float toSun = -1.0;
  #endif
  c.z -= toSun * bias;
  if ( c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0 ) return 1.0;
  vec2 t = 1.0 / size;
  float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
  vec2 a = vec2( cos( phi ), sin( phi ) ) * t * ${NEAR_R};
  vec2 b = vec2( a.y, -a.x ) * size.yx * t; // the same a quarter turn on
  float s = ( ${DISK} ) * 0.2;
  float soft = uAir[1].w;
  if ( soft > 0.0 ) {
    vec3 e = vec3( t * ${FAR_R}, c.z + toSun * uAir[3].w );
    // four fixed taps whose filtered footprints touch: smooth, where a noisy disk drew dots on walls
    float far = 0.25 * ( textureLod( map, vec3( c.xy + e.xy, e.z ), 0.0 ) + textureLod( map, vec3( c.xy - e.xy, e.z ), 0.0 ) +
      textureLod( map, vec3( c.x + e.x, c.y - e.y, e.z ), 0.0 ) + textureLod( map, vec3( c.x - e.x, c.y + e.y, e.z ), 0.0 ) );
    s = mix( s, far, soft * smoothstep( 0.0, 0.35, 4.0 * far * ( 1.0 - far ) ) );
  }
  return mix( 1.0, s, fade );
}`;

/**
 * Two shadow cascades (render/shadows.ts): the sun's own map near the view target and a wider,
 * coarser one carried by a dark copy of the sun (directional light 1, which adds no light). The sun's
 * loop iteration samples both and blends exactly: inside the near map its shadow, over the near map's
 * edge fade the far one, beyond it the far one (which fades out at its own edge). The dark light's
 * iteration skips shadow sampling. Single-map setups keep three's line.
 */
function patchShadowCascades(): void {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes('praha cascades')) return;
  const line =
    'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
  if (!chunk.includes(line) || !THREE.ShaderChunk.shadowmap_pars_fragment.includes('shadowEdgeFade')) return;
  const cascade = `// praha cascades
#if NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
#if UNROLLED_LOOP_INDEX == 0
// (nothing to look up after sunset or on walls turned away from the sun: no sunlight reaches them anyway)
if ( directLight.color.g <= 0.0 || dot( geometryNormal, directLight.direction ) <= 0.0 ) {
#ifdef PRAHA_AIR
  airSunLit = 0.0;
#endif
} else if ( directLight.visible && receiveShadow ) {
  float w0 = shadowEdgeFade( vDirectionalShadowCoord[ 0 ] );
  float sh0 = w0 > 0.0 ? sunShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowBias, vDirectionalShadowCoord[ 0 ], w0 ) : 1.0;
  float sh1 = w0 < 0.999 ? farShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, vDirectionalShadowCoord[ 1 ] ) : 1.0;
  float sunLit = sh0 - ( 1.0 - w0 ) * ( 1.0 - sh1 );
  directLight.color *= sunLit;
#ifdef PRAHA_AIR
  airSunLit = sunLit;
#endif
}
#endif
#else
${line}
#endif`;
  THREE.ShaderChunk.lights_fragment_begin = chunk.replace(line, cascade);
  // the far cascade: one hardware-filtered tap (2 × 2 PCF) instead of five, it is seen from afar
  THREE.ShaderChunk.shadowmap_pars_fragment += `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
${SUN_SHADOW_GLSL}
float farShadow( sampler2DShadow shadowMap, float shadowIntensity, float shadowBias, vec4 shadowCoord ) {
  shadowCoord.xyz /= shadowCoord.w;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  shadowCoord.z -= shadowBias;
  #else
  shadowCoord.z += shadowBias;
  #endif
  if ( shadowCoord.x < 0.0 || shadowCoord.x > 1.0 || shadowCoord.y < 0.0 || shadowCoord.y > 1.0 || shadowCoord.z > 1.0 ) return 1.0;
  return mix( 1.0, textureLod( shadowMap, shadowCoord.xyz, 0.0 ), shadowIntensity * shadowEdgeFade( shadowCoord ) );
}
#endif
`;
}
patchShadowCascades();

/**
 * Building material for one tile's record texture. `kit` makes the LOD0 kit variant: each kit band
 * dissolves in (ordered dither) over the outer part of its radius, so pieces never pop. Only that
 * variant has a `discard`, so the walls keep early depth testing.
 */
export function buildingMaterial(records: THREE.DataTexture, kit = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uRecords = { value: records };
  m.defines = kit ? { MAX_OUTAGES, KIT_FADE: '' } : { MAX_OUTAGES };
  m.onBeforeCompile = (s) => {
    s.uniforms.uKitRadius = shared.uKitRadius;
    s.uniforms.uRecords = uRecords;
    s.uniforms.uLens = shared.uLens;
    s.uniforms.uLensPalette = shared.uLensPalette;
    Object.assign(s.uniforms, FIELD);
    s.uniforms.uNight = shared.uNight;
    s.uniforms.uOutage = shared.uOutage;
    s.uniforms.uDetail = shared.uDetail;
    s.uniforms.uFacade = shared.uFacade;
    s.uniforms.uSnow = shared.uSnow;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aBuilding;
attribute float aKind;
attribute vec2 aFacade;
uniform sampler2D uRecords;
uniform sampler2D uLensPalette;
uniform float uLens;
${FIELD_DECL}
uniform vec3 uKitRadius;
varying vec3 vBColor;
varying float vSel;
varying float vDmg;
varying float vKitFade;
varying float vUp;
${AIR_DECL}
${AIR_SKY}
${GLASS_VERTEX}
${FACADE_VERTEX_DECL}
${SRGB}
${SIGN_COLOR}
${VIVID_GLSL}
ivec2 recordTexel(int t) { return ivec2(t % ${RECORD_WIDTH}, t / ${RECORD_WIDTH}); }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
int bi = int(aBuilding + 0.5);
vec4 wallRec = texelFetch(uRecords, recordTexel(${TEXELS_PER_BUILDING} * bi), 0);
vec4 roofRec = texelFetch(uRecords, recordTexel(${TEXELS_PER_BUILDING} * bi + 1), 0);
int kindRaw = int(aKind + 0.5);
int kind = kindRaw - (kindRaw / 16) * 16; // kits carry their band in kind + 16 · band
vec3 base = (kind == 1 || kind == 3) ? roofRec.rgb : wallRec.rgb;
${FACADE_VERTEX_MAIN(TEXELS_PER_BUILDING)}
${KIT_VERTEX_MAIN}
#ifdef KIT_FADE
int kitBand = kindRaw / 16;
float kitR = kitBand == 0 ? uKitRadius.x : kitBand == 1 ? uKitRadius.y : uKitRadius.z;
vKitFade = 1.0 - smoothstep(0.72 * kitR, 0.97 * kitR, distance(facWp, cameraPosition));
#endif
if (uLens > 0.5) {
  int lv = int(roofRec.a * 255.0 + 0.5);
  base = texelFetch(uLensPalette, ivec2(lv, 0), 0).rgb;
  if (uLens > 1.5) base = pow(fieldAt(facWp.xz), vec3(1.0 / 2.2));
}
// soft ground contact: walls darken towards their foot
float ao = (kind == 0 || kind == 2) ? mix(0.84, 1.0, smoothstep(0.0, 7.0, aFacade.y)) : 1.0;
float recFlags = floor(wallRec.a * 255.0 + 0.5);
vSel = mod(recFlags, 2.0);
// fire damage (record flag bit 2, render/fx/fire-layer.ts): soot over walls, trims and roof
vDmg = mod(floor(recFlags / 2.0), 2.0);
vBColor = srgb2lin(base) * ao;
if (uLens < 0.5) {
  vBColor = buildingColour(vBColor, kind == 1 || kind == 3 || kind == 7 ? ${VIVID.roof.toFixed(2)} : ${VIVID.wall.toFixed(2)});
  vTrim = buildingColour(vTrim, ${VIVID.wall.toFixed(2)});
}
vUp = normalize(objectNormal).y;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBColor;
varying float vSel;
varying float vDmg;
varying float vKitFade;
varying float vUp;
uniform float uSnow;
${SRGB}
${SIGN_COLOR}
${SNOW_GLSL}
${WALL_LIGHT_GLSL}`,
      )
      // (after the fog and normal chunks: windows mirror the sky, render/air.ts)
      .replace(
        '#include <lights_lambert_pars_fragment>',
        `#include <lights_lambert_pars_fragment>\n${GLASS_GLSL}\n${FACADE_FRAGMENT_DECL}`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `#ifdef KIT_FADE
if (vKitFade < 0.999 && vKitFade <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
#endif
vec3 facadeGlow;
vec4 diffuseColor = vec4( facadeShade(vBColor, facadeGlow), opacity );
if (uNight > 0.0 && uLens < 0.5 && vKind != 1.0 && vKind != 3.0) {
  float lampRole = mod(floor(vEdge.x + 0.5), 8.0);
  facadeGlow += lampWall(diffuseColor.rgb, vUV.y, (lampRole == 1.0 || vKind > 3.5 ? 1.0 : 0.3) * uNight * vPower);
}
if (vDmg > 0.5) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.010, 0.009), 0.8); facadeGlow *= 0.0; }
if (uLens < 0.5) {
  diffuseColor.rgb *= 1.0 - uAir[12].x * (vUp > 0.25 ? ${WET.roofs.toFixed(2)} : ${WET.walls.toFixed(2)});
  if (uSnow > 0.0) diffuseColor.rgb = snowCover(diffuseColor.rgb, vUp, uSnow);
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vSel * vec3(0.55, 0.32, 0.02) + facadeGlow;`,
      );
  };
  m.customProgramCacheKey = () => (kit ? 'praha-kit-v8' : 'praha-building-v13');
  return m;
}

/** Street light at night on a ground, road or deck material (light.ts); `albedo` is its GLSL colour. */
export function lampLit(s: THREE.WebGLProgramParametersWithUniforms, albedo: string): void {
  s.uniforms.uNight = shared.uNight;
  s.uniforms.uOutage = shared.uOutage;
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vLampP;')
    .replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvLampP = (modelMatrix * vec4(transformed, 1.0)).xz;',
    );
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\nvarying vec2 vLampP;\nuniform float uNight;\nuniform vec4 uOutage[MAX_OUTAGES];\n${STREET_LIGHT_GLSL}`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\nif (uNight > 0.0) totalEmissiveRadiance += lampGround(${albedo}, vLampP);`,
    );
}

/** Vertex-coloured lines (sRGB bytes). Ground roads don't write depth and sit on the terrain via offset. */
export function lineMaterial(ground: boolean, cut = ground): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.defines = { MAX_OUTAGES };
  if (ground) {
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -4;
  }
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      '#include <color_vertex>',
      '#include <color_vertex>\nvColor.rgb = pow(vColor.rgb, vec3(2.2));',
    );
    lampLit(s, 'diffuseColor.rgb');
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLineUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLineUp = normalize(objectNormal).y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLineUp;')
      .replace(
        '#include <lights_lambert_pars_fragment>',
        `#include <lights_lambert_pars_fragment>\n${WEATHER_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uAir[12].x + uAir[12].z + uAir[13].x + uAir[13].y > 0.0)
  // (carriageways and track beds are dark, pavements and walls light)
  diffuseColor.rgb = wGround(diffuseColor.rgb, vLampP, vLineUp, 0.0, 1.0 - smoothstep(0.12, 0.28, diffuseColor.g));`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${ground ? STREET_GLINT : ''}\n${WET_MIRROR}`,
      );
    if (!cut) return;
    // cut open over the ramps into car parks, like the terrain (tiles/garage-ramps.ts)
    Object.assign(s.uniforms, GARAGE_UNIFORMS);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLineWp;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLineWp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLineWp;\n${GARAGE_DECL}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${garageDiscard('vLineWp')}`,
      );
  };
  m.customProgramCacheKey = () =>
    ground ? 'praha-line-ground-v5' : cut ? 'praha-line-cut-v2' : 'praha-line-v3';
  return m;
}

/** Low walls dissolve in over this band of camera distance (m): set from the tier (TileManager). */
export const WALL_BAND = { value: new THREE.Vector2(500, 750) };

/**
 * Garden and low walls: the line material with a screen-door dissolve by camera distance (visible
 * nearer than WALL_BAND.x, gone beyond .y), so they grow in as the camera comes closer instead of
 * appearing with the LOD 0 tile.
 */
export function wallMaterial(): THREE.MeshLambertMaterial {
  // (a garden or terrace wall mapped across a ramp into a car park is open there too)
  const m = lineMaterial(false, true);
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.uniforms.uWallBand = WALL_BAND;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWallDist;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWallDist = length(mvPosition.xyz);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uWallBand;\nvarying float vWallDist;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
if (${FADE_NOISE_GLSL} >= 1.0 - smoothstep(uWallBand.x, uWallBand.y, vWallDist)) discard;`,
      );
  };
  m.customProgramCacheKey = () => 'praha-wall-v4';
  return m;
}

export function waterMaterial(): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({ color: 0x3f5c66, specular: 0x1c2328, shininess: 40 });
  m.defines = { HAZE_PIXEL: '' };
  m.onBeforeCompile = (s) => {
    s.uniforms.uXray = XRAY;
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${XRAY_DECL}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
${XRAY_DISCARD}`,
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${RIVER_GLINT}`);
  };
  m.customProgramCacheKey = () => 'praha-water-v2';
  return m;
}

export function dataTexture(
  data: Uint8Array,
  w: number,
  h: number,
  format: THREE.PixelFormat,
): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, format, THREE.UnsignedByteType);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
