// Stalls, tents and trees of the markets (layer.ts), in metres: x is the way a stall faces, y up. The first
// vertex colour (no fixed colour) takes the instance's: roofs, canopies. Everything is our own plain shape;
// colours are estimates (data/curated/seasonal.*.yaml).
import * as THREE from 'three';
import { fixed, GeoBuilder, lamp } from '../agents/geo-builder';
import type { KindLook } from '../../sim/kinds';

/** Models built in metres are drawn at their own size. */
export const METRES: KindLook = { length: 1, width: 1, height: 1, lift: 0, color: 0xffffff, sprite: 1 };

/** Optional parts of a stall (instance mask). */
export const PART = {
  open: 1,
  shut: 2,
  goods: 4,
  taps: 8,
  bottles: 16,
  produce: 32,
  sweets: 64,
  beer: 128,
  wine: 256,
} as const;

export const WOOD = fixed(0x8a5a32);
export const WOOD_D = fixed(0x6b4224);
export const WOOD_L = fixed(0xb07c4a);
export const STEEL = fixed(0xb9bec2);
export const WARM = lamp(0xffc880);
const INSIDE = fixed(0x5a3a22);

type P = readonly [number, number, number];

/** A wooden house: counter to the front (x+), gable over it, a string of bulbs along the gable. */
export function hutShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const d = 1.05;
  const w = 1.3;
  b.set(1, WOOD);
  b.box(-d, -d + 0.06, 0, 2.2, -w, w);
  b.box(-d, d, 0, 2.2, -w, -w + 0.06);
  b.box(-d, d, 0, 2.2, w - 0.06, w);
  b.box(d - 0.06, d, 0, 1.0, -w, w);
  b.set(1, INSIDE);
  b.box(-d + 0.05, d - 0.05, 0.02, 0.06, -w + 0.05, w - 0.05);
  b.set(1, WOOD_L);
  b.box(d - 0.1, d + 0.34, 1.0, 1.06, -w - 0.04, w + 0.04); // the counter
  b.set(1, WOOD_D);
  for (const z of [-w + 0.05, w - 0.05]) b.box(d - 0.09, d + 0.03, 1.0, 2.19, z - 0.06, z + 0.06);
  b.box(d - 0.08, d + 0.04, 2.02, 2.19, -w + 0.01, w - 0.01);
  // the front when it is shut, or its goods and the light inside
  b.set(1, WOOD, PART.shut);
  b.box(d - 0.05, d - 0.01, 1.05, 2.05, -w + 0.05, w - 0.05);
  b.set(1, WARM, PART.open);
  b.box(-d + 0.08, -d + 0.12, 1.25, 2.05, -w + 0.2, w - 0.2);
  goods(b, d);
  // gabled roof, its ridge front to back
  const e = 0.35;
  const y0 = 2.12;
  const y1 = 3.05;
  const x0 = -d - 0.15;
  const x1 = d + 0.5;
  const c: P = [0, 2.4, 0];
  b.set(1, null, 0);
  for (const s of [-1, 1]) {
    const z = s * (w + e);
    b.quad([x0, y0, z], [x1, y0, z], [x1, y1, 0], [x0, y1, 0], c);
    b.quad([x0, y0 - 0.09, z], [x1, y0 - 0.09, z], [x1, y1 - 0.09, 0], [x0, y1 - 0.09, 0], [0, 9, 0]);
    b.quad([x1, y0 - 0.09, z], [x1, y0, z], [x1, y1, 0], [x1, y1 - 0.09, 0], [0, 2, 0]);
  }
  b.set(1, WOOD_L);
  for (const x of [-d - 0.02, d + 0.02])
    b.tri([x, y0, -w - 0.1], [x, y0, w + 0.1], [x, y1 - 0.16, 0], [0, 2.4, 0]);
  // a star in the gable and bulbs along its edges
  b.set(1, lamp(0xffd890));
  const star = (r: number, y: number): void => {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 4;
      const u: P = [d + 0.06, y + Math.sin(a) * r, Math.cos(a) * r];
      const v: P = [d + 0.06, y - Math.sin(a) * r, -Math.cos(a) * r];
      b.beam(u, v, 0.045);
    }
  };
  star(0.2, 2.5);
  for (const s of [-1, 1])
    for (let k = 0; k < 6; k++) {
      const t = (k + 0.5) / 6;
      const z = s * (w + e) * (1 - t);
      const y = y0 + (y1 - y0) * t - 0.14;
      b.box(x1 - 0.02, x1 + 0.05, y - 0.035, y + 0.035, z - 0.035, z + 0.035);
    }
  return b.build(1, 1, 1);
}

