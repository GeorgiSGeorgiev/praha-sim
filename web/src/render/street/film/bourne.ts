// The Bourne Identity (docs/film-shoots.md C): what turned Prague into Zurich. The bench by the river, a post with the
// flag of the city's part in the film, German street plates, the brass plates of the bank.
import { fixed, lamp } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

const SNOW = fixed(0xe9eef4);
const SLAT = fixed(0x4a2a22);
const PLATE = fixed(0xf0efe8);

export const BOURNE: Record<string, Draw> = {
  /** A park bench seen from behind: the top slat green, the others red-brown, snow on it. Its front is +x. */
  riverbench(b) {
    b.set(1, fixed(0xb8b2a6));
    for (const z of [-0.72, 0.72]) {
      b.box(-0.3, 0.32, 0, 0.42, z - 0.05, z + 0.05);
      b.beam([-0.26, 0.4, z], [-0.42, 0.98, z], 0.08);
    }
    b.set(1, SLAT);
    for (const x of [-0.18, 0.02, 0.22]) b.box(x - 0.08, x + 0.08, 0.42, 0.47, -0.95, 0.95);
    for (const [x, y] of [[-0.31, 0.58], [-0.35, 0.74]] as const) b.box(x - 0.03, x + 0.03, y - 0.06, y + 0.06, -0.95, 0.95); // prettier-ignore
    b.set(1, fixed(0x3f7a48));
    b.box(-0.42, -0.36, 0.85, 0.97, -0.95, 0.95);
    b.set(1, SNOW);
    b.box(-0.44, -0.34, 0.97, 1.02, -0.93, 0.93);
    b.box(-0.24, 0.28, 0.47, 0.5, 0.42, 0.93);
  },
  /** A red square with a white cross on a post, a white plate under it. */
  crossign(b) {
    b.set(1, INK.steel);
    b.beam([0, 0, 0], [0, 3.0, 0], 0.07);
    b.set(1, fixed(0xc81e24));
    b.box(0.04, 0.08, 2.2, 2.95, -0.375, 0.375);
    b.set(1, INK.white);
    b.box(0.08, 0.095, 2.5, 2.65, -0.24, 0.24);
    b.box(0.08, 0.095, 2.33, 2.82, -0.075, 0.075);
    b.set(1, PLATE);
    b.box(0.04, 0.08, 1.72, 2.1, -0.75, 0.75);
    b.set(1, INK.black);
  },
  /** A street plate on a wall. */
  strassenschild(b) {
    b.set(1, fixed(0x1f3f86));
    b.box(0, 0.04, 2.75, 3.2, -1.35, 1.35);
    b.set(1, INK.white);
    b.box(0.04, 0.05, 2.79, 2.81, -1.31, 1.31);
    b.box(0.04, 0.05, 3.14, 3.16, -1.31, 1.31);
  },
  brassplate(b) {
    b.set(1, INK.gold);
    b.box(0, 0.05, 1.35, 1.95, -0.34, 0.34);
  },
  /** A wrought lantern on a wall. */
  walllantern(b) {
    b.set(1, INK.black);
    b.box(0, 0.06, 2.6, 3.2, -0.08, 0.08);
    b.beam([0.03, 3.1, 0], [0.5, 3.2, 0], 0.05);
    b.lathe(0.5, 0, 0.19, 0.19, [[1, 3.05], [0.2, 3.22]], 6); // prettier-ignore
    b.lathe(0.5, 0, 0.12, 0.12, [[0.5, 2.5], [1, 2.55]], 6); // prettier-ignore
    b.set(1, INK.warm);
    b.lathe(0.5, 0, 0.17, 0.17, [[0.65, 2.55], [1, 3.05]], 6); // prettier-ignore
  },
  /** The tall carved door in its stone frame. */
  embassydoor(b) {
    b.set(1, fixed(0xb8ae9a));
    for (const s of [-1, 1]) b.box(0, 0.22, 0, 3.7, s * 1.35 - 0.22, s * 1.35 + 0.22);
    b.box(0, 0.26, 3.7, 4.1, -1.7, 1.7);
    b.box(0, 0.36, 4.1, 4.22, -1.8, 1.8);
    b.set(1, fixed(0x3a2418));
    b.box(0, 0.08, 0.02, 3.7, -1.13, 0);
    b.set(1, fixed(0x4e3220));
    for (const [y0, y1] of [[0.25, 1.0], [1.15, 2.3], [2.45, 3.4]] as const) b.box(0.08, 0.13, y0, y1, -0.94, -0.18); // prettier-ignore
    // (behind the other leaf it is dark)
    b.set(1, fixed(0x0b0a0a));
    b.box(0, 0.04, 0.02, 3.7, 0, 1.13);
  },
  /** Its other leaf, hung at the origin along +x, the street on its +z side when it is shut. */
  embassyleaf(b) {
    b.set(1, fixed(0x3a2418));
    b.box(0, 1.13, 0.04, 3.66, -0.03, 0.02);
    b.set(1, fixed(0x4e3220));
    for (const [y0, y1] of [[0.25, 1.0], [1.15, 2.3], [2.45, 3.4]] as const) b.box(0.19, 0.95, y0, y1, 0.02, 0.06); // prettier-ignore
    b.set(1, INK.gold);
    b.box(0.95, 1.05, 1.04, 1.12, 0.02, 0.13);
  },
  /** On the old red car: one wing of another colour, the black roof hatch, snow. */
  minitrim(b) {
    b.set(1, fixed(0x1c2234));
    b.box(0.85, 1.5, 0.48, 0.86, 0.62, 0.76);
    b.set(1, INK.black);
    b.box(-0.62, 0.12, 1.37, 1.41, -0.4, 0.4);
    b.set(1, SNOW);
    b.box(-0.98, -0.66, 1.36, 1.42, -0.42, 0.42);
    b.box(0.9, 1.4, 0.87, 0.92, -0.5, 0.3);
    b.set(1, fixed(0x7a3a20));
    b.box(-1.2, -0.9, 0.42, 0.56, -0.765, -0.755);
  },
  /** Prints and tracks in the snow. */
  tracks(b) {
    b.set(1, fixed(0x8d99a8));
    for (let k = 0; k < 16; k++) {
      const [x, z] = [-3.9 + k * 0.5, (k % 2 ? 0.11 : -0.11) + 0.12 * Math.sin(k * 0.7)];
      b.box(x - 0.13, x + 0.13, 0.03, 0.036, z - 0.05, z + 0.05);
    }
  },
  /** A lawn or pavement under thin snow. */
  snowfield(b) {
    b.set(1, fixed(0xc9d2dd));
    b.lathe(0, 0, 3.4, 2.2, [[1, 0.005], [0.9, 0.022], [0.5, 0.03]], 11); // prettier-ignore
    b.lathe(2.6, 1.7, 1.8, 1.3, [[1, 0.006], [0.8, 0.026]], 9); // prettier-ignore
    b.lathe(-2.8, 1.2, 1.5, 1.6, [[1, 0.007], [0.8, 0.024]], 9); // prettier-ignore
  },
  /** The blue beacon of a police car on its roof bar. */
  beacon(b) {
    b.set(1, lamp(0x2a5cff));
    b.box(-0.12, 0.12, 1.45, 1.58, -0.5, 0.5);
  },
};
