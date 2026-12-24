// Two kinds of stand that nobody mistakes for each other (user 2026-12-24): the low striped awning of a
// farmers' market with its crates, and the tall pointed tents of a festival, with bunting, a flag, casks
// to stand at and a big sign of what is poured. In metres, as in shapes.ts; our own plain shapes.
import type * as THREE from 'three';
import { fixed, GeoBuilder, lamp } from '../agents/geo-builder';
import { goods, PART, STEEL, WARM, WOOD, WOOD_D, WOOD_L } from './shapes';

type P = readonly [number, number, number];
const WHITE = fixed(0xf4f1e8);

/** A farmers' stall: a sloping awning in stripes, a wooden counter, crates standing before it. */
export function awningShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const w = 1.4;
  b.set(1, WOOD_D);
  for (const z of [-w, w]) {
    b.box(-0.95, -0.9, 0, 2.05, z - 0.03, z + 0.03);
    b.box(1.3, 1.35, 0, 1.95, z - 0.03, z + 0.03);
  }
  b.set(1, WOOD_L);
  b.box(0.8, 1.35, 0.98, 1.04, -w + 0.05, w - 0.05);
  b.set(1, WOOD);
  b.box(1.28, 1.31, 0.1, 0.98, -w + 0.05, w - 0.05);
  goods(b, 1.05);
  // eight stripes, the instance's colour and white by turns, with a valance
  const n = 8;
  const c: P = [0.2, 1.5, 0];
  for (let k = 0; k < n; k++) {
    const z0 = -1.55 + (3.1 * k) / n;
    const z1 = -1.55 + (3.1 * (k + 1)) / n;
    if (k % 2) b.set(1, WHITE);
    else b.set(1, null);
    b.quad([-1.05, 2.6, z0], [-1.05, 2.6, z1], [1.6, 2.02, z1], [1.6, 2.02, z0], c);
    b.quad([1.6, 1.78, z0], [1.6, 1.78, z1], [1.6, 2.02, z1], [1.6, 2.02, z0], c);
    if (k % 2) b.set(0.6, WHITE);
    else b.set(0.6, null);
    b.quad([-1.05, 2.58, z0], [-1.05, 2.58, z1], [1.6, 2.0, z1], [1.6, 2.0, z0], [0.2, 9, 0]);
  }
  b.set(0.85, null);
  b.quad([-1.0, 0.3, -w], [-1.0, 0.3, w], [-1.0, 2.55, w], [-1.0, 2.55, -w], c);
  // crates on the ground before the counter
  const veg = [0x5f8f3a, 0xe08a2e, 0xb7352b, 0xcdb04a];
  for (let k = 0; k < 4; k++) {
    const z = -1.02 + k * 0.68;
    b.set(1, WOOD_L, PART.produce);
    b.box(1.42, 1.86, 0, 0.42, z - 0.28, z + 0.28);
    b.set(1, fixed(veg[k]!), PART.produce);
    b.box(1.46, 1.82, 0.42, 0.52, z - 0.24, z + 0.24);
  }
  b.set(1, WARM, PART.open);
  b.box(0.2, 0.3, 2.1, 2.2, -0.07, 0.07);
  return b.build(1, 1, 1);
}

/** A mug of beer with its head, or a bunch of grapes, on the front of a tent. */
function signs(b: GeoBuilder, x: number, y: number): void {
  b.set(1, fixed(0xe8a21f), PART.beer);
  b.box(x, x + 0.34, y, y + 0.72, -0.27, 0.27);
  b.set(1, WHITE, PART.beer);
  b.box(x - 0.03, x + 0.37, y + 0.72, y + 0.94, -0.31, 0.31);
  b.box(x + 0.12, x + 0.24, y + 0.16, y + 0.24, 0.27, 0.5);
  b.box(x + 0.12, x + 0.24, y + 0.52, y + 0.6, 0.27, 0.5);
  b.box(x + 0.12, x + 0.24, y + 0.16, y + 0.6, 0.44, 0.52);
  const rows = [4, 3, 3, 2, 1];
  rows.forEach((n, r) => {
    for (let k = 0; k < n; k++) {
      const z = (k - (n - 1) / 2) * 0.2;
      const q = y + 0.78 - r * 0.17;
      b.set(1, fixed((r + k) % 2 ? 0x5b2350 : 0x74306a), PART.wine);
      b.lathe(x + 0.14, z, 0.115, 0.115, [[0.55, q - 0.09], [1, q], [0.55, q + 0.09]], 6); // prettier-ignore
    }
  });
  b.set(1, fixed(0x4f7f35), PART.wine);
  b.box(x + 0.1, x + 0.18, y + 0.86, y + 1.0, -0.26, 0.26);
  b.optional = 0;
}