/** What lies on a counter at 1.06 m, by what is sold. */
export function goods(b: GeoBuilder, d: number): void {
  const x0 = d - 0.05;
  const x1 = d + 0.28;
  b.set(1, fixed(0xc0392b), PART.goods); // toys, glass, candles: small bright things
  const cols = [0xc0392b, 0xe9c46a, 0x2f6f5e, 0xf2efe6, 0x8c4a6e, 0xd98c3f];
  for (let k = 0; k < 12; k++) {
    const z = -1.1 + k * 0.2;
    const h = 0.1 + ((k * 7) % 5) * 0.035;
    b.set(1, fixed(cols[(k * 5) % 6]!), PART.goods);
    b.box(x0 + (k % 2) * 0.1, x0 + 0.12 + (k % 2) * 0.1, 1.06, 1.06 + h, z - 0.06, z + 0.06);
  }
  b.set(1, fixed(0x3a3d42), PART.sweets); // a kettle of punch, trdelník on spits
  b.lathe(d + 0.05, -0.7, 0.2, 0.2, [
    [1, 1.06],
    [1.05, 1.3],
    [0.7, 1.36],
  ]);
  b.set(1, fixed(0xc98a4b), PART.sweets);
  for (let k = 0; k < 4; k++) b.box(x0, x1, 1.16, 1.26, -0.2 + k * 0.32, -0.08 + k * 0.32);
  b.set(1, STEEL, PART.taps);
  b.box(d, d + 0.12, 1.06, 1.42, -0.42, 0.42);
  for (const z of [-0.28, 0, 0.28]) b.box(d + 0.12, d + 0.2, 1.3, 1.48, z - 0.02, z + 0.02);
  b.set(1, fixed(0xe0a83a), PART.taps);
  for (const z of [0.66, 0.78, 0.92]) b.box(d + 0.02, d + 0.1, 1.06, 1.2, z - 0.04, z + 0.04);
  for (let k = 0; k < 8; k++) {
    b.set(1, fixed(k % 3 ? 0x2c3b22 : 0x7a2a3a), PART.bottles);
    b.box(x0 + 0.05, x0 + 0.13, 1.06, 1.36, -0.95 + k * 0.26, -0.87 + k * 0.26);
  }
  const veg = [0xb7352b, 0x5f8f3a, 0xe08a2e, 0xcdb04a, 0x7a9a4a, 0x8c2f3a];
  for (let k = 0; k < 6; k++) {
    const z = -1.05 + k * 0.42;
    b.set(1, WOOD_L, PART.produce);
    b.box(d - 0.02, d + 0.5, 0.78, 0.97, z - 0.19, z + 0.19);
    b.set(1, fixed(veg[k]!), PART.produce);
    b.box(d + 0.03, d + 0.45, 0.97, 1.07, z - 0.15, z + 0.15);
  }
  b.optional = 0;
}

