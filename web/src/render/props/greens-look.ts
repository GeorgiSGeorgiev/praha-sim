// Shapes and materials of the low garden greens (greens.ts): one rounded bar laid along a–b for vine
// foliage, clipped hedges and flower strips; posts under the vines; a plain figure on a pedestal; and a
// fountain. Everything fades by the same dither with distance; the painted ground stays below.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FADE_NOISE_GLSL } from '../fade';
import { shared } from '../materials';
import { LEAF_GLSL, uLeafDay } from '../weather-look';

export const GREEN = { vine: 0, hedge: 1, flowers: 2, post: 3 } as const;
/** They dissolve between these distances (m). */
export const GREEN_FAR: readonly [number, number] = [320, 420];

/** Cross-section (across, up) of the bar: a clipped hedge with rounded shoulders. */
const PROFILE: readonly [number, number][] = [
  [-0.46, 0],
  [-0.5, 0.8],
  [-0.38, 1],
  [0.38, 1],
  [0.5, 0.8],
  [0.46, 0],
];
const ALONG = 4;

/** Unit bar: x 0…1 along, y 0…1 up, z -0.5…0.5 across; open below. */
export function barGeometry(along = ALONG): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const quad = (p: number[][], n: number[]): void => {
    for (const k of [0, 2, 1, 0, 3, 2]) {
      pos.push(...p[k]!);
      nor.push(...n);
    }
  };
  for (let s = 0; s < along; s++) {
    const x0 = s / along;
    const x1 = (s + 1) / along;
    for (let k = 0; k + 1 < PROFILE.length; k++) {
      const [za, ya] = PROFILE[k]!;
      const [zb, yb] = PROFILE[k + 1]!;
      const l = Math.hypot(zb - za, yb - ya);
      quad(
        [
          [x0, ya, za],
          [x1, ya, za],
          [x1, yb, zb],
          [x0, yb, zb],
        ],
        [0, (zb - za) / l, -(yb - ya) / l],
      );
    }
  }
  for (const [x, nx] of [
    [0, -1],
    [1, 1],
  ] as const)
    for (let k = 1; k + 1 < PROFILE.length; k++) {
      const t = [PROFILE[0]!, PROFILE[k]!, PROFILE[k + 1]!];
      for (const [z, y] of nx > 0 ? t : t.reverse()) {
        pos.push(x, y, z);
        nor.push(nx, 0, 0);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

const BAR_DECL = /* glsl */ `
attribute vec4 aSeg;  // a.xz, b.xz
attribute vec4 aBar;  // ground at a and b, width, height
attribute vec2 aKind; // GREEN, lift of the foot
varying vec3 vGp;
varying float vGk;
varying float vUpY;
${LEAF_GLSL}
`;
/** The bar's own frame (shared by the colour and the shadow pass). */
const BAR_FRAME = /* glsl */ `
vec2 gd = aSeg.zw - aSeg.xy;
float gl0 = max(length(gd), 0.001);
gd /= gl0;
`;
const BAR_SHAPE = /* glsl */ `
{
  vec2 gq = mix(aSeg.xy, aSeg.zw, position.x);
  float w = aBar.z;
  float h = aBar.w;
  float across = position.z;
  float up = position.y;
  if (aKind.x < 0.5) {
    // one vine on its stake: a leafy column, wide in the middle and thin at the foot and the tip, no two
    // alike; only a cane in winter
    vec2 vid = floor(aSeg.xy * 10.0 + 0.5);
    float n1 = fract(sin(dot(vid, vec2(12.9898, 78.233))) * 43758.5453);
    float n2 = fract(sin(dot(vid, vec2(39.346, 11.135))) * 24634.6345);
    float bare = mix(0.2, 1.0, leafYear(n1).x);
    float mid = sin(3.1416 * clamp(position.x, 0.04, 0.96));
    float girth = (0.55 + 0.6 * sin(3.1416 * clamp(0.18 + 0.72 * up, 0.0, 1.0))) * (0.8 + 0.4 * n2) * bare;
    gq = mix(aSeg.xy, aSeg.zw, 0.5 + (position.x - 0.5) * girth * 0.95);
    across *= girth * (0.35 + 0.75 * mid);
    h *= (0.72 + 0.4 * n1) * (0.55 + 0.45 * mid);
  } else if (aKind.x > 1.5 && aKind.x < 2.5) {
    across *= 0.95 + 0.12 * sin(gq.x * 3.0 + gq.y * 4.0);
    h *= mix(0.25, 1.0, leafYear(0.5).x);
  }
  gq += vec2(-gd.y, gd.x) * across * w;
  transformed = vec3(gq.x, mix(aBar.x, aBar.y, position.x) + aKind.y + up * h, gq.y);
  vGp = transformed;
  vGk = aKind.x;
  vUpY = up;
}
`;
const FADE_OUT = /* glsl */ `
{
  float gf = 1.0 - smoothstep(${GREEN_FAR[0].toFixed(1)}, ${GREEN_FAR[1].toFixed(1)}, distance(vGp, cameraPosition));
  if (gf < 0.999 && ${FADE_NOISE_GLSL} >= gf) discard;
}
`;
const BAR_COLOR = /* glsl */ `
{
  float n = fract(sin(dot(floor(vGp.xz * 3.0), vec2(127.1, 311.7))) * 43758.5453);
  float m = fract(sin(dot(floor(vGp.xz * 7.0) + floor(vGp.y * 6.0), vec2(269.5, 183.3))) * 43758.5453);
  vec3 c;
  vec4 year = leafYear(n);
  if (vGk < 0.5) {
    c = mix(vec3(0.17, 0.32, 0.075), vec3(0.27, 0.42, 0.09), year.y);
    c = mix(c, mix(vec3(0.5, 0.4, 0.07), vec3(0.45, 0.17, 0.05), step(0.6, n)), year.z);
    c = mix(vec3(0.16, 0.11, 0.075), c, year.x);
    c *= (0.72 + 0.5 * m) * (0.7 + 0.45 * vUpY);
  } else if (vGk < 1.5) {
    c = vec3(0.075, 0.17, 0.045) * (0.85 + 0.35 * m) * (0.75 + 0.35 * vUpY);
  } else if (vGk < 2.5) {
    // spring bulbs, summer flowers, autumn asters; earth and mulch in winter
    vec3 spring = n < 0.4 ? vec3(0.78, 0.09, 0.05) : n < 0.75 ? vec3(0.92, 0.66, 0.07) : vec3(0.85, 0.8, 0.72);
    vec3 summer = n < 0.4 ? vec3(0.72, 0.13, 0.2) : n < 0.7 ? vec3(0.86, 0.45, 0.08) : vec3(0.5, 0.25, 0.55);
    vec3 autumn = n < 0.5 ? vec3(0.62, 0.32, 0.07) : vec3(0.4, 0.12, 0.12);
    vec3 bloom = mix(mix(summer, spring, year.y), autumn, year.z);
    c = mix(vec3(0.12, 0.25, 0.06), bloom, step(0.35, m) * smoothstep(0.3, 0.8, vUpY));
    c = mix(vec3(0.13, 0.095, 0.06), c, year.x);
  } else c = vec3(0.22, 0.17, 0.12);
  c = mix(c, vec3(0.8, 0.82, 0.86), uSnowG * smoothstep(0.75, 1.0, vUpY) * 0.7);
  diffuseColor.rgb = c;
}
`;

export function barMaterial(): { look: THREE.Material; depth: THREE.Material } {
  const look = new THREE.MeshLambertMaterial();
  look.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.uniforms.uSnowG = shared.uSnow;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${BAR_DECL}`)
      .replace(
        '#include <beginnormal_vertex>',
        `${BAR_FRAME}
vec3 objectNormal = vec3(gd.x * normal.x - gd.y * normal.z, normal.y, gd.y * normal.x + gd.x * normal.z);`,
      )
      .replace('#include <begin_vertex>', `vec3 transformed;\n${BAR_SHAPE}`);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vGp;\nvarying float vGk;\nvarying float vUpY;\n${LEAF_GLSL}\nuniform float uSnowG;`,
      )
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FADE_OUT}`)
      .replace('#include <map_fragment>', BAR_COLOR);
  };
  look.customProgramCacheKey = () => 'greens-bar-v2';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (s) => {
    s.uniforms.uLeafDay = uLeafDay;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${BAR_DECL}`)
      .replace('#include <begin_vertex>', `vec3 transformed;\n${BAR_FRAME}${BAR_SHAPE}`);
  };
  depth.customProgramCacheKey = () => 'greens-bar-depth-v2';
  return { look, depth };
}

