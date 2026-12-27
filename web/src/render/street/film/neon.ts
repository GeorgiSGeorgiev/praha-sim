// What makes the sets of the series set in 2099 known at first sight (user 2026-12-27: "the cyberpunk sets"): a police
// car that flies (it hangs from a crane, as on a set), a tower of moving pictures, a noodle bar, a station of ribbed
// metal. All signs are strokes, no writing and no brand.
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';
import { type Draw, INK, props, slab } from './shapes';

const PINK = lamp(0xff2f8f);
const CYAN = lamp(0x36e6ff);
const AMBER = lamp(0xffa02e);
const VIOLET = lamp(0x9b5cff);
const HULL = fixed(0x2c3440);

/** Strokes in a square of side `s`, that look like a sign and say nothing. */
function strokes(b: GeoBuilder, x: number, y: number, z: number, s: number, k: number): void {
  const t = s * 0.09;
  const bar = (z0: number, z1: number, y0: number, y1: number): void =>
    b.box(x, x + 0.03, y + y0 * s, y + y1 * s + t, z + z0 * s, z + z1 * s + t);
  bar(-0.45, 0.4, 0.75, 0.75);
  if (k % 2) bar(-0.05, -0.05, 0.05, 0.66);
  else {
    bar(-0.4, -0.4, 0.05, 0.6);
    bar(0.3, 0.3, 0.05, 0.6);
  }
  bar(-0.25, 0.15, k % 3 ? 0.4 : 0.22, k % 3 ? 0.4 : 0.22);
  if (k % 3 === 1) bar(-0.45, 0.4, 0, 0);
}

