// Things of a parade that go or stand by themselves (M9 part 14), and its animals. Metres, x ahead.
import { fixed, type GeoBuilder, lamp } from '../agents/geo-builder';

type Draw = (b: GeoBuilder) => void;

const WOOD = fixed(0x7a5634);
const DARK = fixed(0x1a1b1f);
const WHITE = fixed(0xf1efe8);
const RAINBOW = [0xd6242c, 0xf08a1c, 0xf4d21f, 0x2a9a4a, 0x2456b8, 0x7a2f92];

/** Things of a parade that go or stand by themselves. */
export const OWN: Record<string, Draw> = {
  droid(b) {
    b.set(1, WHITE);
    b.lathe(
      0,
      0,
      0.24,
      0.24,
      [
        [1, 0.2],
        [1, 0.78],
      ],
      10,
    );
    b.set(1);
    b.lathe(
      0,
      0,
      0.245,
      0.245,
      [
        [1.01, 0.62],
        [1.01, 0.72],
      ],
      10,
    );
    b.box(0.2, 0.26, 0.3, 0.52, -0.08, 0.08);
    b.set(1, fixed(0xb9bec6));
    b.lathe(
      0,
      0,
      0.24,
      0.24,
      [
        [1, 0.8],
        [0.85, 0.94],
        [0.4, 1.05],
      ],
      10,
    );
    b.set(1, lamp(0x4aa0ff));
    b.box(0.17, 0.235, 0.87, 0.93, -0.035, 0.035);
    for (const s of [-1, 1]) {
      b.set(1, WHITE);
      b.box(-0.07, 0.07, 0.1, 0.74, s * 0.31 - 0.045, s * 0.31 + 0.045);
      b.set(1, DARK);
      b.box(-0.16, 0.16, 0, 0.12, s * 0.31 - 0.06, s * 0.31 + 0.06);
    }
  },
  longflag(b) {
    // a flag of ten metres, carried flat by those who walk at its sides
    RAINBOW.forEach((c, k) => {
      b.set(1, fixed(c));
      for (let q = 0; q < 8; q++) {
        const [xa, xb] = [-5 + q * 1.25, -3.75 + q * 1.25];
        const [ya, yb] = [1.02 + 0.06 * Math.sin(q * 1.9), 1.02 + 0.06 * Math.sin((q + 1) * 1.9)];
        const [z0, z1] = [-1.2 + k * 0.4, -0.8 + k * 0.4];
        const mid: [number, number, number] = [(xa + xb) / 2, (ya + yb) / 2, (z0 + z1) / 2];
        for (const e of [-0.012, 0.012])
          b.quad([xa, ya + e, z0], [xb, yb + e, z0], [xb, yb + e, z1], [xa, ya + e, z1], mid);
      }
    });
  },
  float(b) {
    // a lorry with a deck of music: cab, deck, loudspeakers, an arch of balloons
    b.set(1);
    b.prism(
      [
        [2.6, 0.45],
        [4.4, 0.45],
        [4.4, 1.5],
        [4.1, 2.5],
        [2.6, 2.5],
      ],
      -1.15,
      1.15,
    );
    b.set(1, fixed(0x2c3a46));
    b.box(4.16, 4.36, 1.55, 2.2, -1.0, 1.0);
    b.set(1, WHITE);
    b.box(-4.4, 2.5, 0.75, 1.15, -1.2, 1.2);
    RAINBOW.forEach((c, k) => {
      b.set(1, fixed(c));
      for (const s of [-1, 1])
        b.box(-4.38 + k * 1.14, -3.24 + k * 1.14, 0.5, 1.1, s * 1.2 - 0.02, s * 1.2 + 0.02);
    });
    b.set(1, DARK);
    for (const x of [-3.2, -2.1, 3.4])
      for (const s of [-1, 1]) b.wheel(x, 0.45, 0.45, s * 0.98 - 0.13, s * 0.98 + 0.13);
    for (const s of [-1, 1])
      for (let k = 0; k < 2; k++)
        b.box(1.5, 2.3, 1.15 + k * 0.92, 2.03 + k * 0.92, s * 0.7 - 0.4, s * 0.7 + 0.4);
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI;
      b.set(1, fixed(RAINBOW[k % 6]!));
      const [y, z] = [1.3 + Math.sin(a) * 2.0, Math.cos(a) * 1.1];
      b.lathe(
        -4.1,
        z,
        0.24,
        0.24,
        [
          [0.4, y - 0.22],
          [1, y - 0.05],
          [1, y + 0.08],
          [0.35, y + 0.24],
        ],
        6,
      );
    }
  },
  /** What a march carries across its front: cloth between two poles, strokes that are no words. */
  streamer(b) {
    b.set(1, WOOD);
    for (const z of [-2.1, 2.1]) b.beam([0.3, 0.8, z], [0.3, 2.2, z], 0.04);
    b.set(1, WHITE);
    b.box(0.29, 0.31, 1.0, 2.1, -2.1, 2.1);
    b.set(1);
    for (let k = 0; k < 9; k++) {
      const z = -1.75 + k * 0.42;
      if (k === 4) continue;
      b.box(0.31, 0.325, 1.35, 1.85, z - 0.05, z + 0.05);
      b.box(0.31, 0.325, k % 2 ? 1.35 : 1.78, k % 2 ? 1.42 : 1.85, z, z + 0.26);
    }
  },
  /** The marked beginning and end of a way: two posts and a band across, one metre of half width. */
  gateway(b) {
    b.set(1, WHITE);
    for (const z of [-1, 1]) b.box(-0.09, 0.09, 0, 3.6, z - 0.03, z + 0.03);
    b.set(1);
    b.box(-0.06, 0.06, 3.0, 3.6, -1, 1);
  },
  /** What a speaker stands on. */
  crate(b) {
    b.set(1, WOOD);
    b.box(-0.7, 0.7, 0, 0.55, -0.7, 0.7);
  },
  bonfire(b) {
    b.set(1, fixed(0x4a3320));
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      b.beam(
        [Math.cos(a) * 0.9, 0.05, Math.sin(a) * 0.9],
        [-Math.cos(a) * 0.1, 1.5, -Math.sin(a) * 0.1],
        0.14,
      );
    }
    b.set(1, lamp(0xff7a1c));
    b.lathe(0, 0, 0.6, 0.6, [
      [0.8, 0.1],
      [1, 0.6],
      [0.45, 1.5],
      [0.05, 2.3],
    ]);
    b.set(1, lamp(0xffd35a));
    b.lathe(
      0.35,
      0.2,
      0.25,
      0.25,
      [
        [0.8, 0.1],
        [1, 0.5],
        [0.05, 1.5],
      ],
      6,
    );
  },
};