/** A market tent: four legs, a pointed canopy with a valance in the instance colour, a table before it. */
export function gazeboShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const d = 1.05;
  const w = 1.4;
  b.set(1, STEEL);
  for (const x of [-d, d]) for (const z of [-w, w]) b.box(x - 0.025, x + 0.025, 0, 2.2, z - 0.025, z + 0.025);
  b.set(1, fixed(0xd9d2c2));
  b.box(d - 0.25, d + 0.3, 0.98, 1.03, -w + 0.05, w - 0.05);
  b.set(0.9, null);
  b.box(d + 0.26, d + 0.28, 0.12, 0.98, -w + 0.05, w - 0.05);
  goods(b, d);
  const o = 0.12;
  const c: P = [0, 2.3, 0];
  const top: P = [0, 3.05, 0];
  const at: P[] = [
    [-d - o, 2.2, -w - o],
    [d + o, 2.2, -w - o],
    [d + o, 2.2, w + o],
    [-d - o, 2.2, w + o],
  ];
  at.forEach((p, k) => {
    const q = at[(k + 1) % 4]!;
    b.set(k % 2 ? 1 : 0.94, null, 0);
    b.tri(p, q, top, c);
    b.set(0.55, null, 0);
    b.tri([p[0], 2.19, p[2]], [q[0], 2.19, q[2]], [0, 3.02, 0], [0, 9, 0]);
    b.set(0.86, null, 0);
    b.quad([p[0], 1.98, p[2]], [q[0], 1.98, q[2]], q, p, c);
  });
  b.set(1, WARM, PART.open);
  b.box(-0.07, 0.07, 2.28, 2.42, -0.07, 0.07);
  return b.build(1, 1, 1);
}

/** Carp from the tub: three round tubs of water, a table with scales, a small awning. */
export function carpShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  for (const z of [-2.0, -0.6, 0.8]) {
    b.set(1, fixed(0x2f6f8f));
    b.lathe(1.1, z, 0.62, 0.62, [
      [0.96, 0],
      [1, 0.88],
    ]);
    b.set(1, fixed(0x1d3b42));
    b.lathe(1.1, z, 0.57, 0.57, [
      [1, 0.87],
      [1, 0.9],
    ]);
    b.set(1, fixed(0x6b6a48));
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + z;
      const x = 1.1 + Math.cos(a) * 0.3;
      const q = z + Math.sin(a) * 0.3;
      b.beam(
        [x - 0.14 * Math.sin(a), 0.91, q + 0.14 * Math.cos(a)],
        [x + 0.14 * Math.sin(a), 0.91, q - 0.14 * Math.cos(a)],
        0.08,
      );
    }
  }
  b.set(1, fixed(0xcfd4d6));
  b.box(0.7, 1.3, 0.8, 0.86, 1.6, 3.1);
  b.set(1, STEEL);
  for (const z of [1.65, 3.05]) b.box(0.75, 1.25, 0, 0.8, z - 0.03, z + 0.03);
  b.box(0.85, 1.15, 0.86, 1.02, 1.8, 2.15);
  b.lathe(1.0, 1.97, 0.2, 0.2, [
    [1, 1.02],
    [1, 1.05],
  ]);
  for (const z of [-2.7, 3.2]) {
    b.box(-0.5, -0.45, 0, 2.5, z, z + 0.05);
    b.box(1.75, 1.8, 0, 2.2, z, z + 0.05);
  }
  b.set(1, null);
  b.quad([-0.6, 2.56, -2.8], [2, 2.2, -2.8], [2, 2.2, 3.35], [-0.6, 2.56, 3.35], [0, 0, 0]);
  b.set(0.6, null);
  b.quad([-0.6, 2.54, -2.8], [2, 2.18, -2.8], [2, 2.18, 3.35], [-0.6, 2.54, 3.35], [0, 9, 0]);
  b.set(1, WARM);
  b.box(0.9, 1.1, 2.2, 2.28, -0.4, 0.8);
  return b.build(1, 1, 1);
}