export const NEON: Record<string, Draw> = {
  spinner(b) {
    // the crane: a mast on a base, an arm, two ropes
    b.set(1, fixed(0xc77f1e));
    b.box(-6.6, -4.6, 0.1, 0.8, -1.1, 1.1);
    b.set(1, INK.black);
    for (const x of [-6.2, -5.0])
      for (const s of [-1, 1]) b.wheel(x, 0.4, 0.4, s * 1.2 - 0.12, s * 1.2 + 0.12);
    b.set(1, fixed(0xc77f1e));
    b.beam([-5.6, 0.8, 0], [-5.6, 8.2, 0], 0.34);
    b.beam([-6.6, 8.2, 0], [1.2, 9.0, 0], 0.26);
    b.set(1, INK.grey);
    b.box(-7.0, -6.3, 7.7, 8.4, -0.4, 0.4);
    b.set(1, INK.black);
    for (const x of [-1.1, 1.0]) b.beam([x, 6.75, 0], [x, 8.75, 0], 0.03);
    // the car itself, 5.5 m up
    const Y = 5.4;
    b.set(1, HULL);
    b.prism([[-2.4, Y + 0.35], [-1.9, Y + 0.12], [1.9, Y + 0.12], [2.7, Y + 0.38], [1.5, Y + 0.72], [-2.3, Y + 0.85]], -0.95, 0.95); // prettier-ignore
    b.set(1, fixed(0x0f1720));
    b.prism([[1.35, Y + 0.76], [0.45, Y + 1.32], [-0.9, Y + 1.36], [-1.7, Y + 0.83]], -0.68, 0.68); // prettier-ignore
    b.set(1, HULL);
    for (const s of [-1, 1]) {
      b.prism([[0.9, Y + 0.1], [2.3, Y + 0.1], [2.5, Y + 0.5], [0.9, Y + 0.62]], s * 1.22 - 0.24, s * 1.22 + 0.24); // prettier-ignore
      b.prism([[-2.3, Y + 0.1], [-1.1, Y + 0.1], [-1.1, Y + 0.62], [-2.3, Y + 0.72]], s * 1.22 - 0.24, s * 1.22 + 0.24); // prettier-ignore
      b.set(1, CYAN);
      b.box(1.1, 2.2, Y + 0.05, Y + 0.09, s * 1.22 - 0.18, s * 1.22 + 0.18);
      b.box(-2.2, -1.2, Y + 0.05, Y + 0.09, s * 1.22 - 0.18, s * 1.22 + 0.18);
      b.box(2.5, 2.56, Y + 0.3, Y + 0.42, s * 0.62 - 0.22, s * 0.62 + 0.22);
      b.set(1, lamp(0xff3020));
      b.box(-2.42, -2.38, Y + 0.5, Y + 0.68, s * 0.6 - 0.28, s * 0.6 + 0.28);
      b.set(1, HULL);
    }
    b.set(1, INK.black);
    b.box(-0.55, -0.15, Y + 1.36, Y + 1.41, -0.6, 0.6);
    b.set(1, lamp(0x2f6bff));
    b.box(-0.5, -0.2, Y + 1.41, Y + 1.53, -0.56, -0.06);
    b.set(1, lamp(0xff2a3a));
    b.box(-0.5, -0.2, Y + 1.41, Y + 1.53, 0.06, 0.56);
  },
  /** A tower with a moving picture: mask 1 and 2 are its two pictures. */
  advert(b) {
    b.set(1, INK.black);
    b.box(-0.5, 0, 0.5, 9.2, -2.6, 2.6);
    for (const s of [-1, 1]) b.box(-0.45, -0.1, 0, 0.5, s * 2.1 - 0.2, s * 2.1 + 0.2);
    b.set(1, INK.grey);
    for (const y of [0.45, 9.2]) b.box(-0.55, 0.05, y, y + 0.1, -2.7, 2.7);
    for (const s of [-1, 1]) b.box(-0.55, 0.05, 0.55, 9.2, s * 2.65 - 0.05, s * 2.65 + 0.05);
    // a carp among circles
    b.set(1, lamp(0x3a0f4a), 1);
    b.box(0, 0.03, 0.8, 9, -2.4, 2.4);
    b.set(1, lamp(0xff6a2a), 1);
    slab(b, [[-1.5, 5.2], [0.2, 3.6], [1.3, 4.6], [0.4, 6.2], [-0.6, 6.3]], 0.05, 0.08); // prettier-ignore
    slab(b, [[-1.35, 5.4], [-2.2, 6.6], [-0.9, 6.1]], 0.05, 0.08); // prettier-ignore
    b.set(1, lamp(0xfff0d0), 1);
    slab(b, [[0.5, 4.4], [0.9, 4.4], [0.9, 4.8], [0.5, 4.8]], 0.1, 0.13); // prettier-ignore
    b.set(1, PINK, 1);
    for (let k = 0; k < 5; k++) strokes(b, 0.05, 7.3 - (k % 2) * 0.1, -1.9 + k * 0.92, 0.75, k);
    b.set(1, CYAN, 1);
    for (let k = 0; k < 3; k++) b.box(0.05, 0.08, 1.3 + k * 0.5, 1.42 + k * 0.5, -2 + k * 0.3, 1.8 - k * 0.5);
    // an eye
    b.set(1, lamp(0x07304a), 2);
    b.box(0, 0.03, 0.8, 9, -2.4, 2.4);
    b.set(1, lamp(0xf2f6ff), 2);
    slab(b, [[-2.1, 5], [-0.9, 4.1], [0.9, 4.1], [2.1, 5], [0.9, 5.9], [-0.9, 5.9]], 0.05, 0.08); // prettier-ignore
    b.set(1, lamp(0x20b0a0), 2);
    disc(b, 0.1, 0.13, 5, 0, 0.82);
    b.set(1, lamp(0x061018), 2);
    disc(b, 0.15, 0.18, 5, 0, 0.36);
    b.set(1, AMBER, 2);
    for (let k = 0; k < 4; k++) strokes(b, 0.05, 1.5, -1.7 + k * 1.1, 0.9, k + 1);
    b.set(1, VIOLET, 2);
    for (let k = 0; k < 4; k++) b.box(0.05, 0.08, 7 + k * 0.35, 7.1 + k * 0.35, -1.9, 1.9 - k * 0.7);
    b.optional = 0;
    props(b, -0.5, 2.2, 8);
  },
  noodles(b) {
    b.set(1, fixed(0x23262d));
    b.box(-0.6, 0.6, 0, 1.0, -2.6, 2.6);
    b.box(-2.0, -1.9, 0, 2.9, -2.8, 2.8);
    b.set(1, INK.steel);
    b.box(-0.7, 0.8, 1.0, 1.06, -2.7, 2.7);
    b.set(1, INK.black);
    for (const z of [-2.7, 2.7]) for (const x of [-1.85, 0.95]) b.beam([x, 0, z], [x, 2.9, z], 0.09);
    b.set(1, fixed(0x3a1f2c));
    b.box(-2.1, 1.3, 2.9, 3.05, -2.95, 2.95);
    // strips of cloth over the counter, a row of paper lamps
    for (let k = 0; k < 7; k++) {
      b.set(1, k % 2 ? fixed(0xb02a2a) : fixed(0x23305a));
      b.box(1.0, 1.03, 2.35, 2.9, -2.6 + k * 0.76, -1.98 + k * 0.76);
    }
    b.set(1, lamp(0xff5a2a));
    for (let k = 0; k < 6; k++) b.lathe(1.35, -2.4 + k * 0.96, 0.17, 0.17, [[0.5, 2.3], [1, 2.42], [1, 2.6], [0.5, 2.72]], 8); // prettier-ignore
    // the bowl of light on the roof
    b.set(1, CYAN);
    slab(b, [[-1, 3.9], [1, 3.9], [0.6, 3.25], [-0.6, 3.25]], 0.9, 0.96); // prettier-ignore
    b.set(1, AMBER);
    for (const z of [-0.5, 0, 0.5]) b.beam([0.93, 4.0, z], [0.93, 4.65, z + 0.2], 0.06);
    b.beam([0.93, 3.95, 0.5], [0.93, 5.0, 1.4], 0.05);
    b.set(1, PINK);
    for (let k = 0; k < 2; k++)
      for (const s of [-1, 1]) strokes(b, 0.92, 3.3, s * (1.5 + k * 0.85), 0.7, k + 2);
    b.set(1, CYAN);
    b.box(0.6, 0.63, 0.2, 0.26, -2.5, 2.5);
    b.set(1, PINK);
    b.box(0.6, 0.63, 0.7, 0.76, -2.5, 2.5);
    // pots, bowls, stools; a small folded animal of paper stands at the end
    b.set(1, INK.steel);
    for (const z of [-1.6, -0.9]) b.lathe(-0.3, z, 0.26, 0.26, [[1, 1.06], [1, 1.4]], 9); // prettier-ignore
    b.set(1, INK.white);
    for (const z of [0, 0.8, 1.6]) b.lathe(0.45, z, 0.13, 0.13, [[0.5, 1.06], [1, 1.17]], 8); // prettier-ignore
    b.set(1, lamp(0xdfe8f2));
    slab(b, [[2.2, 1.06], [2.27, 1.06], [2.35, 1.2], [2.2, 1.22]], 0.4, 0.45); // prettier-ignore
    slab(b, [[2.42, 1.06], [2.48, 1.06], [2.5, 1.22], [2.36, 1.2]], 0.4, 0.45); // prettier-ignore
    slab(b, [[2.46, 1.24], [2.56, 1.33], [2.48, 1.46]], 0.4, 0.45); // prettier-ignore
    for (const z of [-2, -1, 0, 1, 2]) {
      b.set(1, INK.black);
      b.beam([1.45, 0, z], [1.45, 0.6, z], 0.06);
      b.set(1, INK.red);
      b.lathe(1.45, z, 0.19, 0.19, [[1, 0.6], [1, 0.68]], 9); // prettier-ignore
    }
  },
  /** A station: ribbed metal with rows of domes, a board, a white edge, the front of a train. */
  station(b) {
    const metal = fixed(0xb58a4a);
    const dome = fixed(0xe0bd7a);
    b.set(1, fixed(0x3a3d42));
    b.box(-2.6, 2.6, 0, 0.35, -6, 6);
    b.set(1, INK.white);
    b.box(2.1, 2.3, 0.35, 0.365, -6, 6);
    b.set(1, AMBER);
    b.box(2.6, 2.63, 0.12, 0.2, -6, 6);
    for (let k = 0; k < 6; k++) {
      const z = -5 + k * 2;
      b.set(1, metal);
      b.box(-2.7, -2.5, 0.35, 3.7, z - 0.96, z + 0.96);
      b.set(1, dome);
      for (let i = 0; i < 3; i++)
        for (let q = 0; q < 5; q++) knob(b, -2.5, 0.75 + q * 0.62, z - 0.62 + i * 0.62, 0.23);
    }
    b.set(1, fixed(0x26282d));
    b.prism([[-2.75, 3.7], [-2.4, 3.7], [-0.4, 4.5], [-0.6, 4.8], [-2.75, 3.95]], -6, 6); // prettier-ignore
    b.prism([[-0.4, 4.5], [1.7, 4.6], [1.7, 4.85], [-0.6, 4.8]], -6, 6); // prettier-ignore
    for (const [z, c] of [
      [-4.5, PINK],
      [-1.5, CYAN],
      [1.5, PINK],
      [4.5, CYAN],
    ] as const) {
      b.set(1, c);
      b.box(1.7, 1.74, 4.66, 4.78, z - 1.3, z + 1.3);
    }
    // the board: strokes of a script nobody reads
    b.set(1, INK.black);
    b.box(0.5, 0.75, 3.1, 4.0, -2.2, 2.2);
    for (const z of [-1.8, 1.8]) b.beam([0.6, 4.0, z], [0.6, 4.6, z], 0.06);
    b.set(1, AMBER);
    for (let k = 0; k < 5; k++) strokes(b, 0.76, 3.28, -1.7 + k * 0.85, 0.55, k);
    // drinks behind a glowing front, a bench
    b.set(1, INK.dark);
    b.box(-2.45, -1.7, 0.35, 2.4, 4.2, 5.3);
    b.set(1, lamp(0x9fe8ff));
    b.box(-1.7, -1.67, 0.9, 2.3, 4.28, 5.22);
    for (let i = 0; i < 3; i++)
      for (let q = 0; q < 4; q++) {
        b.set(1, [PINK, AMBER, VIOLET][(i + q) % 3]!);
        b.box(-1.66, -1.62, 1.05 + i * 0.4, 1.28 + i * 0.4, 4.36 + q * 0.21, 4.46 + q * 0.21);
      }
    b.set(1, INK.steel);
    b.box(-2.2, -1.7, 0.78, 0.86, -4.8, -2.6);
    for (const z of [-4.5, -2.9]) b.box(-2.1, -1.8, 0.35, 0.78, z - 0.05, z + 0.05);
    props(b, -2.75, 5.6, 3.7);
  },
  /** An umbrella, upright from the hand before the chest; mask 1: its stick glows, 2: a plain one. */
  lightbrella(b) {
    const stick = (r: number): void => b.beam([0.27, 1.0, 0.155], [0.16, 2.12, 0.14], r);
    b.set(1, CYAN, 1);
    stick(0.026);
    b.set(1, fixed(0x23272c), 2);
    stick(0.018);
    b.set(1, fixed(0x1a2530), 0);
    b.lathe(0.16, 0.14, 0.54, 0.54, [[1, 1.84], [0.88, 1.95], [0.52, 2.06], [0.05, 2.12]], 9); // prettier-ignore
  },
};

function disc(b: GeoBuilder, x0: number, x1: number, y: number, z: number, r: number): void {
  slab(b, Array.from({ length: 16 }, (_, k): [number, number] => [z + Math.cos((k / 8) * Math.PI) * r, y + Math.sin((k / 8) * Math.PI) * r]), x0, x1); // prettier-ignore
}

/** A shallow dome on a wall. */
function knob(b: GeoBuilder, x: number, y: number, z: number, r: number): void {
  const N = 8;
  const at = (k: number, q: number, d: number): [number, number, number] => [
    x + d,
    y + Math.sin((k / N) * 2 * Math.PI) * q,
    z + Math.cos((k / N) * 2 * Math.PI) * q,
  ];
  for (let k = 0; k < N; k++) {
    b.quad(at(k, r, 0), at(k + 1, r, 0), at(k + 1, r * 0.6, 0.09), at(k, r * 0.6, 0.09), [x - 0.1, y, z]);
    b.tri(at(k, r * 0.6, 0.09), at(k + 1, r * 0.6, 0.09), [x + 0.12, y, z], [x - 0.1, y, z]);
  }
}
