// What makes the sets of the film with the dancer known at first sight (user 2026-12-27): the round glass door in the
// embankment wall, the hotel behind whose windows shots flash, the shop with weapons on every wall.
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';
import { type Draw, holed, INK, props, slab } from './shapes';

const WINE = fixed(0x5b1020);
const NIGHT = fixed(0x23262c);

/** The windows of the hotel (across, up; m from the middle of its front); the flashes light them (film-fx.ts). */
export const HOTEL_WINDOWS: readonly (readonly [number, number])[] = [
  ...[4.6, 7.1].flatMap((y) => [-4.1, -1.4, 1.4, 4.1].map((z) => [z, y] as const)),
];

function rifle(b: GeoBuilder, x: number, y: number, z: number): void {
  b.set(1, INK.black);
  b.beam([x, y, z - 0.5], [x, y, z + 0.32], 0.035);
  b.beam([x, y - 0.03, z - 0.05], [x, y - 0.03, z + 0.3], 0.07);
  b.beam([x, y - 0.05, z + 0.08], [x, y - 0.24, z + 0.13], 0.05);
  b.set(1, INK.wood);
  b.beam([x, y - 0.03, z + 0.32], [x, y - 0.11, z + 0.62], 0.075);
}

export const DUEL: Record<string, Draw> = {
  rounddoor(b) {
    b.set(1, INK.stone);
    holed(b, 5, 5.2, 2.05, 2.25, -0.9, 0);
    // rows of blocks: thin joints
    b.set(1, fixed(0x8d8371));
    for (let k = 1; k < 6; k++)
      for (const s of [-1, 1]) b.box(0, 0.025, k * 0.86, k * 0.86 + 0.04, s * 3.65 - 1.3, s * 3.65 + 1.3);
    b.set(1, fixed(0xbdb29d));
    b.box(-0.95, 0.15, 5.2, 5.45, -5.1, 5.1);
    // warm light of the lobby, before it the round pane that turns on its middle
    b.set(1, lamp(0xffc46a));
    ring(b, -0.86, -0.8, 2.25, 0, 0, 2.03);
    b.set(1, fixed(0x2a2320));
    slab(
      b,
      [
        [-0.55, 0.25],
        [0.55, 0.25],
        [0.55, 1.15],
        [-0.55, 1.15],
      ],
      -0.8,
      -0.7,
    ); // the desk, against the light
    b.set(1, INK.black);
    hoop(b, 0.02, 2.25, 2.12, 1.92, 0.14);
    b.beam([-0.62, 0.3, 0], [0.62, 4.2, 0], 0.14);
    b.set(1, lamp(0xbfe3ea));
    tilted(b, 1.82, 2.25, 0.3);
    b.set(1, WINE);
    b.box(0.1, 5.2, 0, 0.025, -0.9, 0.9);
    // a plate without a word, lamps on the wall, box trees
    b.set(1, INK.gold);
    b.box(0, 0.05, 1.7, 2.0, 2.55, 2.95);
    for (const s of [-1, 1]) {
      b.set(1, INK.black);
      b.beam([0, 3.2, s * 3.2], [0.35, 3.4, s * 3.2], 0.05);
      b.set(1, INK.warm);
      b.box(0.24, 0.46, 2.95, 3.35, s * 3.2 - 0.11, s * 3.2 + 0.11);
      b.set(1, INK.black);
      b.box(0.5, 1.1, 0, 0.5, s * 2.9 - 0.3, s * 2.9 + 0.3);
      b.set(1, fixed(0x2f5a34));
      b.lathe(0.8, s * 2.9, 0.38, 0.38, [[0.4, 0.5], [1, 0.85], [0.9, 1.3], [0.2, 1.65]], 9); // prettier-ignore
    }
    props(b, -0.9, 4.6, 4.8);
  },
  hotel(b) {
    b.set(1, NIGHT);
    b.box(-0.8, 0, 0, 9, -6, -1.5);
    b.box(-0.8, 0, 0, 9, 1.5, 6);
    b.box(-0.8, 0, 3.1, 9, -1.5, 1.5);
    b.set(1, INK.gold);
    for (const y of [3.7, 6.2, 8.75]) b.box(0, 0.16, y, y + 0.12, -6, 6);
    for (const z of [-5.9, -2.75, 2.75, 5.9]) b.box(0, 0.1, 3.82, 8.75, z - 0.08, z + 0.08);
    // rooms with their curtains
    for (const [z, y] of HOTEL_WINDOWS) {
      b.set(1, lamp(0x9a6a34));
      b.box(0, 0.03, y - 0.75, y + 0.75, z - 0.6, z + 0.6);
      b.set(1, INK.gold);
      b.box(0, 0.12, y - 0.88, y - 0.77, z - 0.72, z + 0.72);
      b.set(1, WINE);
      for (const s of [-1, 1]) b.box(0.035, 0.09, y - 0.74, y + 0.74, z + s * 0.5 - 0.1, z + s * 0.5 + 0.1);
    }
    // the canopy, the turning door, lamps and a carpet
    b.set(1, WINE);
    b.box(0, 2.6, 3.1, 3.5, -2, 2);
    b.set(1, INK.gold);
    b.box(2.6, 2.64, 3.12, 3.22, -2, 2);
    for (const s of [-1, 1]) b.beam([2.45, 0, s * 1.85], [2.45, 3.1, s * 1.85], 0.09);
    b.set(1, lamp(0xffdf9c));
    for (let k = 0; k < 6; k++) b.box(0.3, 2.3, 3.06, 3.1, -1.7 + k * 0.62, -1.4 + k * 0.62);
    b.box(-0.74, -0.68, 0, 3.1, -1.5, 1.5);
    b.set(1, INK.gold);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * 2 * Math.PI + 0.4;
      b.beam([0.05, 0.1, 0], [0.05 + Math.cos(a) * 0.62, 0.1, Math.sin(a) * 1.2], 0.05);
      b.beam(
        [0.05 + Math.cos(a) * 0.62, 0.1, Math.sin(a) * 1.2],
        [0.05 + Math.cos(a) * 0.62, 2.8, Math.sin(a) * 1.2],
        0.05,
      );
      b.beam([0.05, 2.8, 0], [0.05 + Math.cos(a) * 0.62, 2.8, Math.sin(a) * 1.2], 0.05);
    }
    b.beam([0.05, 0, 0], [0.05, 2.9, 0], 0.08);
    b.set(1, WINE);
    b.box(0.75, 5.4, 0, 0.025, -1.1, 1.1);
    props(b, -0.8, 5.6, 8.4);
  },
  /** A trolley for the bags, the desk with keys and one gold coin. */
  concierge(b) {
    b.set(1, fixed(0x4a2c1c));
    b.box(-0.35, 0.35, 0, 1.05, -0.9, 0.9);
    b.set(1, fixed(0x1c1512));
    b.box(-0.42, 0.42, 1.05, 1.11, -1, 1);
    b.set(1, INK.gold);
    b.lathe(0.15, 0.3, 0.05, 0.05, [[1, 1.11], [1, 1.125]], 10); // prettier-ignore
    b.lathe(-0.1, -0.5, 0.07, 0.07, [[1, 1.11], [0.8, 1.17], [0.1, 1.2]], 8); // prettier-ignore
    for (let k = 0; k < 5; k++) b.box(0.35, 0.38, 0.5, 0.66, -0.66 + k * 0.3, -0.6 + k * 0.3);
    b.set(1, INK.warm);
    b.lathe(-0.1, 0.72, 0.13, 0.13, [[1, 1.42], [0.6, 1.6]], 8); // prettier-ignore
    b.set(1, INK.gold);
    b.beam([-0.1, 1.11, 0.72], [-0.1, 1.42, 0.72], 0.03);
  },
  gunshop(b) {
    b.set(1, fixed(0x3a2a1e));
    b.box(-3, 1.6, 0, 0.1, -4.6, 4.6);
    b.set(1, fixed(0x2c4034));
    b.box(-3.15, -3, 0, 3.6, -4.6, 4.6);
    b.box(-3, 1.2, 0.1, 3.6, -4.6, -4.45);
    b.box(-3, 1.2, 0.1, 3.6, 4.45, 4.6);
    b.set(1, fixed(0x5a4028));
    b.box(-3.15, 1.35, 3.6, 3.85, -4.7, 4.7);
    // racks on three walls
    for (const z of [-3.3, -1.5]) {
      b.set(1, INK.wood);
      b.box(-3, -2.94, 0.9, 3.3, z - 0.85, z + 0.85);
      for (let k = 0; k < 7; k++) rifle(b, -2.88, 1.25 + k * 0.3, z - 0.05);
    }
    for (const s of [-1, 1])
      for (let k = 0; k < 4; k++) {
        b.set(1, INK.wood);
        b.box(-1.9, 0.3, 0.7 + k * 0.62, 0.75 + k * 0.62, s * 4.27 - 0.17, s * 4.27 + 0.17);
        b.set(1, k % 2 ? INK.olive : INK.dark);
        for (let q = 0; q < 3; q++)
          b.box(
            -1.75 + q * 0.68,
            -1.25 + q * 0.68,
            0.76 + k * 0.62,
            1.04 + k * 0.62,
            s * 4.27 - 0.14,
            s * 4.27 + 0.14,
          );
      }
    // the heavy door to the back, wedged with a rifle, light behind it
    b.set(1, lamp(0xff9a4a));
    b.box(-3, -2.97, 0.1, 2.6, 1.1, 2.9);
    b.set(1, INK.steel);
    b.box(-2.96, -2.86, 0.1, 2.6, 1.35, 2.9);
    b.set(1, INK.grey);
    for (const y of [0.4, 1.3, 2.2]) b.box(-2.86, -2.82, y, y + 0.14, 1.45, 2.8);
    disc(b, -2.82, -2.74, 1.75, 1.75, 0.22);
    b.set(1, INK.black);
    b.beam([-2.7, 1.0, 1.2], [-2.6, 1.02, 3.1], 0.07);
    // the counter: pistols on a cloth
    b.set(1, fixed(0x4a2c1c));
    b.box(-1.0, -0.4, 0.1, 1.0, -3.2, 0.3);
    b.set(1, fixed(0x22362b));
    b.box(-1.05, -0.35, 1.0, 1.04, -3.25, 0.35);
    b.set(1, INK.black);
    for (let k = 0; k < 6; k++) {
      const z = -2.9 + k * 0.52;
      b.beam([-0.8, 1.07, z], [-0.55, 1.07, z], 0.05);
      b.beam([-0.8, 1.07, z], [-0.84, 1.07, z + 0.14], 0.05);
    }
    for (const z of [-2.4, 0, 2.4]) {
      b.set(1, INK.black);
      b.beam([-0.6, 3.6, z], [-0.6, 2.9, z], 0.03);
      b.set(1, lamp(0xffe2a0));
      b.lathe(-0.6, z, 0.26, 0.26, [[1, 2.65], [0.4, 2.92]], 9); // prettier-ignore
    }
    props(b, -3.15, 4.4, 3.4);
  },
  grenades(b) {
    b.set(1, INK.wood);
    b.box(-0.5, 0.5, 0.02, 0.08, -0.35, 0.35);
    for (const s of [-1, 1]) {
      b.box(-0.5, 0.5, 0.08, 0.36, s * 0.35 - 0.03, s * 0.35 + 0.03);
      b.box(s * 0.5 - 0.03, s * 0.5 + 0.03, 0.08, 0.36, -0.32, 0.32);
    }
    for (let i = 0; i < 4; i++)
      for (let k = 0; k < 3; k++) {
        const [x, z] = [-0.33 + i * 0.22, -0.2 + k * 0.2];
        b.set(1, INK.olive);
        b.lathe(x, z, 0.075, 0.075, [[0.6, 0.1], [1, 0.22], [0.9, 0.33], [0.4, 0.4]], 7); // prettier-ignore
        b.set(1, INK.steel);
        b.box(x - 0.02, x + 0.02, 0.4, 0.45, z - 0.02, z + 0.02);
      }
  },
  /** Shoes of a dancer and a music box, on a flight case. */
  dancer(b) {
    b.set(1, INK.black);
    b.box(-0.5, 0.5, 0.02, 0.7, -0.35, 0.35);
    b.set(1, INK.steel);
    for (const s of [-1, 1]) b.box(-0.51, 0.51, 0.66, 0.71, s * 0.34 - 0.02, s * 0.34 + 0.02);
    b.set(1, fixed(0xe9a9b4));
    for (const z of [-0.2, -0.08]) b.taper(0.05, 0.33, 0.71, 0.78, z - 0.045, z + 0.045, 0.7);
    b.set(1, fixed(0x5b1020));
    b.box(-0.35, -0.1, 0.71, 0.84, 0, 0.25);
    b.set(1, INK.white);
    b.lathe(-0.22, 0.12, 0.09, 0.09, [[0.2, 0.84], [0.2, 0.96], [1, 0.98], [0.3, 1.02], [0.3, 1.1]], 7); // prettier-ignore
  },
};

