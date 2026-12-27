// Casino Royale (docs/film-shoots.md E): what stood before the Danube House that night, and what turned the Ministry of
// Transport into Miami. The banners carry our own figure and no name of the show.
import { fixed, lamp } from '../../agents/geo-builder';
import { words } from './ballerina';
import { type Draw, INK, slab } from './shapes';

const ROCK = [0x6e6a66, 0x7d7873, 0x5e5b59];
const CLOTH = fixed(0x1c1420);
const FLESH = fixed(0xb8402e);
const BONE = fixed(0xe8dcc4);

/** A figure without skin, `s` tall, on a cloth at x: strokes for limbs, ribs in light. */
function figure(b: Parameters<Draw>[0], x: number, z: number, y: number, s: number): void {
  const P = (u: number, v: number): [number, number, number] => [x, y + v * s, z - u * s];
  b.set(1, FLESH);
  b.beam(P(0, 0.5), P(0, 0.82), 0.17 * s);
  for (const k of [-1, 1]) {
    b.beam(P(0.06 * k, 0.5), P(0.13 * k, 0.26), 0.085 * s);
    b.beam(P(0.13 * k, 0.26), P(0.08 * k, 0.02), 0.065 * s);
    b.beam(P(0.09 * k, 0.8), P(0.25 * k, 0.68), 0.055 * s);
  }
  b.beam(P(0.25, 0.68), P(0.3, 0.92), 0.045 * s);
  b.beam(P(-0.25, 0.68), P(-0.2, 0.48), 0.045 * s);
  slab(b, Array.from({ length: 10 }, (_, k): [number, number] => [z + Math.cos((k / 5) * Math.PI) * 0.055 * s, y + (0.93 + Math.sin((k / 5) * Math.PI) * 0.075) * s]), x - 0.03, x + 0.05); // prettier-ignore
  b.set(1, BONE);
  for (let k = 0; k < 4; k++) b.beam([x + 0.09 * s, y + (0.62 + k * 0.05) * s, z - 0.06 * s], [x + 0.09 * s, y + (0.62 + k * 0.05) * s, z + 0.06 * s], 0.014 * s); // prettier-ignore
}

