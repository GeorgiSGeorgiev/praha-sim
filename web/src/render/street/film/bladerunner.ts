// Blade Runner 2099 (docs/film-shoots.md G): what the crew hung on the real fronts round the New Stage and set up before
// them: masts with arms, junction boxes, tiles, a utility car, screens and signs, each of them different and our own.
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';
import { words } from './ballerina';
import { type Draw, INK, slab } from './shapes';

const CYAN = lamp(0x18c8e0);
const PINK = lamp(0xe81878);
const AMBER = lamp(0xe88a18);
const GREEN = lamp(0x30c860);
const VIOLET = lamp(0x8a40f0);
const RUST = fixed(0x5a4636);

/** A sign that belongs to no script: strokes on a grid out of a number, `high` tall, looked at from +x. */
function glyph(b: GeoBuilder, k: number, x: number, z: number, y: number, high: number): void {
  const p = (u: number, v: number): [number, number, number] => [
    x,
    y + v * high,
    z - (u - 0.5) * high * 0.86,
  ];
  const t = high * 0.1;
  const R = (q: number): number => (Math.imul(k * 31 + q, 2654435761) >>> 9) % 100;
  b.beam(p(0.05, 0.92), p(0.95, 0.92), t);
  if (R(1) < 60) b.beam(p(0.5, 0.92), p(0.5, 0.05), t);
  else b.beam(p(0.2, 0.92), p(0.08, 0.05), t);
  if (R(2) < 55) b.beam(p(0.12, 0.55), p(0.88, 0.55), t);
  if (R(3) < 50) b.beam(p(0.5, 0.5), p(0.95, 0.06), t);
  else b.beam(p(0.88, 0.72), p(0.88, 0.1), t);
  if (R(4) < 50) b.beam(p(0.05, 0.08), p(0.92, 0.08), t);
  if (R(5) < 40) b.beam(p(0.22, 0.75), p(0.3, 0.28), t);
}

function board(b: GeoBuilder, y0: number, y1: number, z0: number, z1: number, back = 0x15161c): void {
  b.set(1, fixed(back));
  b.box(0, 0.16, y0, y1, z0, z1);
}

