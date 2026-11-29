// Materials: Lambert (cheap on integrated GPUs, keeps fog and shadows) with small shader injections.
import * as THREE from 'three';
import { FACADE_FRAGMENT_DECL, FACADE_VERTEX_DECL, FACADE_VERTEX_MAIN } from './buildings/facade-shader';

export const RECORD_WIDTH = 256; // texels per row of a building record texture
export const TEXELS_PER_BUILDING = 10; // [wall rgb + flags], [roof rgb + lens value], 8 × facade record

/** Uniforms shared by every building material (lens mode, palette, night, detail level). */
export const shared = {
  uLens: { value: 0 },
  uLensPalette: { value: null as THREE.Texture | null },
  uNight: { value: 0 }, // 0 day … 1 night (window lights)
  uDetail: { value: 1 }, // facade detail: 0 low, 1 medium, 2 high (graphics tier)
  uFacade: { value: 1 }, // 0 = facade shading off (profiling override ?facade=0)
};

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

export function buildingMaterial(records: THREE.DataTexture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uRecords = { value: records };
  m.onBeforeCompile = (s) => {
    s.uniforms.uRecords = uRecords;
    s.uniforms.uLens = shared.uLens;
    s.uniforms.uLensPalette = shared.uLensPalette;
    s.uniforms.uNight = shared.uNight;
    s.uniforms.uDetail = shared.uDetail;
    s.uniforms.uFacade = shared.uFacade;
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
varying vec3 vBColor;
varying float vSel;
${FACADE_VERTEX_DECL}
${SRGB}
ivec2 recordTexel(int t) { return ivec2(t % ${RECORD_WIDTH}, t / ${RECORD_WIDTH}); }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
int bi = int(aBuilding + 0.5);
vec4 wallRec = texelFetch(uRecords, recordTexel(${TEXELS_PER_BUILDING} * bi), 0);
vec4 roofRec = texelFetch(uRecords, recordTexel(${TEXELS_PER_BUILDING} * bi + 1), 0);
int kind = int(aKind + 0.5);
vec3 base = (kind == 1 || kind == 3) ? roofRec.rgb : wallRec.rgb;
${FACADE_VERTEX_MAIN(TEXELS_PER_BUILDING)}
// soft ground contact: walls darken towards their foot
float ao = (kind == 0 || kind == 2) ? mix(0.72, 1.0, smoothstep(0.0, 7.0, aFacade.y)) : 1.0;
vBColor = srgb2lin(base) * ao;
vSel = mod(floor(wallRec.a * 255.0 + 0.5), 2.0);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBColor;
varying float vSel;
${FACADE_FRAGMENT_DECL}`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec3 facadeGlow;\nvec4 diffuseColor = vec4( facadeShade(vBColor, facadeGlow), opacity );',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vSel * vec3(0.55, 0.32, 0.02) + facadeGlow;`,
      );
  };
  m.customProgramCacheKey = () => 'praha-building-v3';
  return m;
}

/** Vertex-coloured lines (sRGB bytes). Ground roads don't write depth and sit on the terrain via offset. */
export function lineMaterial(ground: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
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
  };
  m.customProgramCacheKey = () => 'praha-line-v1';
  return m;
}

export function waterMaterial(): THREE.MeshPhongMaterial {
  return new THREE.MeshPhongMaterial({ color: 0x3f5c66, specular: 0x8899aa, shininess: 90 });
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