/** A cask on end, somewhere to put a glass down. */
function cask(b: GeoBuilder, x: number, z: number): void {
  b.set(1, WOOD);
  b.lathe(x, z, 0.33, 0.33, [[0.84, 0], [1, 0.45], [0.84, 0.92]], 10); // prettier-ignore
  b.set(1, fixed(0x4a4d50));
  b.lathe(x, z, 0.335, 0.335, [[0.93, 0.18], [0.95, 0.24]], 10); // prettier-ignore
  b.lathe(x, z, 0.335, 0.335, [[0.95, 0.68], [0.93, 0.74]], 10); // prettier-ignore
}

/** A festival tent: a tall point curving in, a flag on it, bunting along the front, casks before it. */
export function pagodaShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  const d = 1.15;
  const w = 1.45;
  b.set(1, WHITE);
  for (const x of [-d, d]) for (const z of [-w, w]) b.box(x - 0.04, x + 0.04, 0, 2.4, z - 0.04, z + 0.04);
  b.set(1, WOOD_D);
  b.box(d - 0.35, d + 0.2, 1.0, 1.06, -w + 0.05, w - 0.05);
  b.set(0.9, null);
  b.box(d + 0.14, d + 0.17, 0.08, 1.0, -w + 0.05, w - 0.05);
  goods(b, 1.05);
  // the roof in three rings, each steeper
  const o = 0.12;
  const rings = [[1, 2.4], [0.52, 2.95], [0.2, 3.65], [0.02, 4.5]] as const; // prettier-ignore
  const corner = (r: number, y: number, k: number): P => [
    (k === 1 || k === 2 ? 1 : -1) * (d + o) * r,
    y,
    (k > 1 ? 1 : -1) * (w + o) * r,
  ];
  const c: P = [0, 2.3, 0];
  for (let r = 0; r < 3; r++)
    for (let k = 0; k < 4; k++) {
      const [r0, y0] = rings[r]!;
      const [r1, y1] = rings[r + 1]!;
      const j = (k + 1) % 4;
      b.set(k % 2 ? 1 : 0.92, null);
      b.quad(corner(r0, y0, k), corner(r0, y0, j), corner(r1, y1, j), corner(r1, y1, k), c);
    }
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    b.set(0.6, null);
    b.tri(corner(1, 2.39, k), corner(1, 2.39, j), [0, 3.1, 0], [0, 9, 0]);
    b.set(1, WHITE);
    b.quad(corner(1, 2.18, k), corner(1, 2.18, j), corner(1, 2.4, j), corner(1, 2.4, k), c);
  }
  b.set(1, STEEL);
  b.box(-0.02, 0.02, 4.4, 5.15, -0.02, 0.02);
  b.set(1, null);
  b.tri([0, 5.13, 0.02], [0, 4.75, 0.02], [0, 4.94, 0.62], [9, 4.9, 0.3]);
  b.tri([0, 5.13, 0.02], [0, 4.75, 0.02], [0, 4.94, 0.62], [-9, 4.9, 0.3]);
  // bunting under the front edge
  const flags = [0xf4f1e8, 0xe3a72b, 0x3f7f52, 0xb2322b];
  for (let k = 0; k < 9; k++) {
    const z = -w + 0.16 + k * 0.32;
    const x = d + o + 0.03;
    const sag = 2.16 - 0.1 * Math.sin((Math.PI * (k + 0.5)) / 9);
    b.set(1, fixed(flags[k % 4]!));
    b.tri([x, sag, z - 0.12], [x, sag, z + 0.12], [x, sag - 0.24, z], [-9, sag, z]);
  }
  signs(b, d + o + 0.05, 2.5);
  for (const z of [-1.15, 1.15]) cask(b, d + 0.75, z);
  b.set(1, lamp(0xffc880), PART.open);
  b.box(-0.07, 0.07, 2.5, 2.64, -0.07, 0.07);
  return b.build(1, 1, 1);
}