export const BLADERUNNER: Record<string, Draw> = {
  /** A tall mast with four arms and oval lamps. */
  armmast(b) {
    b.set(1, RUST);
    b.lathe(0, 0, 0.17, 0.17, [[1.8, 0], [1.8, 0.35], [1, 0.45], [0.8, 8.2], [0.3, 8.5]], 8); // prettier-ignore
    for (let k = 0; k < 4; k++) {
      const [c, s] = [Math.cos(k * 1.571 + 0.5), Math.sin(k * 1.571 + 0.5)];
      const y = 7.3 + (k % 2) * 0.7;
      b.set(1, RUST);
      b.beam([0, y - 0.5, 0], [c * 1.7, y, s * 1.7], 0.09);
      b.lathe(c * 1.75, s * 1.75, 0.42, 0.3, [[0.5, y + 0.12], [1, y - 0.02]], 9); // prettier-ignore
      b.set(1, lamp(0xffb866));
      b.lathe(c * 1.75, s * 1.75, 0.4, 0.28, [[1, y - 0.02], [0.6, y - 0.12]], 9); // prettier-ignore
    }
    b.set(1, INK.black);
    b.box(-0.22, 0.22, 1.4, 2.1, 0.12, 0.36);
    b.beam([0, 2.1, 0.24], [0.02, 6.8, 0.2], 0.04);
  },
  /** Junction boxes and a terminal with a small screen, cables between them. */
  junction(b) {
    for (const [z, h, c] of [
      [-0.9, 1.7, 0x4a5248],
      [0, 1.25, 0x5c4a38],
      [0.95, 2.0, 0x3e464c],
    ] as const) {
      b.set(1, fixed(c));
      b.box(-0.35, 0.3, 0.05, h, z - 0.38, z + 0.38);
      b.set(1, INK.black);
      for (let k = 0; k < 4; k++) b.box(0.3, 0.32, 0.25 + k * 0.12, 0.31 + k * 0.12, z - 0.26, z + 0.26);
    }
    b.set(1, GREEN);
    b.box(0.3, 0.325, 0.86, 1.14, -0.24, 0.24);
    b.set(1, AMBER);
    for (let k = 0; k < 3; k++) b.box(0.3, 0.33, 1.7, 1.78, 0.76 + k * 0.16, 0.84 + k * 0.16);
    b.set(1, INK.black);
    b.beam([0.1, 1.7, -0.9], [0.1, 1.28, 0], 0.07);
    b.beam([0.1, 1.24, 0.1], [0.1, 1.95, 0.9], 0.07);
    b.beam([0.2, 0.05, -1.2], [1.6, 0.05, -1.9], 0.08);
    b.beam([0.2, 0.05, 1.2], [1.5, 0.05, 2.0], 0.06);
  },
  /** Old tiles over the foot of a front, with a door, pipes and a fan. */
  tiles(b) {
    b.set(1, fixed(0x3f5a56));
    b.box(0, 0.1, 0, 3.3, -3, 3);
    for (let i = 0; i < 12; i++)
      for (let k = 0; k < 7; k++) {
        const q = (i * 7 + k * 5 + i * k) % 9;
        if (i > 6 && i < 10 && k < 5) continue;
        if (q === 4) continue;
        b.set(1, fixed([0x5f8a82, 0x567d78, 0x6b948a, 0x4d726c, 0x7a9a86][q % 5]!));
        b.box(0.1, 0.13, 0.05 + k * 0.465, 0.48 + k * 0.465, -2.97 + i * 0.5, -2.52 + i * 0.5);
      }
    b.set(1, fixed(0x2a2320));
    b.box(0.1, 0.16, 0, 2.25, 0.62, 1.9);
    b.set(1, lamp(0xc89a50));
    b.box(0.16, 0.175, 1.3, 2.05, 0.85, 1.67);
    b.set(1, RUST);
    b.beam([0.24, 0, -2.6], [0.24, 3.4, -2.6], 0.14);
    b.beam([0.24, 2.9, -2.6], [0.24, 2.9, 0.3], 0.1);
    b.set(1, INK.dark);
    b.lathe(0.3, -1.2, 0.2, 0.42, [[1, 2.35], [1, 3.05]], 8); // prettier-ignore
  },
  /** The yellow car of some utility. */
  utility(b) {
    b.set(1, fixed(0xc8921a));
    b.prism([[-2.7, 0.45], [2.4, 0.45], [2.75, 0.95], [2.2, 1.35], [1.3, 2.25], [-2.6, 2.3], [-2.75, 1.4]], -1.0, 1.0); // prettier-ignore
    b.set(1, fixed(0x14181c));
    b.quad([2.23, 1.38, -0.85], [2.23, 1.38, 0.85], [1.4, 2.18, 0.8], [1.4, 2.18, -0.8], [0, 1.2, 0]);
    for (const s of [-1, 1]) b.box(0.3, 1.35, 1.35, 2.0, s * 1.01 - 0.01, s * 1.01 + 0.01);
    b.set(1, INK.black);
    for (const x of [-1.7, 1.65]) for (const s of [-1, 1]) b.wheel(x, 0.46, 0.46, s * 0.92 - 0.14, s * 0.92 + 0.14, 10); // prettier-ignore
    b.box(-2.72, 2.72, 0.95, 1.05, -1.03, 1.03);
    for (let k = 0; k < 3; k++) b.box(-2.2 + k * 0.8, -1.7 + k * 0.8, 2.3, 2.55, -0.6, 0.6);
    b.set(1, AMBER);
    b.box(1.0, 1.25, 2.27, 2.42, -0.7, 0.7);
    b.set(1, lamp(0xfff0cc));
    for (const s of [-1, 1]) b.box(2.68, 2.76, 0.86, 1.0, s * 0.72 - 0.2, s * 0.72 + 0.2);
  },
  /** Old sets of the last century one on another, their screens alight, and a birdcage of wires on top. */
  radios(b) {
    const row = (y: number, h: number, n: number, k: number): void => {
      const w = 2.4 / n;
      for (let q = 0; q < n; q++) {
        const z = -1.2 + w * (q + 0.5);
        b.set(1, fixed([0x6a4a30, 0x3a3e44, 0x7a6a4c, 0x4c5a52][(q + k) % 4]!));
        b.box(-0.35, 0.32, y, y + h - 0.03, z - w * 0.47, z + w * 0.47);
        b.set(1, [CYAN, AMBER, GREEN, PINK][(q * 3 + k) % 4]!);
        b.box(0.32, 0.34, y + h * 0.3, y + h * 0.82, z - w * 0.36, z + w * 0.12);
        b.set(1, INK.steel);
        for (const u of [0.35, 0.65])
          b.box(0.32, 0.36, y + h * u, y + h * u + 0.05, z + w * 0.26, z + w * 0.34);
      }
    };
    row(0.02, 0.62, 3, 0);
    row(0.64, 0.48, 4, 1);
    row(1.12, 0.56, 3, 2);
    row(1.68, 0.4, 4, 3);
    b.set(1, INK.steel);
    for (const s of [-1, 1]) b.beam([0, 2.05, 0.3], [0, 2.9, 0.3 + s * 0.45], 0.02);
  },
  litter(b) {
    for (let k = 0; k < 14; k++) {
      const [x, z, h] = [Math.cos(k * 2.4) * 0.35 * Math.sqrt(k), Math.sin(k * 2.4) * 0.35 * Math.sqrt(k), k * 1.3]; // prettier-ignore
      b.set(1, fixed([0x8a8478, 0x5a5650, 0x9a7a50, 0x6a7078][k % 4]!));
      b.beam([x - Math.cos(h) * 0.1, 0.03, z - Math.sin(h) * 0.1], [x + Math.cos(h) * 0.1, 0.03, z + Math.sin(h) * 0.1], 0.05 + 0.03 * (k % 3)); // prettier-ignore
    }
  },

  // ---- signs on the fronts (x is the wall): no two alike
  /** A tall one: five signs under each other. */
  signtall(b) {
    board(b, 0, 5.6, -0.6, 0.6);
    b.set(1, PINK);
    for (let k = 0; k < 5; k++) glyph(b, k + 3, 0.22, 0, 4.45 - k * 1.08, 0.86);
    b.set(1, CYAN);
    for (const s of [-1, 1]) b.box(0.16, 0.2, 0.06, 5.54, s * 0.56 - 0.03, s * 0.56 + 0.03);
  },
  /** A round one: a fish that jumps over a bowl. */
  signfish(b) {
    b.set(1, fixed(0x15161c));
    slab(b, Array.from({ length: 18 }, (_, k): [number, number] => [Math.cos(k * 0.349) * 1.3, 1.3 + Math.sin(k * 0.349) * 1.3]), 0, 0.14); // prettier-ignore
    b.set(1, AMBER);
    for (let k = 0; k < 18; k++) b.beam([0.17, 1.3 + Math.sin(k * 0.349) * 1.2, Math.cos(k * 0.349) * 1.2], [0.17, 1.3 + Math.sin((k + 1) * 0.349) * 1.2, Math.cos((k + 1) * 0.349) * 1.2], 0.07); // prettier-ignore
    b.set(1, CYAN);
    const at = (u: number): [number, number, number] => [
      0.2,
      1.45 + Math.sin(u * Math.PI) * 0.42,
      0.62 - u * 1.1,
    ];
    for (let k = 0; k < 6; k++)
      b.beam(at(k / 6), at((k + 1) / 6), 0.13 + 0.1 * Math.sin(((k + 0.5) / 6) * Math.PI));
    b.beam([0.2, 1.45, 0.62], [0.2, 1.72, 0.82], 0.08);
    b.beam([0.2, 1.45, 0.62], [0.2, 1.25, 0.86], 0.08);
    b.set(1, PINK);
    b.beam([0.2, 0.95, -0.62], [0.2, 0.95, 0.62], 0.08);
    b.beam([0.2, 0.95, -0.62], [0.2, 0.55, -0.32], 0.08);
    b.beam([0.2, 0.95, 0.62], [0.2, 0.55, 0.32], 0.08);
    b.beam([0.2, 0.55, -0.32], [0.2, 0.55, 0.32], 0.08);
  },
  /** A long one with words and an arrow that points down to the door. */
  signlong(b) {
    board(b, 0, 1.15, -2.9, 2.9);
    b.set(1, GREEN);
    words(b, 'NOODLES', 0.22, 0.55, 0.22, 0.7, 0.09);
    b.set(1, AMBER);
    b.beam([0.22, 0.98, -2.2], [0.22, 0.25, -2.2], 0.09);
    for (const s of [-1, 1]) b.beam([0.22, 0.2, -2.2], [0.22, 0.52, -2.2 + s * 0.3], 0.09);
  },
  /** Rooms by the hour: a bed, a moon and stars. */
  signrooms(b) {
    board(b, 0, 2.1, -1.2, 1.2, 0x1a1424);
    b.set(1, VIOLET);
    words(b, 'ROOMS', 0.22, 0, 0.18, 0.5, 0.07);
    b.beam([0.22, 0.95, -0.8], [0.22, 0.95, 0.8], 0.08);
    b.beam([0.22, 0.85, 0.8], [0.22, 1.35, 0.8], 0.08);
    b.beam([0.22, 0.85, -0.8], [0.22, 1.1, -0.8], 0.08);
    b.set(1, AMBER);
    for (let k = 0; k < 6; k++) {
      const [a, c] = [0.9 + k * 0.6, 0.9 + (k + 1) * 0.6];
      b.beam([0.22, 1.6 + Math.sin(a) * 0.3, -0.45 + Math.cos(a) * 0.3], [0.22, 1.6 + Math.sin(c) * 0.3, -0.45 + Math.cos(c) * 0.3], 0.07); // prettier-ignore
    }
  },
  /** A repair shop: a wheel with teeth and two signs. */
  signgear(b) {
    board(b, 0, 1.6, -1.7, 1.7, 0x101a1c);
    b.set(1, CYAN);
    for (let k = 0; k < 10; k++) {
      const a = k * 0.628;
      b.beam([0.22, 0.8 + Math.sin(a) * 0.42, 0.95 + Math.cos(a) * 0.42], [0.22, 0.8 + Math.sin(a + 0.628) * 0.42, 0.95 + Math.cos(a + 0.628) * 0.42], 0.08); // prettier-ignore
      b.beam([0.22, 0.8 + Math.sin(a) * 0.45, 0.95 + Math.cos(a) * 0.45], [0.22, 0.8 + Math.sin(a) * 0.62, 0.95 + Math.cos(a) * 0.62], 0.08); // prettier-ignore
    }
    b.set(1, PINK);
    glyph(b, 21, 0.22, -0.25, 0.32, 0.95);
    glyph(b, 34, 0.22, -1.15, 0.32, 0.95);
  },
  /** A large screen: a sun behind towers, a line of signs that runs under it. */
  skyscreen(b) {
    b.set(1, INK.black);
    b.box(0, 0.25, 0, 5.4, -3.6, 3.6);
    b.set(1, lamp(0x5a1648));
    b.box(0.25, 0.27, 1.0, 5.2, -3.4, 3.4);
    b.set(1, lamp(0xc0421e));
    b.box(0.27, 0.285, 1.0, 2.4, -3.4, 3.4);
    b.set(1, lamp(0xf0a030));
    slab(b, Array.from({ length: 16 }, (_, k): [number, number] => [0.6 + Math.cos(k * 0.3927) * 1.15, 3.1 + Math.sin(k * 0.3927) * 1.15]), 0.285, 0.3); // prettier-ignore
    b.set(1, fixed(0x120c1c));
    for (const [z, w, h] of [[-3.0, 0.7, 2.6], [-2.1, 0.9, 1.6], [-1.0, 0.6, 3.1], [0.0, 0.8, 1.4], [1.0, 0.6, 2.2], [1.9, 1.0, 1.2], [2.9, 0.8, 2.9]] as const) b.box(0.3, 0.32, 1.0, 1.0 + h, z - w / 2, z + w / 2); // prettier-ignore
    b.set(1, CYAN);
    for (let k = 0; k < 8; k++) glyph(b, k * 7 + 50, 0.31, 2.95 - k * 0.84, 0.2, 0.58);
  },
};