/** A beer table with two benches (along x). */
export function tableShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, WOOD_L);
  b.box(-1.05, 1.05, 0.72, 0.77, -0.26, 0.26);
  for (const z of [-0.62, 0.62]) b.box(-1.05, 1.05, 0.42, 0.46, z - 0.13, z + 0.13);
  b.set(1, fixed(0x4a4d50));
  for (const x of [-0.8, 0.8]) {
    b.box(x - 0.03, x + 0.03, 0, 0.72, -0.22, 0.22);
    for (const z of [-0.62, 0.62]) b.box(x - 0.03, x + 0.03, 0, 0.42, z - 0.1, z + 0.1);
  }
  b.set(1, fixed(0xe0a83a));
  for (const [x, z] of [[-0.6, 0.12], [-0.1, -0.14], [0.45, 0.1]] as const)
    b.box(x - 0.04, x + 0.04, 0.77, 0.92, z - 0.04, z + 0.04); // prettier-ignore
  return b.build(1, 1, 1);
}

/** A small stage with a roof on a frame; the crowd stands at x+. */
export function marketStageShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0x2b2d31));
  b.box(-2.2, 2.2, 0, 0.9, -3.4, 3.4);
  b.set(1, fixed(0x6a4a30));
  b.box(-2.2, 2.2, 0.9, 0.95, -3.4, 3.4);
  b.set(1, STEEL);
  for (const x of [-2.1, 2.1])
    for (const z of [-3.3, 3.3]) b.box(x - 0.08, x + 0.08, 0, 4.6, z - 0.08, z + 0.08);
  b.set(1, fixed(0x3a1f2b));
  b.box(-2.12, -2.05, 0.95, 4.5, -3.3, 3.3);
  b.set(1, null);
  b.quad([-2.4, 4.9, -3.7], [2.6, 4.6, -3.7], [2.6, 4.6, 3.7], [-2.4, 4.9, 3.7], [0, 0, 0]);
  b.set(0.5, null);
  b.quad([-2.4, 4.86, -3.7], [2.6, 4.56, -3.7], [2.6, 4.56, 3.7], [-2.4, 4.86, 3.7], [0, 9, 0]);
  b.set(1, WARM);
  for (let k = 0; k < 5; k++) b.box(1.9, 2.1, 4.35, 4.52, -2.8 + k * 1.4 - 0.12, -2.8 + k * 1.4 + 0.12);
  b.set(1, fixed(0x16171a));
  for (const z of [-3.1, 3.1]) b.box(1.5, 2.1, 0.95, 2.2, z - 0.35, z + 0.35);
  return b.build(1, 1, 1);
}

/** A circus tent, 26 m across, in stripes of the instance colour and cream. */
export function bigTopShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const N = 24;
  const at = (r: number, y: number, k: number): P => [
    Math.cos((k / N) * Math.PI * 2) * r,
    y,
    Math.sin((k / N) * Math.PI * 2) * r,
  ];
  for (let k = 0; k < N; k++) {
    b.set(1, k % 2 ? null : fixed(0xf1e9d6));
    b.quad(at(12.4, 0, k), at(12.4, 0, k + 1), at(12.4, 3.4, k + 1), at(12.4, 3.4, k), [0, 1, 0]);
    b.quad(at(12.9, 3.3, k), at(12.9, 3.3, k + 1), at(5.5, 7.4, k + 1), at(5.5, 7.4, k), [0, 1, 0]);
    b.quad(at(5.5, 7.4, k), at(5.5, 7.4, k + 1), at(0.5, 11.4, k + 1), at(0.5, 11.4, k), [0, 1, 0]);
  }
  b.set(1, fixed(0xd8b24a));
  b.box(-0.06, 0.06, 11.2, 13.4, -0.06, 0.06);
  b.set(1, null);
  b.tri([0.06, 13.4, 0], [0.06, 12.7, 0], [1.5, 13.05, 0], [0, 13, -1]);
  b.tri([0.06, 13.4, 0.01], [0.06, 12.7, 0.01], [1.5, 13.05, 0.01], [0, 13, 1]);
  return b.build(1, 1, 1);
}