function disc(b: GeoBuilder, x0: number, x1: number, y: number, z: number, r: number): void {
  slab(b, round(12, r, y, z), x0, x1);
}
const round = (n: number, r: number, y: number, z: number): [number, number][] =>
  Array.from({ length: n }, (_, k): [number, number] => [
    z + Math.cos((k / n) * 2 * Math.PI) * r,
    y + Math.sin((k / n) * 2 * Math.PI) * r,
  ]);

function ring(b: GeoBuilder, x0: number, x1: number, y: number, z: number, _in: number, r: number): void {
  slab(b, round(24, r, y, z), x0, x1);
}
/** A hoop round (0, y): from radius `r` in to `q`. */
function hoop(b: GeoBuilder, x0: number, y: number, r: number, q: number, thick: number): void {
  const [o, i] = [round(24, r, y, 0), round(24, q, y, 0)];
  for (let k = 0; k < 24; k++) slab(b, [i[k]!, o[k]!, o[(k + 1) % 24]!, i[(k + 1) % 24]!], x0, x0 + thick);
}
/** A round pane that leans: turned about its middle, its foot inwards. */
function tilted(b: GeoBuilder, r: number, y: number, lean: number): void {
  const p = round(24, r, 0, 0);
  const at = ([z, u]: [number, number], d: number): [number, number, number] => [
    u * Math.sin(lean) + d,
    y + u * Math.cos(lean),
    z,
  ];
  for (const d of [-0.02, 0.02])
    for (let k = 1; k + 1 < 24; k++) b.tri(at(p[0]!, d), at(p[k]!, d), at(p[k + 1]!, d), [0, y, 0]);
  for (let k = 0; k < 24; k++)
    b.quad(at(p[k]!, -0.02), at(p[(k + 1) % 24]!, -0.02), at(p[(k + 1) % 24]!, 0.02), at(p[k]!, 0.02), [
      0,
      y,
      0,
    ]);
}
