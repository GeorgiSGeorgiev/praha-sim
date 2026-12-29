// Materials: Lambert (cheap on integrated GPUs, keeps fog and shadows) with small shader injections.
import * as THREE from 'three';
import { FIELD, FIELD_DECL } from './field-lens';
import { GARAGE_DECL, GARAGE_UNIFORMS, garageDiscard } from './tiles/open-cuts';
import {
  FACADE_FRAGMENT_DECL,
  FACADE_VERTEX_DECL,
  FACADE_VERTEX_MAIN,
  KIT_VERTEX_MAIN,
  SIGN_COLOR,
} from './buildings/facade-shader';
import { FADE_NOISE_GLSL } from './fade';
import { PAVING_FN, PAVING_GLSL } from './paving';
import { AIR_DECL, AIR_SKY, GLASS_GLSL, GLASS_VERTEX, RIVER_GLINT, STREET_GLINT } from './air';
import './shadow-shader';
import { WEATHER_GLSL, WET_MIRROR } from './weather-look';
import { WET } from './weather-config';
import { STREET_LIGHT_GLSL, WALL_LIGHT_GLSL, VIVID, VIVID_GLSL } from './light';

export const RECORD_WIDTH = 256; // texels per row of a building record texture
export const TEXELS_PER_BUILDING = 10; // [wall rgb + flags], [roof rgb + lens value], 8 × facade record

/** Power outages drawn at a time (fx/power.ts). */
export const MAX_OUTAGES = 7;
/** … of which these last ones are the street lamps and windows a film crew has switched off (street/layer.ts). */
export const FILM_DARK = 3;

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
if (uNight > 0.0 && uLens < 0.5 && fKind != 1.0 && fKind != 3.0) {
  float lampRole = mod(fEdge.x, 8.0);
  facadeGlow += lampWall(diffuseColor.rgb, vUV.y, (lampRole == 1.0 || fKind > 3.5 ? 1.0 : 0.3) * uNight * vPower);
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
  m.customProgramCacheKey = () => (kit ? 'praha-kit-v9' : 'praha-building-v14');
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
        `#include <lights_lambert_pars_fragment>\n${WEATHER_GLSL}\n${PAVING_FN}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${PAVING_GLSL}
if (uAir[12].x + uAir[12].z + uAir[13].x + uAir[13].y > 0.0)
  // (carriageways and track beds are dark, pavements and walls light)
  diffuseColor.rgb = wGround(diffuseColor.rgb, vLampP, vLineUp, 0.0, 1.0 - smoothstep(0.12, 0.28, diffuseColor.g));`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>\n${ground ? STREET_GLINT : ''}\n${WET_MIRROR}`,
      );
    if (!cut) return;
    // cut open over the ramps into car parks, like the terrain (tiles/open-cuts.ts)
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
    ground ? 'praha-line-ground-v6' : cut ? 'praha-line-cut-v3' : 'praha-line-v4';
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
  m.customProgramCacheKey = () => 'praha-water-v3';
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
