// The ground of the zoo's enclosures in the terrain's own shader (tiles/ground-look.ts): one picture of the zoo says
// where it is sand, bare earth, rock or concrete instead of lawn, and where a ditch or a pool is cut out of it. Empty until
// the zoo is loaded (layer.ts), so the rest of the city pays one texture read.
import * as THREE from 'three';
import type { Enclosure, ZooFile } from './data';

const SIZE = 2048;
const BLANK = new THREE.DataTexture(new Uint8Array(4), 1, 1);
BLANK.needsUpdate = true;

export const ZOO_GROUND = {
  uZooMask: { value: BLANK as THREE.Texture },
  /** Corner x, z and one over the size. */
  uZooBox: { value: new THREE.Vector4(1e9, 1e9, 1, 1) },
  /** 0–1: comes in softly. */
  uZooOn: { value: 0 },
};

export const ZOO_GROUND_DECL = /* glsl */ `
uniform sampler2D uZooMask;
uniform vec4 uZooBox;
uniform float uZooOn;
vec4 zooGround = vec4(0.0);
`;

/** Needs vGroundWp. */
export const ZOO_GROUND_CUT = /* glsl */ `
{
  vec2 zq = (vGroundWp.xz - uZooBox.xy) * uZooBox.zw;
  zooGround = texture2D(uZooMask, zq);
  if (max(abs(zq.x - 0.5), abs(zq.y - 0.5)) > 0.5) zooGround = vec4(0.0);
  if (zooGround.a > 0.5 && uZooOn > 0.5) discard;
}
`;

/** After the lawn's own look, before the snow; needs gNoise, gDist and living. */
export const ZOO_GROUND_LOOK = /* glsl */ `
if (zooGround.r + zooGround.g + zooGround.b > 0.01 && uLens < 0.5) {
  vec2 zp = vGroundWp.xz;
  float near = 1.0 - smoothstep(30.0, 140.0, gDist);
  float zn = gNoise(zp * 0.35) * 0.6 + gNoise(zp * 1.3) * 0.4;
  float grain = (gNoise(zp * 6.0) - 0.5) * near;
  // the edges are frayed, as trodden ground is
  vec3 k = smoothstep(0.32, 0.68, zooGround.rgb + (zn - 0.5) * 0.45 * step(0.02, zooGround.rgb)) * uZooOn;
  k.b *= smoothstep(0.2, 0.8, living); // (no rock on the paths)
  vec3 sand = vec3(0.47, 0.375, 0.245) * (0.86 + 0.24 * zn + 0.12 * grain);
  vec3 earth = mix(vec3(0.2, 0.145, 0.088), vec3(0.17, 0.185, 0.07), 0.55 * smoothstep(0.5, 0.75, zn)) * (0.9 + 0.35 * grain);
  // rock: beds that tilt, with grass where it is flat
  float bed = gNoise(vec2(vGroundWp.y * 1.5 + zn * 1.6, (zp.x + zp.y) * 0.12));
  vec3 stone = mix(vec3(0.21, 0.185, 0.155), vec3(0.4, 0.35, 0.29), bed) * (0.85 + 0.4 * grain);
  float steep = 1.0 - smoothstep(0.72, 0.93, vGroundUp + (zn - 0.5) * 0.16);
  diffuseColor.rgb = mix(diffuseColor.rgb, earth, k.g);
  diffuseColor.rgb = mix(diffuseColor.rgb, sand, k.r);
  diffuseColor.rgb = mix(diffuseColor.rgb, stone, k.b * mix(0.28 + 0.5 * step(0.6, zn), 1.0, steep));
  // all three at once: poured concrete in slabs, stained by water and trodden dark
  float slab = min(zooGround.r, min(zooGround.g, zooGround.b));
  slab = smoothstep(0.4, 0.6, slab + (zn - 0.5) * 0.08) * uZooOn;
  vec2 joint = abs(fract(zp * 0.32 + 0.5) - 0.5) / 0.32;
  float line = (1.0 - smoothstep(0.02, 0.05, min(joint.x, joint.y))) * near;
  vec3 poured = vec3(0.36, 0.345, 0.315) * (0.74 + 0.42 * zn + 0.1 * grain) * (1.0 - 0.3 * line);
  diffuseColor.rgb = mix(diffuseColor.rgb, poured, slab);
  living *= 1.0 - max(slab, max(k.r, max(k.g, 0.8 * k.b)));
}
`;

/** What reaches a yard of the street light, which else takes all ground that is not green for paving. */
export const ZOO_GROUND_LAMP =
  '(1.0 - 0.9 * uZooOn * smoothstep(0.02, 0.25, max(zooGround.r, max(zooGround.g, zooGround.b))))';

