// One bird for all kinds, drawn in a single instanced draw: body, two-part wings that beat or fold, and the
// neck, bill and legs of its kind. Units are the bird's length; the wings are stretched to its span and moved
// in the vertex shader. Colours come from a table per kind.
import * as THREE from 'three';
import { SPECIES, type Species } from '../../core/birds';
import { FADE_NOISE_GLSL } from '../fade';
import { moves } from '../moves';

/** What a corner belongs to: which colour, and the kinds that have the part. */
const PART = { back: 0, belly: 1, wing: 2, tip: 3, head: 4, bill: 5 } as const;
type Part = keyof typeof PART;
const PARTS = 6;
const NECK = { short: 0, swan: 1, long: 2 } as const;

/** back, belly, wing, wing tip, head, bill. */
const COLORS: Record<Species, readonly number[]> = {
  gull: [0xb4bcc4, 0xf2f2ee, 0xb4bcc4, 0x2a2c30, 0xf2f2ee, 0xa8322a],
  swan: [0xf4f4f0, 0xf4f4f0, 0xf4f4f0, 0xf0f0ea, 0xf4f4f0, 0xd8702a],
  mallard: [0x8d8478, 0x6a4a38, 0x7d7468, 0x3a4a78, 0x1f5a3c, 0xc9b03a],
  coot: [0x26272a, 0x2a2b2e, 0x2a2b2e, 0x202124, 0x1c1d20, 0xf0f0ea],
  cormorant: [0x1e2222, 0x22282a, 0x24292a, 0x181b1c, 0x1e2222, 0xb8a878],
  heron: [0x8a95a0, 0xc8ccd0, 0x8a95a0, 0x30343c, 0xdedfdd, 0xc9a040],
  pigeon: [0x7c8794, 0x747e8a, 0x9aa4ae, 0x3c424c, 0x4a5a62, 0x55504c],
  rook: [0x1a1b20, 0x1a1b20, 0x1c1d24, 0x141519, 0x1a1b20, 0x9a948a],
  jackdaw: [0x212227, 0x212227, 0x212227, 0x18191d, 0x6a6e76, 0x202124],
  swift: [0x2c2824, 0x302b26, 0x2c2824, 0x24201c, 0x2c2824, 0x24201c],
  martin: [0x26304a, 0xf0f0ec, 0x2c3448, 0x20283a, 0x26304a, 0x202124],
  kestrel: [0xa8683c, 0xd8c09a, 0xa8683c, 0x3a3230, 0x8f97a0, 0x4a4c50],
  blackbird: [0x1c1b1a, 0x211f1d, 0x1f1d1b, 0x191816, 0x1c1b1a, 0xe08a1c],
};
const NECK_OF: Partial<Record<Species, number>> = { swan: NECK.swan, heron: NECK.long, cormorant: NECK.long };

export function neckOf(s: Species): number {
  return NECK_OF[s] ?? NECK.short;
}