/** Vertex-coloured things (figures, fountains) with the same distance fade. */
export function stoneMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGp;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGp = (instanceMatrix * vec4(position, 1.0)).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGp;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FADE_OUT}`);
  };
  m.customProgramCacheKey = () => 'greens-stone';
  return m;
}

function painted(g: THREE.BufferGeometry, rgb: readonly [number, number, number]): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  const c = new Float32Array(n.getAttribute('position').count * 3);
  for (let i = 0; i < c.length; i++) c[i] = rgb[i % 3]!;
  n.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return n;
}
const lathe = (p: [number, number][], n: number): THREE.BufferGeometry =>
  new THREE.LatheGeometry(
    p.map(([r, y]) => new THREE.Vector2(r, y)),
    n,
  );
const STONE: readonly [number, number, number] = [0.56, 0.51, 0.42];
const BRONZE = [0.1, 0.14, 0.11] as const;

/** A plain standing figure on a stone pedestal, 3.2 m in all: a placeholder, not the real sculpture. */
export function figureGeometry(): THREE.BufferGeometry {
  const box = (w: number, h: number, y: number): THREE.BufferGeometry =>
    painted(new THREE.BoxGeometry(w, h, w).translate(0, y + h / 2, 0), STONE);
  const body = lathe(
    [
      [0.3, 0],
      [0.24, 0.5],
      [0.19, 0.85],
      [0.27, 1.25],
      [0.22, 1.42],
      [0.07, 1.48],
      [0.12, 1.58],
      [0.11, 1.72],
      [0, 1.78],
    ],
    7,
  ).translate(0, 1.42, 0);
  const arm = new THREE.CylinderGeometry(0.05, 0.06, 0.6, 5).rotateZ(0.9).translate(0.38, 2.72, 0);
  return mergeGeometries([
    box(1.05, 0.2, 0),
    box(0.8, 1.05, 0.2),
    box(0.96, 0.17, 1.25),
    painted(body, BRONZE),
    painted(arm, BRONZE),
  ])!;
}

/** A round basin of radius 1 with water, a stem and a bowl (scaled by the fountain's radius). */
export function fountainGeometry(): THREE.BufferGeometry {
  const rim = lathe(
    [
      [1.06, 0],
      [1.0, 0.42],
      [1.06, 0.5],
      [0.88, 0.5],
      [0.88, 0.3],
    ],
    20,
  );
  const stem = lathe(
    [
      [0.2, 0.2],
      [0.09, 0.45],
      [0.09, 0.95],
      [0.42, 1.15],
      [0.4, 1.2],
      [0, 1.12],
    ],
    12,
  );
  const water = new THREE.CircleGeometry(0.9, 20).rotateX(-Math.PI / 2).translate(0, 0.38, 0);
  return mergeGeometries([painted(rim, STONE), painted(stem, STONE), painted(water, [0.1, 0.22, 0.25])])!;
}

/** A wall fountain on its own small terrace, for steep ground: front to +z, y 0 the terrace floor. */
export function wallFountainGeometry(): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c = STONE) =>
    painted(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), c);
  const dark = [0.3, 0.27, 0.22] as const;
  const basin = new THREE.CylinderGeometry(1.15, 1.2, 0.55, 14, 1, true, -Math.PI / 2, Math.PI);
  const rim = new THREE.RingGeometry(0.95, 1.2, 14, 1, Math.PI, Math.PI).rotateX(-Math.PI / 2);
  const water = new THREE.CircleGeometry(1.0, 14, Math.PI, Math.PI).rotateX(-Math.PI / 2);
  return mergeGeometries([
    box(4.4, 3.2, 2.8, 0, -3.2, 0.3), // the terrace and its foot in the slope
    box(4.4, 2.5, 0.45, 0, 0, -1.1),
    box(4.7, 0.18, 0.65, 0, 2.5, -1.1),
    box(0.45, 0.8, 2.3, -1.98, 0, 0.3),
    box(0.45, 0.8, 2.3, 1.98, 0, 0.3),
    box(1.3, 1.35, 0.06, 0, 0.75, -0.87, dark),
    box(0.3, 0.22, 0.3, 0, 1.45, -0.75),
    box(0.07, 0.95, 0.07, 0, 0.5, -0.6, [0.7, 0.8, 0.86]),
    painted(basin.translate(0, 0.275, -0.88), STONE),
    painted(rim.translate(0, 0.55, -0.88), STONE),
    painted(water.translate(0, 0.46, -0.88), [0.1, 0.22, 0.25]),
  ])!;
}

/** The jet: a slim plume and the falling rim of water. */
export function jetGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(
      lathe(
        [
          [0.03, 1.15],
          [0.05, 1.7],
          [0, 1.95],
        ],
        6,
      ),
      [0.9, 0.95, 1],
    ),
    painted(
      lathe(
        [
          [0.41, 1.18],
          [0.5, 1.0],
          [0.55, 0.38],
        ],
        14,
      ),
      [0.8, 0.88, 0.95],
    ),
  ])!;
}

/** A jet out of a pond: a column of water that opens and falls back, and the foam where it lands (sizes: estimates). */
export function pondJetGeometry(): THREE.BufferGeometry {
  const up = lathe([[0.05, 0], [0.09, 1.6], [0.2, 2.7], [0.12, 3.1], [0, 3.2]], 8); // prettier-ignore
  const fall = lathe([[0.16, 2.9], [0.42, 2.5], [0.62, 1.4], [0.72, 0]], 12); // prettier-ignore
  const foam = new THREE.CircleGeometry(0.95, 18).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  return mergeGeometries([painted(up, [0.92, 0.96, 1]), painted(fall, [0.78, 0.86, 0.92]), painted(foam, [0.5, 0.6, 0.64])])!; // prettier-ignore
}
