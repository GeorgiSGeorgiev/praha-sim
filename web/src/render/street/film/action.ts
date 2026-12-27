// What makes the sets of the winter film and of the stunt film known at first sight (user 2026-12-27): the palace wall
// he climbs down with the red bag below; the rail he rides on a waiter's tray, the club with its flames, the table
// under the sniper, the boat without a crew and the parachute. After descriptions (data/curated/film_scenes.B.yaml).
import { fixed, lamp } from '../../agents/geo-builder';
import { type Draw, glass, INK, props, slab, table } from './shapes';

const SNOW = fixed(0xf4f6f8);
const PALE = fixed(0xd9cfb8);
const TRIM = fixed(0xf0e8d6);
const BRICK = fixed(0x2a2326);

export const ACTION: Record<string, Draw> = {
  palacewall(b) {
    b.set(1, PALE);
    b.box(-0.6, 0, 0, 9, -4, 4);
    b.set(1, TRIM);
    b.box(0, 0.12, 0, 0.9, -4, 4);
    b.box(0, 0.5, 5.35, 5.6, -4, 4); // the ledge built on for the film
    b.box(0, 0.35, 8.6, 9.1, -4.1, 4.1);
    for (const z of [-2.6, 0, 2.6])
      for (const y of [1.7, 6.1]) {
        b.set(1, fixed(0x2c343c));
        b.box(0, 0.03, y, y + 1.9, z - 0.55, z + 0.55);
        b.set(1, TRIM);
        for (const s of [-1, 1]) b.box(0, 0.14, y - 0.1, y + 2, z + s * 0.68 - 0.13, z + s * 0.68 + 0.13);
        b.box(0, 0.22, y - 0.25, y - 0.1, z - 0.9, z + 0.9);
        slab(b, [[z - 0.95, y + 2], [z + 0.95, y + 2], [z, y + 2.5]], 0, 0.26); // prettier-ignore
        b.set(1, SNOW);
        b.box(0.02, 0.2, y - 0.1, y - 0.03, z - 0.5, z + 0.5);
      }
    // the way out over the roof: a platform with rails, snow on it
    b.set(1, INK.black);
    b.box(0.35, 1.5, 5.62, 5.7, -3.9, -1.7);
    for (const z of [-3.86, -2.8, -1.74]) b.beam([1.46, 5.7, z], [1.46, 6.7, z], 0.05);
    b.beam([1.46, 6.68, -3.88], [1.46, 6.68, -1.72], 0.05);
    b.beam([1.46, 6.2, -3.88], [1.46, 6.2, -1.72], 0.035);
    for (const z of [-3.6, -2]) b.beam([0.02, 4.4, z], [1.35, 5.6, z], 0.08);
    b.set(1, SNOW);
    b.box(0.4, 1.42, 5.7, 5.8, -3.8, -1.8);
    b.box(0.02, 0.46, 5.6, 5.68, -1.6, 3.95);
    props(b, -0.6, 3.6, 8);
  },
  snow(b) {
    b.set(1, SNOW);
    b.lathe(0, 0, 1, 1, [[1, 0.012], [0.86, 0.05], [0.4, 0.09], [0.05, 0.1]], 11); // prettier-ignore
  },
  snowgun(b) {
    b.set(1, fixed(0x2f6fb0));
    b.box(-0.6, 0.6, 0.3, 0.85, -0.35, 0.35);
    b.set(1, INK.black);
    for (const x of [-0.4, 0.4])
      for (const s of [-1, 1]) b.wheel(x, 0.2, 0.2, s * 0.4 - 0.05, s * 0.4 + 0.05);
    b.set(1, fixed(0xe6b21c));
    b.beam([0.1, 0.85, 0], [0.1, 1.2, 0], 0.12);
    b.beam([-0.35, 1.25, 0], [0.75, 1.65, 0], 0.5);
    b.set(1, SNOW);
    b.beam([0.752, 1.651, 0], [0.8, 1.668, 0], 0.38);
  },
  redbag(b) {
    b.set(1, fixed(0xc2201f));
    b.taper(-0.26, 0.26, 0, 0.32, -0.13, 0.13, 0.85, 0.6);
    b.set(1, INK.black);
    b.beam([-0.16, 0.32, 0], [-0.1, 0.46, 0], 0.025);
    b.beam([-0.1, 0.46, 0], [0.1, 0.46, 0], 0.025);
    b.beam([0.1, 0.46, 0], [0.16, 0.32, 0], 0.025);
    // a bundle of notes looks out
    b.set(1, fixed(0x8fae83));
    b.box(-0.05, 0.12, 0.315, 0.36, -0.05, 0.05);
  },
  jacket(b) {
    b.set(1, fixed(0x8f2a22));
    b.taper(-0.35, 0.35, 0.01, 0.14, -0.25, 0.25, 0.7);
    b.taper(0.25, 0.7, 0.01, 0.1, -0.32, -0.12, 0.7);
    b.set(1, INK.black);
    b.beam([-0.75, 0.04, 0.4], [-0.15, 0.04, 0.55], 0.045); // a nightstick
  },
  willow(b) {
    b.set(1, fixed(0x4a3b2c));
    b.beam([0, 0, 0], [0.15, 1.9, 0], 0.4);
    b.beam([0.1, 1.8, 0], [0.6, 3.4, 0.3], 0.24);
    b.beam([0.1, 1.8, 0], [-0.6, 3.3, -0.2], 0.22);
    b.set(1, fixed(0x8a7a4c));
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 2 * Math.PI;
      const r = 1.2 + 0.5 * ((k * 5) % 3);
      b.beam([0, 3.4, 0], [Math.cos(a) * r, 3.7, Math.sin(a) * r], 0.06);
      b.beam(
        [Math.cos(a) * r, 3.7, Math.sin(a) * r],
        [Math.cos(a) * r * 1.35, 1.1 + 0.3 * (k % 3), Math.sin(a) * r * 1.35],
        0.05,
      );
    }
  },

  // ---- the stunt film
  /** Old steps with a rail that is only there for the film: down from −x to +x, 3 m. */
  trayrail(b) {
    b.set(1, INK.stone);
    for (let k = 0; k < 18; k++) {
      const x = -4.5 + k * 0.5;
      const y = 3 - k * (3 / 18);
      b.box(x, x + 0.5, 0, y, -1.3, 1.3);
    }
    b.box(-6.3, -4.5, 0, 3, -1.3, 1.3);
    b.set(1, fixed(0x8f8674));
    slab2(b, [[-6.3, 0], [4.7, 0], [4.7, 0.75], [-4.5, 3.8], [-6.3, 3.8]], -1.75, -1.3); // prettier-ignore
    b.set(1, INK.ply);
    for (let k = 0; k < 6; k++) {
      const x = -4.3 + k * 1.75;
      const y = 3 - ((x + 4.5) / 9) * 3;
      b.beam([x, y, 0.75], [x, y + 0.82, 0.75], 0.07);
      b.beam([x, y + 0.72, 0.75], [x, Math.max(0.05, y - 0.02), 1.25], 0.05);
    }
    b.set(1, INK.steel);
    b.beam([-4.9, 3.92, 0.75], [4.5, 0.85, 0.75], 0.1);
    b.beam([-6.2, 3.92, 0.75], [-4.9, 3.92, 0.75], 0.1);
    // mats where he lands
    b.set(1, fixed(0x2456b8));
    b.box(5.1, 7.7, 0, 0.18, -0.4, 1.8);
  },
  /** The club: a dark front, red light in the door, towers of loudspeakers. */
  club(b) {
    b.set(1, BRICK);
    b.box(-0.7, 0, 0, 5, -5, -1);
    b.box(-0.7, 0, 0, 5, 1, 5);
    b.box(-0.7, 0, 2.7, 5, -1, 1);
    b.set(1, fixed(0x3a3034));
    for (let k = 0; k < 9; k++) for (const s of [-1, 1]) b.box(0, 0.03, 0.35 + k * 0.52, 0.4 + k * 0.52, s * 3 - 1.95, s * 3 + 1.95); // prettier-ignore
    b.set(1, lamp(0xff1f1f));
    b.box(-0.68, -0.6, 0.02, 2.7, -1, 1);
    // three crossed strokes of light over the door: a mark that belongs to nobody
    for (const s of [-1, 1]) b.beam([0.08, 3.05, -0.8 * s], [0.08 + 0.12 * (s + 1), 4.65, 0.8 * s], 0.1);
    b.set(1, lamp(0xb03cff));
    b.box(0.03, 0.09, 4.8, 4.88, -4.8, 4.8);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const y = k * 1.1;
        b.set(1, INK.black);
        b.box(0.4, 1.3, y + 0.02, y + 1.06, s * 3.6 - 0.6, s * 3.6 + 0.6);
        b.set(1, fixed(0x55585e));
        for (const q of [-0.28, 0.28]) disc(b, 1.3, 1.33, y + 0.54, s * 3.6 + q, 0.24);
      }
    }
    b.set(1, INK.steel);
    for (const z of [-2.1, 2.1]) b.lathe(1.4, z, 0.22, 0.22, [[1, 0], [1, 0.35], [0.6, 0.45], [0.6, 0.6]], 8); // prettier-ignore
    props(b, -0.7, 4.6, 4.6);
  },
  /** A window of a fine dining room, the table right behind it. */
  dining(b) {
    b.set(1, fixed(0x6b4a2e));
    b.box(-3, 0.2, 0, 0.12, -3.6, 3.6);
    b.set(1, fixed(0xe8dcc0));
    b.box(-3.1, -3, 0, 4.2, -3.6, 3.6);
    b.set(1, INK.gold);
    for (const z of [-3.5, -1.2, 1.2, 3.5]) b.box(0, 0.16, 0.12, 4.2, z - 0.09, z + 0.09);
    b.box(0, 0.16, 4.1, 4.3, -3.6, 3.6);
    for (const z of [-2.35, 0, 2.35])
      for (let k = 0; k < 8; k++) {
        const [a, q] = [(k / 8) * Math.PI, ((k + 1) / 8) * Math.PI];
        b.beam(
          [0.08, 3.05 + Math.sin(a) * 0.95, z + Math.cos(a) * 1.05],
          [0.08, 3.05 + Math.sin(q) * 0.95, z + Math.cos(q) * 1.05],
          0.07,
        );
      }
    for (const z of [-2.35, 0, 2.35]) {
      b.set(1, INK.gold);
      b.beam([-1.6, 4.1, z], [-1.6, 3.4, z], 0.04);
      b.set(1, INK.warm);
      b.lathe(-1.6, z, 0.34, 0.34, [[0.3, 2.95], [1, 3.15], [0.8, 3.35], [0.2, 3.42]], 9); // prettier-ignore
    }
    b.set(1, fixed(0x5b1020));
    for (const s of [-1, 1]) b.box(-0.5, -0.3, 0.12, 4.0, s * 3.2 - 0.25, s * 3.2 + 0.25);
    table(b, -1.2, 0, 0.62);
    glass(b, -1.05, 0.78, 0.3);
    glass(b, -1.05, 0.78, -0.3);
    b.set(1, INK.wood);
    for (const s of [-1, 1]) {
      b.box(-1.42, -0.98, 0.5, 0.56, s * 1.05 - 0.22, s * 1.05 + 0.22);
      b.box(-1.42, -0.98, 0.56, 1.1, s * 1.3 - 0.04, s * 1.3 + 0.04);
      for (const x of [-1.38, -1.02]) b.beam([x, 0.12, s * 1.05], [x, 0.5, s * 1.05], 0.05);
    }
    props(b, -3.1, 3.4, 4);
  },
  tray(b) {
    b.set(1, lamp(0xdfe6ee));
    b.lathe(0, 0, 0.36, 0.27, [[1, 0], [1.06, 0.035]], 12); // prettier-ignore
  },
  /** A scaffold with the place of the sniper on top. */
  scaffold(b) {
    b.set(1, INK.steel);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.beam([x, 0, z], [x, 6.3, z], 0.06);
    for (const y of [2, 4]) {
      for (const s of [-1, 1]) {
        b.beam([-1, y, s], [1, y, s], 0.05);
        b.beam([s, y, -1], [s, y, 1], 0.05);
        b.beam([-1, y - 1.9, s * 1.001], [1, y, s * 1.001], 0.04);
      }
    }
    b.set(1, INK.ply);
    b.box(-1.15, 1.15, 5.2, 5.3, -1.15, 1.15);
    b.set(1, fixed(0x9a4a32));
    b.box(0.8, 1.15, 5.3, 5.75, -1.15, 1.15); // a piece of roof
    b.set(1, INK.black);
    b.beam([0.35, 5.85, 0], [1.75, 5.82, 0], 0.05);
    b.beam([0.0, 5.78, 0], [0.5, 5.85, 0], 0.1);
    b.beam([0.45, 5.96, 0], [0.8, 5.95, 0], 0.07);
    b.set(1, lamp(0xd8f0ff));
    b.box(0.8, 0.82, 5.92, 5.98, -0.03, 0.03);
  },
  /** The boat nobody steers: a wedge on foils with rockets on its back. */
  ahab(b) {
    b.set(1, fixed(0x9aa4ad));
    b.prism([[-3.4, 0.5], [2.4, 0.5], [4.6, 1.05], [1.2, 1.5], [-3.4, 1.35]], -0.8, 0.8); // prettier-ignore
    b.set(1, fixed(0x3c444c));
    b.prism([[-2.2, 1.4], [0.6, 1.5], [-0.4, 2.0], [-2.0, 1.95]], -0.45, 0.45); // prettier-ignore
    for (const s of [-1, 1]) {
      b.beam([-2.4, 0.9, s * 0.7], [-2.7, 0.1, s * 1.9], 0.16);
      b.beam([1.4, 0.8, s * 0.7], [1.2, 0.1, s * 1.7], 0.13);
      b.box(-3.2, -2.2, 0.02, 0.1, s * 1.9 - 0.35, s * 1.9 + 0.35);
      b.box(0.8, 1.7, 0.02, 0.1, s * 1.7 - 0.3, s * 1.7 + 0.3);
    }
    for (const s of [-1, 1]) {
      b.set(1, INK.white);
      b.beam([-1.8, 1.72, s * 0.66], [0.9, 1.9, s * 0.66], 0.24);
      b.set(1, INK.red);
      b.beam([0.9, 1.9, s * 0.66], [1.25, 1.923, s * 0.66], 0.18);
    }
    b.set(1, lamp(0xff3020));
    b.box(-1.3, -1.1, 2.0, 2.12, -0.1, 0.1);
  },
  /** The parachute of stripes and its lines; the one who hangs in it is at 0. */
  chute(b) {
    const N = 11;
    for (let k = 0; k < N; k++) {
      const [a, q] = [((k / N) * 0.8 + 0.1) * Math.PI, (((k + 1) / N) * 0.8 + 0.1) * Math.PI];
      const at = (w: number, r: number): readonly [number, number] => [
        Math.cos(w) * r * 1.15,
        3.4 + Math.sin(w) * r,
      ];
      b.set(1, fixed(k < 4 ? 0x23408f : k % 2 ? 0xf3efe6 : 0xbf1f2c));
      slab(b, [at(a, 3), at(q, 3), at(q, 3.22), at(a, 3.22)], -1.1, 1.0);
      if (k % 2) continue;
      b.set(1, INK.black);
      for (const x of [-0.9, 0.85])
        b.beam([x, at(a, 3)[1], at(a, 3)[0]], [0.05, 1.5, Math.sign(at(a, 3)[0]) * 0.18], 0.018);
    }
  },
  /** A cable of one metre, along x (stretched by its instance). */
  cable(b) {
    b.set(1, fixed(0x20262c));
    b.box(0, 1, -0.02, 0.02, -0.02, 0.02);
  },
  /** The roof of the car, blown off. */
  lostroof(b) {
    b.set(1);
    b.taper(-0.85, 0.85, 0.05, 0.13, -0.72, 0.72, 0.9);
    b.set(1, INK.steel);
    b.beam([0.8, 0.1, -0.7], [1.15, 0.03, -0.75], 0.05);
    b.beam([0.8, 0.1, 0.7], [1.15, 0.03, 0.75], 0.05);
  },
};

type Pts = readonly (readonly [number, number])[];
const slab2 = (b: Parameters<Draw>[0], shape: Pts, z0: number, z1: number): void => b.prism(shape, z0, z1);

function disc(b: Parameters<Draw>[0], x0: number, x1: number, y: number, z: number, r: number): void {
  slab(b, Array.from({ length: 10 }, (_, k): [number, number] => [z + Math.cos((k / 5) * Math.PI) * r, y + Math.sin((k / 5) * Math.PI) * r]), x0, x1); // prettier-ignore
}