export function birdGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const at: number[] = []; // part, neck kind (−1: all), span share (signed; 0: not a wing), 0
  type V = readonly [number, number, number];
  const tri = (
    part: Part,
    neck: number,
    a: V,
    b: V,
    c: V,
    w: readonly [number, number, number] = [0, 0, 0],
  ): void => {
    for (const [i, p] of [a, b, c].entries()) {
      pos.push(...p);
      at.push(PART[part], neck, w[i]!);
    }
  };
  const ring = (x: number, y: number, r: number, ry: number): V[] =>
    [0, 1, 2, 3, 4, 5].map((k) => {
      const a = (k * Math.PI) / 3;
      return [x, y + ry * Math.sin(a), r * Math.cos(a)] as const;
    });
  const loft = (rings: V[][], neck: number, up: Part, low: Part): void => {
    for (let i = 0; i + 1 < rings.length; i++)
      for (let k = 0; k < 6; k++) {
        const [a, b, c, d] = [
          rings[i]![k]!,
          rings[i]![(k + 1) % 6]!,
          rings[i + 1]![(k + 1) % 6]!,
          rings[i + 1]![k]!,
        ];
        const part = k < 3 ? up : low;
        tri(part, neck, a, b, c);
        tri(part, neck, a, c, d);
      }
  };
  // the body with its tail (y = 0: water or ground under it when it rests)
  loft([ring(-0.5, 0.17, 0.07, 0.01), ring(-0.28, 0.14, 0.09, 0.06), ring(0, 0.13, 0.13, 0.12), ring(0.2, 0.16, 0.1, 0.1), ring(0.3, 0.2, 0.05, 0.06)], -1, 'back', 'belly'); // prettier-ignore
  const head = (neck: number, x: number, y: number, r: number, bill: number): void => {
    loft([ring(x - r, y, r * 0.5, r * 0.5), ring(x, y, r * 0.95, r), ring(x + r, y - r * 0.1, r * 0.45, r * 0.45)], neck, 'head', 'head'); // prettier-ignore
    const b = ring(x + r * 0.8, y - r * 0.1, r * 0.4, r * 0.35);
    for (let k = 0; k < 6; k++) tri('bill', neck, b[k]!, b[(k + 1) % 6]!, [x + r + bill, y - r * 0.25, 0]);
  };
  head(NECK.short, 0.36, 0.27, 0.075, 0.09);
  // the swan's S and the heron's long neck
  loft([ring(0.24, 0.18, 0.06, 0.07), ring(0.32, 0.34, 0.03, 0.05), ring(0.26, 0.5, 0.026, 0.04), ring(0.32, 0.6, 0.03, 0.03)], NECK.swan, 'head', 'head'); // prettier-ignore
  head(NECK.swan, 0.35, 0.6, 0.045, 0.06);
  loft([ring(0.24, 0.18, 0.05, 0.06), ring(0.34, 0.36, 0.025, 0.04), ring(0.38, 0.52, 0.025, 0.03)], NECK.long, 'head', 'head'); // prettier-ignore
  head(NECK.long, 0.42, 0.53, 0.04, 0.13);
  // wings: x along the chord, z the share of half the span
  for (const s of [-1, 1]) {
    const row = (t: number, front: number, back: number): [V, V] => [[front, 0.23, s * t], [back, 0.23, s * t]]; // prettier-ignore
    const [a, b] = row(0.08, 0.2, -0.14);
    const [c, d] = row(0.5, 0.24, -0.12);
    const [e, f] = row(0.8, 0.12, -0.12);
    const g: V = [-0.1, 0.23, s];
    const quad = (part: Part, p: V, q: V, r: V, u: V): void => {
      tri(part, -1, p, q, r, [p[2], q[2], r[2]]);
      tri(part, -1, p, r, u, [p[2], r[2], u[2]]);
    };
    quad('wing', a, b, d, c);
    quad('wing', c, d, f, e);
    tri('tip', -1, e, f, g, [e[2], f[2], g[2]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  return g;
}

/** Instance: aBird = kind, wing phase, open, fade; aFly = beat, half span in lengths, bank, neck kind. */
export function birdMaterial(): THREE.MeshLambertMaterial {
  const pal = SPECIES.flatMap((s) => COLORS[s].map((h) => new THREE.Color(h)));
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uPal = { value: pal };
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aAt;
attribute vec4 aBird;
attribute vec4 aFly;
uniform vec3 uPal[${SPECIES.length * PARTS}];
varying vec3 vBird;
varying float vSolid;`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
vBird = uPal[int(aBird.x + 0.5) * ${PARTS} + int(aAt.x + 0.5)];
vSolid = aBird.w;
float t = abs(aAt.z);
if (t > 0.0) {
  // spread: the wing beats, its outer half lags; folded: it lies back along the body
  float beat = aFly.x * sin(aBird.y);
  float late = aFly.x * sin(aBird.y - 0.9);
  float half_ = aFly.y;
  vec3 open = vec3(position.x - 0.12 * t * t, position.y + half_ * (t * 0.55 * beat + max(t - 0.5, 0.0) * 0.5 * late + 0.06 * t), sign(aAt.z) * t * half_);
  vec3 shut = vec3(position.x * 0.6 - t * 0.42, 0.21 - 0.05 * t, sign(aAt.z) * (0.125 - 0.06 * t));
  transformed = mix(shut, open, aBird.z);
}
if (aAt.y > -0.5 && abs(aAt.y - aFly.w) > 0.5) transformed = vec3(0.0, 0.15, 0.0);
// a long neck is stretched forward in flight
else if (aAt.y > 0.5) transformed = mix(transformed, vec3(0.2 + (transformed.y - 0.12) * 1.0 + (transformed.x - 0.3) * 0.6, 0.2 + (transformed.y - 0.4) * 0.12, transformed.z), step(0.01, aFly.z) * aBird.z);
float cb = cos(aFly.z), sb = sin(aFly.z);
transformed.yz = vec2(cb * (transformed.y - 0.15) - sb * transformed.z + 0.15, sb * (transformed.y - 0.15) + cb * transformed.z);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBird;\nvarying float vSolid;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vBird;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\nif (vSolid < 0.999 && ${FADE_NOISE_GLSL} >= vSolid) discard;`,
      );
  };
  m.customProgramCacheKey = () => 'birds';
  return moves(m);
}
