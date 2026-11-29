// Materials: Lambert (cheap on integrated GPUs, keeps fog and shadows) with small shader injections.
import * as THREE from 'three';

export const RECORD_WIDTH = 256; // texels per row of a building record texture
export const TEXELS_PER_BUILDING = 2; // [wall rgb + flags], [roof rgb + lens value]; M2b appends facade texels

/** Uniforms shared by every building material (lens mode, palette, time of day hooks). */
export const shared = {
  uLens: { value: 0 },
  uLensPalette: { value: null as THREE.Texture | null },
};

const SRGB = 'vec3 srgb2lin(vec3 c) { return pow(c, vec3(2.2)); }';

export function buildingMaterial(records: THREE.DataTexture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uRecords = { value: records };
  m.onBeforeCompile = (s) => {
    s.uniforms.uRecords = uRecords;
    s.uniforms.uLens = shared.uLens;
    s.uniforms.uLensPalette = shared.uLensPalette;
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
if (uLens > 0.5) {
  int v = int(roofRec.a * 255.0 + 0.5);
  base = texelFetch(uLensPalette, ivec2(v, 0), 0).rgb;
}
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
varying float vSel;`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( vBColor, opacity );',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vSel * vec3(0.55, 0.32, 0.02);`,
      );
  };
  m.customProgramCacheKey = () => 'praha-building-v1';
  return m;
}

export function groundMaterial(
  classes: THREE.DataTexture,
  palette: { value: THREE.Texture },
): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uClasses = { value: classes };
  const uSize = { value: classes.image.width };
  m.onBeforeCompile = (s) => {
    s.uniforms.uClasses = uClasses;
    s.uniforms.uClassSize = uSize;
    s.uniforms.uPalette = palette;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aGround;\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = aGround;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uClasses;
uniform sampler2D uPalette;
uniform float uClassSize;
varying vec2 vGround;
${SRGB}
vec3 classColor(ivec2 p) {
  ivec2 q = clamp(p, ivec2(0), ivec2(int(uClassSize) - 1));
  int c = int(texelFetch(uClasses, q, 0).r * 255.0 + 0.5);
  return texelFetch(uPalette, ivec2(c, 0), 0).rgb;
}`,
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `vec2 px = vGround * uClassSize - 0.5;
ivec2 i0 = ivec2(floor(px));
vec2 f = smoothstep(0.2, 0.8, fract(px));
vec3 g = mix(mix(classColor(i0), classColor(i0 + ivec2(1, 0)), f.x),
             mix(classColor(i0 + ivec2(0, 1)), classColor(i0 + ivec2(1, 1)), f.x), f.y);
vec4 diffuseColor = vec4( srgb2lin(g), opacity );`,
      );
  };
  m.customProgramCacheKey = () => 'praha-ground-v1';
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
