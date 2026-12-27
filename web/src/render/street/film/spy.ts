// What makes the sets of the spy films known at first sight (user 2026-12-27): the glass restaurant with its wall of
// fish, the burnt car, the lamps that float over the bridge; the black and white office, the card players that are
// figures of a show, the front of "Miami". After written descriptions (data/curated/film_scenes.*.yaml).
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';
import { type Draw, glass, INK, props, seated, slab, table } from './shapes';

const WATER = lamp(0x2f9fc6);
const DEEP = lamp(0x1b6f98);
const IRON = fixed(0x24463c);

function fish(b: GeoBuilder, x: number, y: number, z: number, s: number, hex: number): void {
  b.set(1, lamp(hex));
  slab(b, [[z - s, y], [z, y + s * 0.45], [z + s * 0.9, y], [z, y - s * 0.45]], x, x + 0.03); // prettier-ignore
  slab(b, [[z - s * 0.95, y], [z - s * 1.5, y + s * 0.4], [z - s * 1.5, y - s * 0.4]], x, x + 0.03); // prettier-ignore
}

/** The frame of the tank that bursts; the water itself is `tank`, what is left of it `shards`. */
function tankAt(b: GeoBuilder): void {
  b.set(1, IRON);
  b.box(0.5, 1.1, 0.12, 0.75, -2.1, 2.1);
  b.box(0.5, 1.1, 2.75, 2.95, -2.1, 2.1);
  for (const z of [-2.02, 2.02]) b.box(0.5, 1.1, 0.75, 2.75, z - 0.08, z + 0.08);
}

