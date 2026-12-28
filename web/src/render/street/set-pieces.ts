// The things of a film set (M9 part 13 B and C): cameras, lamps, tents, make-up, props of the scenes. Metres, x
// towards the scene. Plain machines without makes; signs carry invented strokes, no writing.
import { fixed, type GeoBuilder, lamp } from '../agents/geo-builder';

type Draw = (b: GeoBuilder) => void;

const BLACK = fixed(0x1b1c1f);
const GREY = fixed(0x7d838a);
const STEEL = fixed(0xb8bcc2);
const WHITE = fixed(0xeeece6);
const WOOD = fixed(0x8a6a42);
const RED = fixed(0xa31f26);

function tripod(b: GeoBuilder, h: number, r: number, x = 0, z = 0): void {
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    b.beam([x, h, z], [x + Math.cos(a) * r, 0, z + Math.sin(a) * r], 0.045);
  }
}

export const SET_PIECES: Record<string, Draw> = {
  camera(b) {
    b.set(1, GREY);
    tripod(b, 1.3, 0.55);
    b.set(1, BLACK);
    b.box(-0.3, 0.3, 1.32, 1.62, -0.12, 0.12);
    b.lathe(-0.12, 0, 0.17, 0.05, [
      [1, 1.62],
      [1, 1.9],
    ]);
    b.box(0.3, 0.55, 1.38, 1.56, -0.08, 0.08);
    b.box(0.55, 0.62, 1.32, 1.62, -0.15, 0.15);
    b.set(1, lamp(0xff2a20));
    b.box(-0.32, -0.29, 1.52, 1.56, -0.02, 0.02);
  },
  lamp(b) {
    b.set(1, GREY);
    tripod(b, 1.2, 0.65);
    b.beam([0, 1.1, 0], [0, 3.1, 0], 0.05);
    b.set(1, BLACK);
    b.box(-0.2, 0.02, 2.75, 3.65, -0.6, 0.6);
    b.set(1, lamp(0xfff2d8));
    b.box(0.02, 0.05, 2.8, 3.6, -0.55, 0.55);
  },
  tent(b) {
    b.set(1, STEEL);
    for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) b.beam([x, -0.7, z], [x, 2.25, z], 0.06);
    b.set(1, fixed(0x2f3338));
    b.taper(-1.7, 1.7, 2.2, 2.45, -1.7, 1.7, 1);
    b.taper(-1.7, 1.7, 2.45, 3.1, -1.7, 1.7, 0.08);
    b.box(-1.66, -1.62, 0.1, 2.2, -1.6, 1.6);
    // the monitors the producers watch, and their chairs
    b.set(1, BLACK);
    b.box(0.5, 1.0, 0, 0.95, -0.9, 0.9);
    for (const z of [-0.45, 0.45]) {
      b.set(1, BLACK);
      b.box(0.72, 0.8, 0.95, 1.45, z - 0.4, z + 0.4);
      b.set(1, lamp(0x7fa8c8));
      b.box(0.7, 0.72, 1.0, 1.4, z - 0.36, z + 0.36);
    }
    b.set(1, fixed(0x34465e));
    for (const z of [-0.5, 0.5]) {
      b.box(-0.45, 0, 0.55, 0.62, z - 0.25, z + 0.25);
      b.box(-0.5, -0.45, 0.6, 1.1, z - 0.25, z + 0.25);
      b.box(-0.42, -0.03, 0, 0.55, z - 0.2, z + 0.2);
    }
  },
  makeup(b) {
    b.set(1, WHITE);
    b.box(0.3, 0.8, 0.74, 0.8, -0.8, 0.8);
    b.set(1, GREY);
    for (const z of [-0.75, 0.75]) for (const x of [0.35, 0.75]) b.beam([x, 0, z], [x, 0.74, z], 0.05);
    b.set(1, WHITE);
    b.box(0.74, 0.8, 0.8, 1.6, -0.6, 0.6);
    b.set(1, fixed(0x9fb4c2));
    b.box(0.72, 0.74, 0.86, 1.54, -0.48, 0.48);
    b.set(1, lamp(0xffe2ac));
    for (let k = 0; k < 5; k++)
      for (const s of [-1, 1])
        b.box(0.69, 0.74, 0.86 + k * 0.15, 0.93 + k * 0.15, s * 0.54 - 0.035, s * 0.54 + 0.035);
    b.set(1, BLACK);
    b.box(-0.5, 0, 0.6, 0.68, -0.25, 0.25);
    b.box(-0.55, -0.49, 0.66, 1.25, -0.25, 0.25);
    b.beam([-0.25, 0, 0], [-0.25, 0.6, 0], 0.08);
    b.box(-0.45, -0.05, 0, 0.05, -0.2, 0.2);
  },
  table(b) {
    b.set(1, WHITE);
    b.box(-1.2, 1.2, 0.15, 0.78, -0.4, 0.4);
    b.set(1, STEEL);
    for (const x of [-0.8, -0.4])
      b.lathe(x, 0, 0.13, 0.13, [
        [1, 0.78],
        [1, 1.15],
        [0.5, 1.22],
      ]);
    b.set(1, fixed(0xc98f4a));
    b.box(0.1, 0.55, 0.78, 0.86, -0.25, 0.25);
    b.set(1, fixed(0x6f9a4a));
    b.box(0.7, 1.05, 0.78, 0.88, -0.22, 0.22);
  },
  crane(b) {
    b.set(1, BLACK);
    b.box(-0.8, 0.8, 0.25, 0.45, -0.5, 0.5);
    for (const x of [-0.6, 0.6])
      for (const s of [-1, 1]) b.wheel(x, 0.25, 0.25, s * 0.6 - 0.09, s * 0.6 + 0.09);
    b.beam([0, 0.4, 0], [0, 1.9, 0], 0.16);
    b.set(1, GREY);
    b.beam([-1.5, 1.35, 0], [4.6, 4.5, 0], 0.14);
    b.set(1, BLACK);
    b.box(-1.8, -1.3, 1.0, 1.55, -0.25, 0.25);
    b.box(4.4, 4.9, 4.0, 4.35, -0.15, 0.15);
    b.beam([4.6, 4.5, 0], [4.65, 4.3, 0], 0.06);
  },
  rail(b) {
    // posts and velvet ropes along a red carpet
    for (let k = 0; k <= 4; k++) {
      const x = -2.8 + k * 1.4;
      b.set(1, fixed(0xc9a13a));
      b.lathe(
        x,
        0,
        0.14,
        0.14,
        [
          [1, 0],
          [1, 0.04],
          [0.25, 0.06],
          [0.2, 0.92],
          [0.45, 0.98],
          [0.2, 1.04],
        ],
        6,
      );
      if (k === 4) continue;
      b.set(1, RED);
      b.beam([x, 0.9, 0], [x + 0.7, 0.66, 0], 0.05);
      b.beam([x + 0.7, 0.66, 0], [x + 1.4, 0.9, 0], 0.05);
    }
  },
  carpet(b) {
    b.set(1, RED);
    b.box(-3.5, 3.5, 0, 0.03, -1.1, 1.1);
  },
  /** A short length of it: laid one after the other they follow the ground. */
  runner(b) {
    b.set(1, RED);
    b.box(-0.32, 0.32, 0, 0.03, -1.1, 1.1);
  },
  bench(b) {
    b.set(1, WOOD);
    for (const z of [-0.22, 0, 0.22]) b.box(-0.9, 0.9, 0.42, 0.47, z - 0.09, z + 0.09);
    b.box(-0.9, 0.9, 0.6, 0.85, 0.32, 0.37);
    b.set(1, BLACK);
    for (const x of [-0.7, 0.7]) {
      b.box(x - 0.04, x + 0.04, 0, 0.42, -0.28, 0.3);
      b.box(x - 0.03, x + 0.03, 0.42, 0.85, 0.29, 0.33);
    }
    // snow on it: this one is only there in winter
    b.set(1, WHITE);
    b.box(-0.88, 0.88, 0.47, 0.51, -0.28, 0.28);
  },
  ramp(b) {
    b.set(1, WOOD);
    b.prism([[-2.1, 0], [-0.4, 0], [-0.4, 0.42]], -1.1, 1.1); // prettier-ignore
    b.prism([[-0.4, 0], [2.1, 0], [2.1, 1.3], [1.9, 1.3], [-0.4, 0.42]], -1.1, 1.1); // prettier-ignore
    b.set(1, fixed(0xe6b21c));
    for (const s of [-1, 1]) b.box(1.86, 2.14, 1.2, 1.34, s * 1.02 - 0.09, s * 1.02 + 0.09);
  },
  bike(b) {
    b.set(1, BLACK);
    for (const x of [-0.72, 0.72]) b.wheel(x, 0.33, 0.33, -0.06, 0.06, 12);
    b.set(1);
    b.prism(
      [
        [-0.75, 0.75],
        [-0.2, 0.62],
        [0.35, 0.72],
        [0.3, 0.98],
        [-0.05, 0.9],
        [-0.75, 0.88],
      ],
      -0.12,
      0.12,
    );
    b.set(1, GREY);
    b.box(-0.28, 0.26, 0.28, 0.62, -0.13, 0.13);
    b.beam([0.35, 0.95, 0], [0.72, 0.33, 0], 0.07);
    b.beam([0.3, 1.05, -0.36], [0.3, 1.05, 0.36], 0.04);
    b.beam([0.32, 0.9, 0], [0.3, 1.05, 0], 0.06);
    b.beam([-0.2, 0.4, 0], [-0.72, 0.33, 0], 0.06);
    b.set(1, lamp(0xfff0cc));
    b.box(0.46, 0.52, 0.8, 0.92, -0.07, 0.07);
  },
  generator(b) {
    b.set(1, fixed(0xc77f1e));
    b.box(-1.1, 1.1, 0.25, 1.3, -0.6, 0.6);
    b.set(1, BLACK);
    for (const x of [-0.7, 0.7])
      for (const s of [-1, 1]) b.wheel(x, 0.24, 0.24, s * 0.62 - 0.06, s * 0.62 + 0.06);
    b.box(1.1, 1.13, 0.4, 1.15, -0.45, 0.45);
    b.beam([-0.8, 1.3, 0.3], [-0.8, 1.6, 0.3], 0.1);
  },
  mat(b) {
    b.set(1, fixed(0x2456b8));
    b.box(-1.3, 1.3, 0, 0.3, -1, 1);
    b.set(1, fixed(0x1b3f86));
    b.box(-1.32, 1.32, 0.12, 0.17, -1.02, 1.02);
  },
  stall(b) {
    // a street kitchen of a town that is not here
    b.set(1, fixed(0x2a2d33));
    b.box(-0.3, 1.1, 0, 0.95, -1.3, 1.3);
    b.set(1, STEEL);
    b.box(-0.4, 1.2, 0.95, 1.0, -1.35, 1.35);
    b.set(1, BLACK);
    for (const z of [-1.25, 1.25]) for (const x of [-1.0, 1.05]) b.beam([x, 0, z], [x, 2.35, z], 0.06);
    b.set(1, fixed(0x3a2440));
    b.box(-1.15, 1.25, 2.35, 2.45, -1.4, 1.4);
    b.set(1, lamp(0xff3fa0));
    b.box(1.25, 1.3, 2.3, 2.38, -1.35, 1.35);
    b.box(-1.2, -1.15, 2.3, 2.38, -1.35, 1.35);
    b.set(1, lamp(0x35e0ff));
    b.box(1.1, 1.13, 0.3, 0.36, -1.2, 1.2);
    b.box(1.1, 1.13, 0.55, 0.61, -1.2, 1.2);
    for (const z of [-0.8, 0, 0.8]) b.beam([0.4, 2.18, z], [0.4, 2.36, z], 0.02);
    b.set(1, lamp(0xffa040));
    for (const z of [-0.8, 0, 0.8])
      b.lathe(
        0.4,
        z,
        0.13,
        0.13,
        [
          [0.5, 1.95],
          [1, 2.05],
          [0.5, 2.2],
        ],
        6,
      );
    b.set(1, STEEL);
    for (const z of [-0.6, 0.3])
      b.lathe(0.4, z, 0.2, 0.2, [
        [1, 1.0],
        [1, 1.22],
      ]);
  },
  sign(b) {
    // an upright sign of light, strokes that are no letters; colour by mask
    b.set(1, BLACK);
    b.box(-0.35, 0.35, 0, 0.12, -0.28, 0.28);
    b.beam([0, 0.1, 0], [0, 4.2, 0], 0.09);
    b.box(-0.08, 0.08, 1.3, 4.2, 0.04, 0.84);
    [
      [0xff2f8f, 0x36e6ff],
      [0x36e6ff, 0xffb02e],
      [0x9b5cff, 0x4dff9a],
    ].forEach(([a, c], k) => {
      for (const s of [-1, 1]) {
        const [x0, x1] = s > 0 ? [0.08, 0.11] : [-0.11, -0.08];
        b.set(1, lamp(a!), 1 << k);
        for (let q = 0; q < 4; q++) {
          const y = 1.5 + q * 0.67;
          b.box(x0, x1, y + 0.4, y + 0.46, 0.16, 0.72);
          b.box(x0, x1, y, y + 0.4, q % 2 ? 0.2 : 0.6, q % 2 ? 0.26 : 0.66);
          b.box(x0, x1, y + 0.16, y + 0.22, 0.3, 0.56);
        }
        b.set(1, lamp(c!), 1 << k);
        b.box(x0, x1, 1.32, 1.36, 0.06, 0.82);
        b.box(x0, x1, 4.14, 4.18, 0.06, 0.82);
      }
    });
    b.optional = 0;
  },
  // ---- the effects of the chase
  /** A small rocket: a tube with a red point, four fins, a dark nozzle (its flame: street/bangs.ts). */
  rocket(b) {
    b.set(1, fixed(0xd8d6ce));
    b.box(-0.35, 0.3, -0.045, 0.045, -0.03, 0.03);
    b.box(-0.35, 0.3, -0.03, 0.03, -0.045, 0.045);
    b.set(1, RED);
    b.taper(0.3, 0.46, -0.04, 0.04, -0.04, 0.04, 0.2);
    b.box(-0.05, 0.02, -0.056, 0.056, -0.056, 0.056);
    b.set(1, fixed(0x33363b));
    b.box(-0.42, -0.35, -0.03, 0.03, -0.03, 0.03);
    b.box(-0.4, -0.22, -0.14, 0.14, -0.008, 0.008);
    b.box(-0.4, -0.22, -0.008, 0.008, -0.14, 0.14);
  },
  /** A puff of smoke in the instance's colour, or (mask 1, 2) of fire. */
  puff(b) {
    const ball = (): void =>
      b.lathe(
        0,
        0,
        0.5,
        0.5,
        [
          [0.35, -0.46],
          [0.85, -0.26],
          [1, 0],
          [0.82, 0.29],
          [0.32, 0.47],
        ],
        7,
      );
    b.set(1, null, 4);
    ball();
    b.set(1, lamp(0xff8a24), 1);
    ball();
    b.set(1, lamp(0xffd860), 2);
    ball();
    b.optional = 0;
  },
};