/** Four legs that walk (batch.ts: the dog's way): legs up to 0.47 of the height, groups 1 and 2 by pairs. */
function beast(
  b: GeoBuilder,
  H: number,
  long: number,
  deep: number,
  neck: readonly [number, number],
  coat: readonly [number, number, number] | null,
): void {
  const hip = 0.47 * H;
  const w = 0.2;
  for (const [x, z, g] of [
    [long * 0.4, -w, 1],
    [long * 0.4, w, 2],
    [-long * 0.4, -w, 2],
    [-long * 0.4, w, 1],
  ] as const) {
    b.set(1, coat, 0, g);
    b.taper(x - 0.07, x + 0.07, 0, hip + 0.05, z - 0.06, z + 0.06, 1.35);
  }
  b.set(1, coat, 0, 0);
  b.taper(-long / 2, long / 2, hip, hip + deep, -0.3, 0.3, 0.92, 0.8);
  b.beam([long * 0.42, hip + deep * 0.6, 0], [neck[0], neck[1], 0], 0.28);
  b.beam([neck[0] - 0.05, neck[1], 0], [neck[0] + 0.5, neck[1] - 0.12, 0], 0.24);
}

/** Animals: height and what to draw. */
export const BEASTS: Record<string, [number, Draw]> = {
  camel: [
    2.5,
    (b) => {
      const coat = fixed(0xb48a55) as [number, number, number];
      beast(b, 2.5, 1.7, 0.62, [1.55, 2.3], coat);
      b.set(1, coat);
      b.taper(-0.35, 0.35, 1.72, 2.2, -0.22, 0.22, 0.45);
      b.set(1, fixed(0xa5282c));
      b.taper(-0.5, 0.5, 1.15, 1.82, -0.32, 0.32, 0.9, 0.85);
    },
  ],
  horse: [
    2.2,
    (b) => {
      const coat = fixed(0xeeebe4) as [number, number, number];
      beast(b, 2.2, 1.6, 0.6, [1.2, 2.05], coat);
      b.set(1, fixed(0xcfcac0));
      b.beam([-0.8, 1.55, 0], [-1.0, 0.8, 0], 0.12);
      b.set(1, fixed(0x7d1f24));
      b.box(-0.35, 0.35, 1.58, 1.68, -0.3, 0.3);
    },
  ],
};
/** The seat over the ground (m): a rider's feet are this much lower than on their own legs. */
export const SEAT_M: Record<string, number> = { camel: 2.0, horse: 1.66 };