type Weights = readonly [sand: number, earth: number, rock: number];
const LOOK: Record<Enclosure['g'], Weights> = {
  grass: [0, 0.14, 0],
  forest: [0, 0.56, 0],
  sand: [1, 0, 0],
  gravel: [0.8, 0, 0.3],
  dirt: [0, 1, 0],
  rock: [0.25, 0, 1],
  concrete: [1, 1, 1],
};

/** Paints the picture. `box`: x0, z0, x1, z1. */
export function paintGround(zoo: ZooFile): void {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < zoo.outline.length; i += 2) {
    x0 = Math.min(x0, zoo.outline[i]!);
    x1 = Math.max(x1, zoo.outline[i]!);
    z0 = Math.min(z0, zoo.outline[i + 1]!);
    z1 = Math.max(z1, zoo.outline[i + 1]!);
  }
  [x0, z0, x1, z1] = [x0 - 12, z0 - 12, x1 + 12, z1 + 12];
  const [sx, sz] = [SIZE / (x1 - x0), SIZE / (z1 - z0)];
  const layer = (
    draw: (c: CanvasRenderingContext2D, trace: (r: number[]) => void) => void,
  ): Uint8ClampedArray => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, SIZE, SIZE);
    draw(c, (r) => {
      c.moveTo((r[0]! - x0) * sx, (r[1]! - z0) * sz);
      for (let i = 2; i < r.length; i += 2) c.lineTo((r[i]! - x0) * sx, (r[i + 1]! - z0) * sz);
      c.closePath();
    });
    return c.getImageData(0, 0, SIZE, SIZE).data;
  };
  const byte = (w: number): number => Math.round(255 * w);
  const ground = layer((c, trace) => {
    const fill = (rings: number[][], w: Weights): void => {
      c.fillStyle = `rgb(${byte(w[0])},${byte(w[1])},${byte(w[2])})`;
      c.beginPath();
      for (const r of rings) trace(r);
      c.fill('evenodd');
    };
    for (const r of zoo.rock) fill(r, [0, 0, 1]);
    for (const e of zoo.enclosures) fill([e.ring], LOOK[e.g]);
    // bare ground where they are fed, in the doors and on their beaten ways
    for (const e of zoo.enclosures) {
      const w: Weights = LOOK[e.g][0] > 0.5 ? LOOK[e.g] : [0, 1, 0];
      c.strokeStyle = c.fillStyle = `rgb(${byte(w[0])},${byte(w[1])},${byte(w[2])})`;
      for (const [x, z] of [
        ...e.doors,
        ...e.props.filter((p) => p[0] === 'feed').map((p) => [p[1], p[2]] as const),
      ]) {
        c.beginPath();
        c.arc((x - x0) * sx, (z - z0) * sz, 2.6 * sx, 0, 7);
        c.fill();
      }
      // they wear the grass off along the fence
      const wear: Weights = LOOK[e.g][0] > 0.5 ? LOOK[e.g] : [LOOK[e.g][0], 0.62, LOOK[e.g][2]];
      if (!e.animals.length) continue;
      c.strokeStyle = `rgba(${byte(wear[0])},${byte(wear[1])},${byte(wear[2])},0.8)`;
      c.save();
      c.beginPath();
      trace(e.ring);
      c.clip();
      c.lineWidth = 3.4 * sx;
      c.stroke();
      c.restore();
    }
    // the paths laid through walk-through exhibits
    c.strokeStyle = `rgb(${byte(0.9)},0,${byte(0.2)})`;
    c.lineWidth = 2.0 * sx;
    c.lineCap = 'round';
    for (const p of [...zoo.paths, ...zoo.enclosures.flatMap((e) => e.walk)]) {
      c.beginPath();
      c.moveTo((p[0]! - x0) * sx, (p[1]! - z0) * sz);
      for (let i = 2; i < p.length; i += 2) c.lineTo((p[i]! - x0) * sx, (p[i + 1]! - z0) * sz);
      c.stroke();
    }
  });
  const holes = layer((c, trace) => {
    c.fillStyle = '#fff';
    for (const e of zoo.enclosures)
      for (const rings of [...e.holes.map((h) => h[2]), ...e.pools]) {
        c.beginPath();
        for (const r of rings) trace(r);
        c.fill('evenodd');
      }
  });
  for (let i = 0; i < ground.length; i += 4) ground[i + 3] = holes[i]!;
  const t = new THREE.DataTexture(new Uint8Array(ground.buffer), SIZE, SIZE);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  ZOO_GROUND.uZooMask.value = t;
  ZOO_GROUND.uZooBox.value.set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0));
}

export function clearGround(): void {
  const t = ZOO_GROUND.uZooMask.value;
  ZOO_GROUND.uZooMask.value = BLANK;
  ZOO_GROUND.uZooBox.value.set(1e9, 1e9, 1, 1);
  ZOO_GROUND.uZooOn.value = 0;
  if (t !== BLANK) t.dispose();
}