export const CASINO: Record<string, Draw> = {
  /** The fountain of boulders between the two houses. */
  boulders(b) {
    b.set(1, fixed(0x55585c));
    b.lathe(0, 0, 1.75, 1.75, [[1, 0], [1, 0.26], [0.92, 0.28]], 14); // prettier-ignore
    b.set(1, fixed(0x202a30));
    b.lathe(0, 0, 1.6, 1.6, [[1, 0.285], [0.9, 0.29]], 14); // prettier-ignore
    for (const [x, z, r, h, c] of [
      [0, 0, 0.72, 1.1, 0],
      [0.85, 0.5, 0.5, 0.62, 1],
      [-0.7, 0.75, 0.55, 0.7, 2],
      [-0.55, -0.85, 0.6, 0.8, 1],
      [0.7, -0.75, 0.45, 0.55, 2],
    ] as const) {
      // prettier-ignore
      b.set(1, fixed(ROCK[c]!));
      b.lathe(x, z, r, r * 0.85, [[0.8, 0.2], [1, 0.2 + h * 0.4], [0.75, 0.2 + h * 0.8], [0.25, 0.2 + h]], 7); // prettier-ignore
    }
  },
  /** A street lamp with one round globe. */
  globelamp(b) {
    b.set(1, INK.dark);
    b.lathe(0, 0, 0.09, 0.09, [[1.6, 0], [1.6, 0.2], [1, 0.3], [0.8, 3.6], [1.6, 3.7]], 8); // prettier-ignore
    b.set(1, lamp(0xf4f6ff));
    b.lathe(0, 0, 0.3, 0.3, [[0.35, 3.7], [0.85, 3.84], [1, 4.02], [0.85, 4.2], [0.3, 4.33]], 12); // prettier-ignore
  },
  /** The flat canopy over the recessed door, lit from below. */
  flatcanopy(b) {
    b.set(1, INK.dark);
    b.box(0, 2.4, 3.05, 3.3, -2.6, 2.6);
    b.set(1, lamp(0xf0f3fa));
    for (const z of [-1.6, 0, 1.6]) b.box(0.4, 2.1, 3.02, 3.05, z - 0.35, z + 0.35);
  },
  /** The tall cloth over the middle door: a figure, and the name of the city. */
  bodybanner(b) {
    b.set(1, INK.steel);
    b.beam([0, 12.6, -2.35], [0, 12.6, 2.35], 0.1);
    b.set(1, CLOTH);
    b.box(-0.03, 0.03, 0.3, 12.55, -2.2, 2.2);
    b.set(1, fixed(0x5c2a5a));
    b.box(0.03, 0.045, 0.3, 2.4, -2.2, 2.2);
    figure(b, 0.12, 0, 3.0, 8.4);
    b.set(1, lamp(0xffe0b0));
    words(b, 'MIAMI', 0.1, 0, 0.75, 1.1, 0.16);
  },
  tallbanner(b) {
    b.set(1, INK.steel);
    b.beam([0, 9.1, -0.9], [0, 9.1, 0.9], 0.08);
    b.set(1, CLOTH);
    b.box(-0.03, 0.03, 0.2, 9.05, -0.8, 0.8);
    b.set(1, lamp(0xff8a5a));
    'BODIES'.split('').forEach((c, k) => words(b, c, 0.08, 0, 7.6 - k * 1.25, 0.95, 0.13));
  },
  longbanner(b) {
    b.set(1, CLOTH);
    b.box(-0.03, 0.03, 0.9, 2.2, -4.2, 4.2);
    b.set(1, INK.steel);
    for (const z of [-4.1, 0, 4.1]) b.beam([-0.06, 0, z], [-0.06, 2.25, z], 0.07);
    b.set(1, lamp(0xffd9b0));
    words(b, 'THE HUMAN BODY', 0.08, 0.3, 1.25, 0.62, 0.09);
  },
  /** An American taxi. */
  yellowcab(b) {
    b.set(1, fixed(0xe8a812));
    b.prism([[-2.6, 0.34], [2.6, 0.34], [2.66, 0.62], [2.5, 0.9], [-2.55, 0.94], [-2.66, 0.62]], -0.95, 0.95); // prettier-ignore
    b.taper(-1.5, 0.95, 0.93, 1.44, -0.86, 0.86, 0.72, 0.84);
    b.set(1, fixed(0x1a2026));
    for (const s of [-1, 1]) {
      const at = (x: number, y: number): [number, number, number] => [
        x,
        y,
        s * (0.875 - ((y - 0.93) / 0.51) * 0.13),
      ];
      b.quad(at(-1.25, 0.97), at(-0.36, 0.97), at(-0.36, 1.37), at(-1.02, 1.37), [-0.3, 1, 0]);
      b.quad(at(-0.26, 0.97), at(0.74, 0.97), at(0.48, 1.37), at(-0.26, 1.37), [-0.3, 1, 0]);
    }
    b.quad([0.965, 0.97, -0.76], [0.965, 0.97, 0.76], [0.66, 1.4, 0.66], [0.66, 1.4, -0.66], [0, 1, 0]);
    b.quad([-1.52, 0.97, -0.76], [-1.52, 0.97, 0.76], [-1.2, 1.4, 0.66], [-1.2, 1.4, -0.66], [0, 1, 0]);
    b.set(1, INK.black);
    for (const s of [-1, 1]) for (let k = 0; k < 14; k++) b.box(-1.9 + k * 0.28, -1.76 + k * 0.28, 0.66 + 0.07 * (k % 2), 0.73 + 0.07 * (k % 2), s * 0.955 - 0.006, s * 0.955 + 0.006); // prettier-ignore
    for (const x of [-1.6, 1.62]) for (const s of [-1, 1]) b.wheel(x, 0.33, 0.33, s * 0.86 - 0.1, s * 0.86 + 0.1, 12); // prettier-ignore
    b.set(1, INK.steel);
    for (const s of [-1, 1]) b.box(s * 2.68 - 0.06, s * 2.68 + 0.06, 0.4, 0.54, -0.94, 0.94);
    b.box(2.64, 2.68, 0.6, 0.78, -0.45, 0.45);
    b.set(1, lamp(0xfff0cc));
    for (const s of [-1, 1]) b.box(2.62, 2.7, 0.6, 0.78, s * 0.7 - 0.16, s * 0.7 + 0.16);
    b.set(1, lamp(0xc01810));
    for (const s of [-1, 1]) b.box(-2.7, -2.63, 0.62, 0.78, s * 0.72 - 0.17, s * 0.72 + 0.17);
    b.set(1, lamp(0xffe9b0));
    b.box(-0.42, -0.1, 1.46, 1.64, -0.42, 0.42);
  },
  /** A lamp on a lift, turned to the windows of a house: the light one sees from outside when they film within. */
  windowlight(b) {
    b.set(1, INK.gold);
    b.box(-1.1, 1.1, 0.35, 0.95, -0.7, 0.7);
    b.set(1, INK.black);
    for (const x of [-0.8, 0.8]) for (const s of [-1, 1]) b.wheel(x, 0.32, 0.32, s * 0.72 - 0.1, s * 0.72 + 0.1, 10); // prettier-ignore
    b.set(1, INK.steel);
    for (let k = 0; k < 4; k++) for (const s of [-1, 1]) {
      const y = 0.95 + k * 1.05;
      b.beam([-0.8, y, s * 0.4], [0.8, y + 1.05, s * 0.4], 0.07);
      b.beam([0.8, y, s * 0.4], [-0.8, y + 1.05, s * 0.4], 0.07);
    } // prettier-ignore
    b.set(1, INK.gold);
    b.box(-1.0, 1.0, 5.15, 5.27, -0.62, 0.62);
    b.set(1, INK.steel);
    for (const s of [-1, 1]) {
      b.beam([-1.0, 6.2, s * 0.6], [1.0, 6.2, s * 0.6], 0.05);
      for (const x of [-1, 1]) b.beam([x, 5.2, s * 0.6], [x, 6.2, s * 0.6], 0.05);
    }
    b.set(1, INK.dark);
    b.box(0.25, 0.75, 5.5, 6.5, -0.5, 0.5);
    b.set(1, lamp(0xf2f5ff));
    b.box(0.75, 0.8, 5.58, 6.42, -0.44, 0.44);
  },
  /** Cables over a pavement, under their rubber ramp. */
  cableramp(b) {
    b.set(1, INK.black);
    b.prism([[-0.3, 0], [0.3, 0], [0.12, 0.07], [-0.12, 0.07]], -2, 2); // prettier-ignore
    b.set(1, INK.gold);
    b.box(-0.1, 0.1, 0.07, 0.1, -1.98, 1.98);
  },
};
