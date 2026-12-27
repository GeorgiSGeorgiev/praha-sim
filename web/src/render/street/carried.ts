// What people carry at the parades and gatherings (M9 part 14), in the person's own space (metres): in the raised
// right hand (HAND) or before the chest (CHEST); looks.ts says which way a piece is held.
import { fixed, type GeoBuilder, lamp } from '../agents/geo-builder';

type Draw = (b: GeoBuilder) => void;

/** Where a raised hand and one before the chest are (x, y, z; m). */
const HAND = [0.08, 1.93, 0.18] as const;
const CHEST = [0.26, 1.13, 0.15] as const;

const GOLD = fixed(0xd9a92c);
const DARK = fixed(0x1a1b1f);
const WOOD = fixed(0x7a5634);
const WHITE = fixed(0xf1efe8);
const RAINBOW = [0xd6242c, 0xf08a1c, 0xf4d21f, 0x2a9a4a, 0x2456b8, 0x7a2f92];

export const CARRIED: Record<string, Draw> = {
  // ---- carried
  lantern(b) {
    const [x, y, z] = HAND;
    b.set(1, WOOD);
    b.beam([x, y - 0.25, z], [x + 0.55, y + 0.35, z], 0.025);
    b.set(1, DARK);
    b.beam([x + 0.55, y + 0.35, z], [x + 0.55, y + 0.22, z], 0.015);
    [0xffb648, 0xff5a3c, 0x5aa8ff, 0x7ad66a].forEach((c, k) => {
      b.set(1, lamp(c), 1 << k);
      b.lathe(x + 0.55, z, 0.13, 0.13, [
        [0.5, y - 0.1],
        [1, y],
        [1, y + 0.12],
        [0.5, y + 0.22],
      ]);
    });
    b.optional = 0;
  },
  /** Held out with both arms (pose 12). */
  pistol(b) {
    b.set(1, DARK);
    b.beam([0.56, 1.41, 0], [0.76, 1.41, 0], 0.04);
    b.beam([0.58, 1.4, 0], [0.56, 1.31, 0], 0.035);
  },
  /** The board that says which take it is; its bar falls. */
  slate(b) {
    const [x, y, z] = HAND;
    b.set(1, DARK);
    b.box(x + 0.02, x + 0.05, y - 0.05, y + 0.18, z - 0.17, z + 0.17);
    for (let k = 0; k < 6; k++) {
      b.set(1, k % 2 ? DARK : WHITE);
      b.box(x + 0.02, x + 0.05, y + 0.19, y + 0.24, z - 0.17 + k * 0.057, z - 0.113 + k * 0.057);
    }
  },
  suitcase(b) {
    b.set(1, fixed(0x5a3a22));
    b.box(-0.3, 0.3, 0.12, 0.55, 0.3, 0.46);
    b.set(1, DARK);
    b.beam([-0.08, 0.6, 0.38], [0.08, 0.6, 0.38], 0.03);
  },
  bagred(b) {
    b.set(1, fixed(0xc2201f));
    b.taper(-0.24, 0.24, 0.36, 0.66, 0.26, 0.48, 0.85, 0.7);
    b.set(1, DARK);
    b.beam([-0.02, 0.66, 0.36], [-0.02, 0.78, 0.33], 0.03);
  },
  /** A snowflake or a drop: stretched by its instance. */
  flake(b) {
    b.set(1, lamp(0xdfeaf4));
    b.box(-0.5, 0.5, -0.5, 0.5, -0.5, 0.5);
  },
  candle(b) {
    const [x, y, z] = CHEST;
    b.set(1, WHITE);
    b.lathe(
      x + 0.03,
      z,
      0.03,
      0.03,
      [
        [1, y],
        [1, y + 0.13],
      ],
      6,
    );
    b.set(1, lamp(0xffc25a));
    b.lathe(
      x + 0.03,
      z,
      0.024,
      0.024,
      [
        [0.5, y + 0.13],
        [1, y + 0.16],
        [0.1, y + 0.23],
      ],
      6,
    );
  },
  star(b) {
    const [x, y, z] = HAND;
    b.set(1, WOOD);
    b.beam([x, y - 0.7, z], [x, y + 0.95, z], 0.035);
    b.set(1, lamp(0xffd04a));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      const n = 0.13;
      const o: [number, number, number] = [x, y + 1.25 + c * 0.2, z + s * 0.2];
      const tip = [y + 1.25 + c * 0.42, z + s * 0.42] as const;
      const l = [y + 1.25 - s * n, z + c * n] as const;
      const r = [y + 1.25 + s * n, z - c * n] as const;
      for (const e of [-0.04, 0.04])
        b.tri([x + e, tip[0], tip[1]], [x + e, l[0], l[1]], [x + e, r[0], r[1]], o);
      b.quad(
        [x - 0.04, tip[0], tip[1]],
        [x + 0.04, tip[0], tip[1]],
        [x + 0.04, l[0], l[1]],
        [x - 0.04, l[0], l[1]],
        o,
      );
      b.quad(
        [x - 0.04, tip[0], tip[1]],
        [x + 0.04, tip[0], tip[1]],
        [x + 0.04, r[0], r[1]],
        [x - 0.04, r[0], r[1]],
        o,
      );
    }
  },
  branch(b) {
    const [x, y, z] = CHEST;
    b.set(1, WOOD);
    b.beam([x, y - 0.1, z], [x + 0.08, y + 0.35, z], 0.018);
    b.set(1, fixed(0xf3b9cc));
    for (const [dx, dy, dz] of [
      [0.02, 0.2, 0.05],
      [0.1, 0.3, -0.04],
      [0.06, 0.4, 0.03],
    ] as const)
      b.box(x + dx - 0.04, x + dx + 0.04, y + dy - 0.04, y + dy + 0.04, z + dz - 0.04, z + dz + 0.04);
  },
  banner(b) {
    const [x, y, z] = HAND;
    b.set(1, WOOD);
    b.beam([x, y - 0.8, z], [x, y + 1.5, z], 0.035);
    b.beam([x, y + 1.42, z - 0.5], [x, y + 1.42, z + 0.5], 0.03);
    b.set(1);
    b.box(x + 0.018, x + 0.034, y + 0.2, y + 1.4, z - 0.45, z + 0.45);
    b.set(1, GOLD);
    b.box(x + 0.012, x + 0.04, y + 0.12, y + 0.2, z - 0.45, z + 0.45);
  },
  rainbow(b) {
    const [x, y, z] = HAND;
    b.set(1, fixed(0x9a9da2));
    b.beam([x, y - 0.6, z], [x, y + 1.5, z], 0.03);
    // the cloth streams back in three waves
    const at = [0, 0.09, -0.05, 0.07];
    RAINBOW.forEach((c, k) => {
      b.set(1, fixed(c));
      const y1 = y + 1.46 - k * 0.13;
      for (let q = 0; q < 3; q++) {
        const [xa, xb] = [x - q * 0.4, x - (q + 1) * 0.4];
        const [za, zb] = [z + at[q]!, z + at[q + 1]!];
        const mid: [number, number, number] = [(xa + xb) / 2, y1 - 0.06, (za + zb) / 2];
        for (const e of [-0.012, 0.012])
          b.quad([xa, y1, za + e], [xb, y1, zb + e], [xb, y1 - 0.13, zb + e], [xa, y1 - 0.13, za + e], mid);
      }
    });
  },
  balloon(b) {
    const [x, y, z] = HAND;
    b.set(1, fixed(0xd8d8d4));
    b.beam([x, y, z], [x - 0.1, y + 0.8, z], 0.008);
    b.set(1);
    b.lathe(x - 0.1, z, 0.17, 0.17, [
      [0.2, y + 0.78],
      [0.95, y + 0.98],
      [1, y + 1.1],
      [0.6, y + 1.24],
    ]);
  },
};