/** Half width of the spruce at height t (0–1 of it), as a share of its height. */
export const spruceR = (t: number): number => 0.215 * (1 - t) ** 0.85 * (t < 0.06 ? 0 : 1);

/** A tall spruce, one unit high: layers of drooping branches; a star on top. */
export function spruceShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0x4a3222));
  b.lathe(0, 0, 0.014, 0.014, [
    [1.2, 0],
    [1, 0.12],
  ]);
  const N = 13;
  const L = 11;
  const g = [0x1f3d26, 0x25482c, 0x1b3622];
  for (let k = 0; k < L; k++) {
    const y0 = 0.07 + (k / L) * 0.86;
    const y1 = Math.min(0.985, y0 + 0.165 - k * 0.006);
    const r = spruceR(y0) * 1.06;
    for (let i = 0; i < N; i++) {
      const a0 = ((i + (k % 2) * 0.5) / N) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2) / N;
      const am = (a0 + a1) / 2;
      const inR = r * 0.74;
      const tip: P = [Math.cos(am) * r, y0 - 0.012 - ((i * 5 + k) % 3) * 0.006, Math.sin(am) * r];
      const p: P = [Math.cos(a0) * inR, y0 + 0.022, Math.sin(a0) * inR];
      const q: P = [Math.cos(a1) * inR, y0 + 0.022, Math.sin(a1) * inR];
      const top: P = [0, y1, 0];
      b.set(1, fixed(g[(i * 7 + k) % 3]!));
      b.tri(p, tip, top, [0, y0, 0]);
      b.tri(tip, q, top, [0, y0, 0]);
      b.set(1, fixed(0x122417));
      b.tri(p, tip, q, [0, 2, 0]);
    }
  }
  b.set(1, lamp(0xffe2a0));
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 4;
    const s = 0.028;
    b.beam(
      [0, 1.01 + Math.sin(a) * s, Math.cos(a) * s],
      [0, 1.01 - Math.sin(a) * s, -Math.cos(a) * s],
      0.006,
    );
  }
  return b.build(1, 1, 1);
}

/** A birch with painted eggs and ribbons for Easter, one unit high. */
export function birchShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0xe9e6dc));
  b.lathe(0, 0, 0.016, 0.016, [
    [1.2, 0],
    [0.8, 0.45],
    [0.3, 0.9],
  ]);
  const eggs = [0xd9534f, 0xf0c94a, 0x6fa8d6, 0xb58bd0, 0x7fb069, 0xf08fb0];
  for (let k = 0; k < 26; k++) {
    const y = 0.32 + (k / 26) * 0.6;
    const a = k * 2.4;
    const r = 0.2 * Math.sin(Math.min(1, (1.02 - y) * 1.9) * 1.5);
    const e: P = [Math.cos(a) * r, y + 0.08, Math.sin(a) * r];
    b.set(1, fixed(0xcfc9ba));
    b.beam([0, y - 0.02, 0], e, 0.006);
    b.set(1, fixed(k % 2 ? 0x9dbb5c : 0x86a94c));
    b.lathe(e[0], e[2], 0.05, 0.05, [
      [0.3, e[1] - 0.05],
      [1, e[1]],
      [0.4, e[1] + 0.05],
    ], 5); // prettier-ignore
    b.set(1, fixed(eggs[k % 6]!));
    b.lathe(e[0] * 1.12, e[2] * 1.12, 0.009, 0.009, [
      [0.5, e[1] - 0.085],
      [1, e[1] - 0.07],
      [0.5, e[1] - 0.052],
    ], 5); // prettier-ignore
    b.box(
      e[0] * 1.2 - 0.002,
      e[0] * 1.2 + 0.002,
      e[1] - 0.16,
      e[1] - 0.03,
      e[2] * 1.2 - 0.005,
      e[2] * 1.2 + 0.005,
    );
  }
  return b.build(1, 1, 1);
}