export const SPY: Record<string, Draw> = {
  aquarium(b) {
    // a room 11 m wide, open to the square but for its iron and glass front
    b.set(1, fixed(0x4a3a2c));
    b.box(-3.6, 1.2, 0, 0.12, -5.5, 5.5);
    b.set(1, fixed(0x1f3b38));
    b.box(-3.7, -3.5, 0.12, 4.2, -5.5, 5.5);
    b.box(-3.5, 1.1, 0.12, 4.2, -5.5, -5.35);
    b.box(-3.5, 1.1, 0.12, 4.2, 5.35, 5.5);
    b.set(1, INK.dark);
    b.box(-3.7, 1.25, 4.2, 4.4, -5.6, 5.6);
    // tanks along the back wall, from the floor to the ceiling
    for (const z of [-3.6, 0, 3.6]) {
      b.set(1, IRON);
      b.box(-3.5, -2.85, 0.12, 0.6, z - 1.65, z + 1.65);
      b.box(-3.5, -2.85, 3.6, 3.8, z - 1.65, z + 1.65);
      b.set(1, z ? WATER : DEEP);
      b.box(-3.45, -2.9, 0.6, 3.6, z - 1.6, z + 1.6);
      fish(b, -2.88, 1.3, z - 0.7, 0.34, 0xff9a3c);
      fish(b, -2.88, 2.2, z + 0.4, 0.42, 0xffe27a);
      fish(b, -2.88, 2.9, z - 0.3, 0.26, 0xff6a5a);
    }
    tankAt(b);
    // the front: iron posts, a curved head over the door, tanks over the windows
    b.set(1, IRON);
    for (const z of [-5.3, -3.7, -2.25, 2.25, 3.7, 5.3]) b.box(1.0, 1.14, 0.12, 4.2, z - 0.06, z + 0.06);
    for (const s of [-1, 1]) {
      b.box(1.02, 1.12, 0.9, 0.98, s * 3.78 - 1.5, s * 3.78 + 1.5);
      b.set(1, WATER);
      b.box(0.95, 1.1, 3.1, 4.1, s * 3.78 - 1.45, s * 3.78 + 1.45);
      fish(b, 1.13, 3.6, s * 3.6, 0.3, 0xffa040);
      b.set(1, IRON);
    }
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI;
      const q = ((k + 1) / 10) * Math.PI;
      b.beam(
        [1.16, 4.4 + Math.sin(a) * 1.1, Math.cos(a) * 3],
        [1.16, 4.4 + Math.sin(q) * 1.1, Math.cos(q) * 3],
        0.12,
      );
      if (k)
        b.beam([1.16, 4.42, Math.cos(a) * 0.6], [1.16, 4.4 + Math.sin(a) * 1.05, Math.cos(a) * 2.9], 0.05);
    }
    // laid tables, lamps over them; one has a lobster
    for (const [x, z] of [
      [-1.6, -4],
      [-1.6, 4],
      [-0.4, -3.4],
      [-0.4, 3.4],
      [-1.5, 0],
    ] as const) {
      table(b, x, z, 0.5);
      glass(b, x + 0.2, 0.78, z + 0.2);
      glass(b, x - 0.15, 0.78, z - 0.2);
      b.set(1, INK.black);
      b.beam([x, 4.2, z], [x, 3.0, z], 0.03);
      b.set(1, INK.warm);
      b.lathe(x, z, 0.2, 0.2, [[1, 2.75], [0.9, 2.9], [0.2, 3.02]], 8); // prettier-ignore
    }
    b.set(1, fixed(0xc8331f));
    b.box(-1.62, -1.36, 0.78, 0.84, -0.06, 0.06);
    for (const s of [-1, 1]) b.beam([-1.36, 0.82, s * 0.05], [-1.22, 0.83, s * 0.14], 0.045);
    props(b, -3.7, 5.2, 4);
  },
  tank(b) {
    b.set(1, WATER);
    b.box(0.58, 1.04, 0.75, 2.75, -1.94, 1.94);
    fish(b, 1.06, 1.3, -0.9, 0.4, 0xff9a3c);
    fish(b, 1.06, 2.1, 0.6, 0.5, 0xffe27a);
    fish(b, 1.06, 1.6, 1.3, 0.3, 0xff6a5a);
    // the red and green stick of gum
    b.set(1, fixed(0xd8342a));
    b.box(1.06, 1.09, 1.62, 1.68, -0.12, 0);
    b.set(1, fixed(0x2f9a4a));
    b.box(1.06, 1.09, 1.62, 1.68, 0, 0.12);
  },
  shards(b) {
    // teeth of glass left in the frame, fish on the ground
    b.set(1, fixed(0x9fd3e2));
    for (let k = 0; k < 9; k++) {
      const z = -1.75 + k * 0.42;
      const h = 0.25 + 0.4 * ((k * 7) % 5) * 0.25;
      slab(b, [[z - 0.18, 0.75], [z + 0.18, 0.75], [z + 0.06, 0.75 + h]], 0.98, 1.01); // prettier-ignore
      if (k % 2) slab(b, [[z - 0.18, 2.75], [z + 0.18, 2.75], [z - 0.05, 2.75 - h]], 0.98, 1.01); // prettier-ignore
    }
    for (const [x, z, c] of [
      [2.4, -1.1, 0xff9a3c],
      [3.1, 0.7, 0xffe27a],
      [2.0, 1.4, 0xff6a5a],
    ] as const) {
      b.set(1, fixed(c));
      b.taper(x - 0.22, x + 0.18, 0.02, 0.1, z - 0.07, z + 0.07, 0.6);
      b.taper(x - 0.4, x - 0.24, 0.02, 0.07, z - 0.1, z + 0.1, 0.8);
    }
  },
  /** A car after the fire. */
  wreck(b) {
    const soot = fixed(0x141210);
    const rust = fixed(0x5a3a28);
    b.set(1, soot);
    b.prism([[-2.3, 0.3], [2.3, 0.3], [2.3, 0.72], [0.9, 0.88], [-1.6, 0.92], [-2.3, 0.8]], -0.85, 0.85); // prettier-ignore
    b.set(1, rust);
    for (const z of [-0.72, 0.72]) {
      b.beam([0.85, 0.86, z], [0.25, 1.36, z * 0.88], 0.08);
      b.beam([-0.35, 0.88, z], [-0.35, 1.38, z * 0.88], 0.08);
      b.beam([-1.55, 0.9, z], [-1.05, 1.34, z * 0.88], 0.08);
      b.beam([0.25, 1.38, z * 0.88], [-1.05, 1.36, z * 0.88], 0.08);
    }
    b.box(-1.0, 0.1, 1.4, 1.45, -0.62, 0.62);
    b.set(1, soot);
    for (const x of [-1.4, 1.4])
      for (const s of [-1, 1]) b.wheel(x, 0.24, 0.24, s * 0.92 - 0.08, s * 0.92 + 0.08);
    // the bonnet stands open, one door lies beside it
    b.beam([0.95, 0.92, 0], [1.75, 1.5, 0], 0.07);
    b.prism([[0.95, 0.9], [1.0, 0.86], [1.95, 1.62], [1.9, 1.66]], -0.7, 0.7); // prettier-ignore
    b.set(1, rust);
    b.box(-0.5, 0.5, 0.02, 0.09, 1.7, 2.35);
  },
  /** A round lamp of cloth that floats on its rope, as over the bridge that night. */
  balloon(b) {
    b.set(1, INK.black);
    b.box(-0.45, 0.45, 0, 0.5, -0.35, 0.35);
    b.beam([0, 0.5, 0], [0, 7.4, 0], 0.03);
    b.beam([0.3, 0.5, 0.2], [0.3, 7.6, 0.2], 0.03);
    b.set(1, INK.dark);
    b.lathe(0, 0, 0.35, 0.35, [[1, 7.3], [1, 7.5]], 10); // prettier-ignore
    b.set(1, lamp(0xeaf3ff));
    b.lathe(0, 0, 1.5, 1.5, [[0.3, 7.5], [0.75, 7.85], [0.98, 8.5], [1, 9.0], [0.9, 9.6], [0.55, 10.15], [0.12, 10.35]], 14); // prettier-ignore
  },
  fogger(b) {
    b.set(1, INK.steel);
    b.wheel(-0.1, 0.5, 0.34, -0.55, 0.55, 12);
    b.set(1, INK.black);
    b.box(-0.6, 0.6, 0.02, 0.14, -0.4, 0.4);
    b.box(-0.5, -0.4, 0.14, 0.9, -0.4, 0.4);
    b.beam([0.24, 0.55, 0], [0.95, 0.72, 0], 0.22);
  },
  /** Spectacles with a camera, a mask, a book with one page marked, a remote trigger. */
  spytable(b) {
    b.set(1, INK.grey);
    b.box(-0.9, 0.9, 0.72, 0.77, -0.42, 0.42);
    for (const x of [-0.8, 0.8]) for (const z of [-0.36, 0.36]) b.beam([x, 0, z], [x, 0.72, z], 0.04);
    b.set(1, INK.black);
    for (const z of [-0.08, 0.08]) b.lathe(0.55, z - 0.2, 0.06, 0.06, [[1, 0.77], [1, 0.79]], 8); // prettier-ignore
    b.set(1, fixed(0xd8a887));
    b.lathe(0.45, 0.22, 0.13, 0.1, [[0.8, 0.77], [1, 0.86], [0.7, 1.0], [0.2, 1.06]], 8); // prettier-ignore
    b.set(1, fixed(0x4a1c1c));
    b.box(-0.25, 0.1, 0.77, 0.85, -0.14, 0.12);
    b.set(1, INK.red);
    b.box(-0.08, -0.04, 0.85, 0.865, -0.2, 0.12);
    b.set(1, INK.black);
    b.box(-0.7, -0.5, 0.77, 0.83, -0.08, 0.08);
    b.set(1, lamp(0xff2a20));
    b.box(-0.62, -0.58, 0.83, 0.86, -0.02, 0.02);
  },

  // ---- black and white: the office at night
  office(b) {
    const [pale, mid, ink] = [fixed(0xd9d9d9), fixed(0x6b6b6b), fixed(0x1a1a1a)];
    b.set(1, ink);
    b.box(-3, 2.6, 0, 0.1, -3.9, 3.9);
    b.set(1, pale);
    for (let i = 0; i < 6; i++) for (let k = i % 2; k < 8; k += 2) b.box(-2.9 + i * 0.92, -2.02 + i * 0.92, 0.1, 0.112, -3.8 + k * 0.95, -2.88 + k * 0.95); // prettier-ignore
    b.set(1, mid);
    b.box(-3.15, -3, 0, 3.2, -3.9, 3.9);
    b.box(-3, 0.6, 0.1, 3.2, -3.9, -3.75);
    // tall windows with blinds: the light of a snowy street through them
    for (const z of [-2.2, 0.2, 2.6]) {
      b.set(1, ink);
      b.box(-3, -2.96, 0.7, 2.9, z - 0.85, z + 0.85);
      b.set(1, lamp(0xf2f2f2));
      for (let k = 0; k < 7; k++) b.box(-2.96, -2.93, 0.8 + k * 0.29, 0.94 + k * 0.29, z - 0.78, z + 0.78);
    }
    // the desk with its drawer pulled out, a magazine standing on it
    b.set(1, ink);
    b.box(-1.9, -1.0, 0.72, 0.8, -1.1, 1.1);
    b.box(-1.85, -1.05, 0.1, 0.72, -1.05, -0.55);
    b.box(-1.85, -1.05, 0.1, 0.72, 0.55, 1.05);
    b.set(1, pale);
    b.box(-2.25, -1.86, 0.5, 0.66, 0.6, 1.0);
    b.box(-1.5, -1.42, 0.8, 0.96, -0.32, -0.28);
    b.box(-1.7, -1.35, 0.8, 0.82, 0.1, 0.5);
    b.set(1, ink);
    b.beam([-1.6, 0.8, -0.8], [-1.6, 1.2, -0.8], 0.03);
    b.set(1, lamp(0xffffff));
    b.lathe(-1.6, -0.8, 0.2, 0.2, [[1, 1.12], [0.5, 1.32]], 8); // prettier-ignore
    // the chair in the corner where he waits, and the one at the desk
    b.set(1, ink);
    for (const [x, z] of [
      [-2.6, 0],
      [1.1, -2.6],
    ] as const) {
      b.box(x - 0.32, x + 0.34, 0.1, 0.48, z - 0.36, z + 0.36);
      b.box(x - 0.42, x - 0.3, 0.1, 1.15, z - 0.36, z + 0.36);
      for (const s of [-1, 1]) b.box(x - 0.3, x + 0.3, 0.48, 0.68, z + s * 0.4 - 0.06, z + s * 0.4 + 0.06);
    }
    b.set(1, mid);
    b.box(-2.95, -2.4, 0.1, 1.5, 3.1, 3.7);
    b.set(1, ink);
    for (const y of [0.45, 0.8, 1.15]) b.box(-2.4, -2.38, y, y + 0.03, 3.25, 3.55);
    props(b, -3.15, 3.7, 3);
  },
  /** The picture as the camera sees it: without colour. */
  greymonitor(b) {
    b.set(1, INK.dark);
    b.box(-0.35, 0.35, 0, 0.9, -0.5, 0.5);
    b.set(1, INK.black);
    b.box(-0.2, 0.2, 0.9, 1.75, -0.62, 0.62);
    b.set(1, lamp(0xdedede));
    b.box(0.2, 0.22, 0.98, 1.67, -0.55, 0.55);
    b.set(1, fixed(0x202020));
    b.box(0.22, 0.24, 1.0, 1.35, 0.05, 0.3);
    b.box(0.22, 0.24, 1.35, 1.48, 0.12, 0.24);
    b.box(0.22, 0.24, 1.0, 1.18, -0.45, -0.05);
  },

  // ---- figures of a show at a card table
  poker(b) {
    b.set(1, INK.black);
    b.lathe(0, 0, 2.3, 2.3, [[1, 0], [1, 0.22]], 20); // prettier-ignore
    b.set(1, lamp(0xff5a3a));
    b.lathe(0, 0, 2.34, 2.34, [[1, 0.06], [1, 0.1]], 20); // prettier-ignore
    b.set(1, INK.wood);
    b.lathe(0, 0, 0.2, 0.2, [[1.6, 0.22], [1, 0.3], [1, 0.85]], 8); // prettier-ignore
    b.lathe(0, 0, 0.86, 0.86, [[1, 0.85], [1, 0.95]], 16); // prettier-ignore
    b.set(1, fixed(0x1f7a3f));
    b.lathe(0, 0, 0.78, 0.78, [[1, 0.95], [1, 0.965]], 16); // prettier-ignore
    const [flesh, bone] = [fixed(0x9a2f22), fixed(0xe9dcc2)];
    for (let k = 0; k < 3; k++) {
      const a = Math.PI + (k - 1) * 1.75;
      const [x, z] = [Math.cos(a) * 1.18, Math.sin(a) * 1.18];
      b.set(1, INK.black);
      b.lathe(x, z, 0.24, 0.24, [[0.7, 0.22], [0.5, 0.5], [1, 0.6], [1, 0.68]], 8); // prettier-ignore
      lifted(b, () => seated(b, x, z, a + Math.PI, flesh, bone), 0.2);
      b.set(1, INK.white);
      for (const q of [-0.09, 0.02]) {
        const [cx, cz] = [Math.cos(a) * 0.55 - Math.sin(a) * q, Math.sin(a) * 0.55 + Math.cos(a) * q];
        b.box(cx - 0.045, cx + 0.045, 0.965, 0.98, cz - 0.03, cz + 0.03);
      }
    }
    // the stake, and among it the tag of the cloakroom
    b.set(1, INK.gold);
    for (const [x, z] of [[0.1, 0.12], [0.2, -0.1], [-0.05, -0.15]] as const) b.lathe(x, z, 0.06, 0.06, [[1, 0.965], [1, 1.05]], 8); // prettier-ignore
    b.set(1, INK.red);
    b.box(0.3, 0.4, 0.965, 0.98, 0.1, 0.17);
  },
  /** A rearing horse with its rider, both without skin. */
  rearing(b) {
    const [flesh, bone] = [fixed(0x8f2b20), fixed(0xe9dcc2)];
    b.set(1, INK.black);
    b.box(-1.5, 1.3, 0, 0.3, -0.8, 0.8);
    b.set(1, flesh);
    for (const s of [-1, 1]) {
      b.beam([-0.75, 0.3, 0.24 * s], [-0.95, 1.0, 0.24 * s], 0.13);
      b.beam([-0.95, 1.0, 0.24 * s], [-0.45, 1.6, 0.2 * s], 0.24);
      b.beam([0.6, 2.5, 0.2 * s], [1.15, 2.6 - 0.2 * s, 0.2 * s], 0.15);
      b.beam([1.15, 2.6 - 0.2 * s, 0.2 * s], [1.05, 2.1 - 0.2 * s, 0.2 * s], 0.1);
    }
    b.beam([-0.6, 1.45, 0], [0.55, 2.65, 0], 0.62);
    b.beam([0.45, 2.55, 0], [0.75, 3.45, 0], 0.32);
    b.beam([0.68, 3.42, 0], [1.2, 3.2, 0], 0.24);
    b.beam([-0.75, 1.5, 0], [-1.25, 0.9, 0], 0.1);
    b.set(1, bone);
    for (let k = 0; k < 4; k++) {
      const [x, y] = [-0.2 + k * 0.2, 1.62 + k * 0.21];
      for (const s of [-1, 1]) b.beam([x, y, 0.325 * s], [x - 0.18, y + 0.22, 0.325 * s], 0.035);
    }
    b.set(1, flesh);
    b.beam([-0.15, 2.4, 0], [-0.35, 3.1, 0], 0.3);
    b.lathe(-0.38, 0, 0.11, 0.11, [[0.6, 3.14], [1, 3.26], [0.95, 3.36], [0.5, 3.45]], 7); // prettier-ignore
    for (const s of [-1, 1]) {
      b.beam([-0.15, 2.4, 0.2 * s], [0.12, 2.05, 0.42 * s], 0.14);
      b.beam([-0.3, 3.0, 0.2 * s], [0.4, 3.0, 0.14 * s], 0.08);
    }
  },

  // ---- "Miami" on the embankment
  palm(b) {
    b.set(1, INK.white);
    b.lathe(0, 0, 0.55, 0.55, [[0.8, 0], [1, 0.6], [1.05, 0.66]], 10); // prettier-ignore
    b.set(1, fixed(0x3a2a1c));
    b.lathe(0, 0, 0.5, 0.5, [[1, 0.66], [1, 0.69]], 10); // prettier-ignore
    b.set(1, fixed(0x8a6f4c));
    let p: [number, number, number] = [0, 0.66, 0];
    for (let k = 1; k <= 6; k++) {
      const q: [number, number, number] = [k * k * 0.018, 0.66 + k * 0.75, 0];
      b.beam(p, q, 0.24 - k * 0.016);
      p = q;
    }
    b.set(1, fixed(0x3f8a3f));
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 2 * Math.PI;
      const at = (r: number, y: number): [number, number, number] => [
        p[0] + Math.cos(a) * r,
        p[1] + y,
        Math.sin(a) * r,
      ];
      b.beam(at(0, 0.05), at(0.8, 0.42), 0.12);
      b.beam(at(0.8, 0.42), at(1.55, 0.2), 0.2);
      b.beam(at(1.55, 0.2), at(2.1, -0.45), 0.13);
    }
  },
  miami(b) {
    // a white front with steps and round corners, rose and turquoise light, a door with the shape of a body beside it
    b.set(1, fixed(0xf4ede2));
    b.box(-0.8, 0, 0, 5.2, -4.8, -1.3);
    b.box(-0.8, 0, 0, 5.2, 1.3, 4.8);
    b.box(-0.8, 0, 3.0, 5.2, -1.3, 1.3);
    b.box(-0.8, 0.1, 5.2, 6.0, -3, 3);
    b.box(-0.8, 0.2, 6.0, 7.2, -1.1, 1.1);
    b.set(1, fixed(0x57c4c0));
    b.box(0, 1.9, 3.05, 3.3, -2.4, 2.4);
    b.set(1, lamp(0xff5fae));
    b.box(1.9, 1.94, 3.1, 3.18, -2.4, 2.4);
    for (const s of [-1, 1]) b.box(0.2, 0.24, 6.1, 7.1, s * 0.95 - 0.05, s * 0.95 + 0.05);
    b.box(0.1, 0.14, 5.85, 5.93, -2.9, 2.9);
    b.set(1, lamp(0x43f0e6));
    b.box(0, 0.04, 4.9, 4.98, -4.7, 4.7);
    b.box(0, 0.04, 0.5, 0.58, 1.4, 4.7);
    b.box(0, 0.04, 0.5, 0.58, -4.7, -1.4);
    b.set(1, lamp(0xffe0a8));
    b.box(-0.75, -0.6, 0.02, 3.0, -1.3, 1.3);
    b.set(1, INK.steel);
    for (const z of [-1.24, 0, 1.24]) b.box(-0.6, -0.5, 0, 3.0, z - 0.05, z + 0.05);
    // the poster: a body of muscles and nothing else
    for (const s of [-1, 1]) {
      const z = s * 3.1;
      b.set(1, INK.black);
      b.box(0, 0.05, 1.1, 4.4, z - 1, z + 1);
      b.set(1, lamp(0xe0503a));
      slab(b, [[z - 0.32, 3.3], [z + 0.32, 3.3], [z + 0.2, 2.4], [z - 0.2, 2.4]], 0.05, 0.08); // prettier-ignore
      slab(b, [[z - 0.14, 3.45], [z + 0.14, 3.45], [z + 0.17, 3.75], [z, 3.95], [z - 0.17, 3.75]], 0.05, 0.08); // prettier-ignore
      for (const q of [-1, 1]) {
        slab(b, [[z + q * 0.03, 2.35], [z + q * 0.2, 2.35], [z + q * 0.3, 1.3], [z + q * 0.18, 1.3]], 0.05, 0.08); // prettier-ignore
        slab(b, [[z + q * 0.36, 3.28], [z + q * 0.46, 3.1], [z + q * 0.7, 2.4], [z + q * 0.6, 2.4]], 0.05, 0.08); // prettier-ignore
      }
    }
    props(b, -0.8, 4.4, 4.6);
  },
};

/** Draws `f`, everything of it `up` metres higher. */
function lifted(b: GeoBuilder, f: () => void, up: number): void {
  const from = (b as unknown as { pos: number[] }).pos.length;
  f();
  const pos = (b as unknown as { pos: number[] }).pos;
  for (let i = from + 1; i < pos.length; i += 3) pos[i]! += up;
}
