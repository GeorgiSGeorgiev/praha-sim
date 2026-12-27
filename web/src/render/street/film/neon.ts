// Blade Runner 2099, the larger things: a police car that flies (it hangs from a crane, as on a set), a noodle bar, an
// umbrella. All signs are strokes, no writing and no brand.
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';
import { type Draw, INK, slab } from './shapes';

const PINK = lamp(0xff2f8f);
const CYAN = lamp(0x36e6ff);
const AMBER = lamp(0xffa02e);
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
