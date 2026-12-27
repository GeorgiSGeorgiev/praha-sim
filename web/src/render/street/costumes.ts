// What people wear at the parades and gatherings of the year (M9 part 14), in the person's own space (metres, x
// ahead, y up, z to the right, feet at the origin). Costumes by kind, none of anybody's characters: no marks.
import { fixed, type GeoBuilder, lamp } from '../agents/geo-builder';

type Draw = (b: GeoBuilder) => void;

/** Where a raised hand and one before the chest are (x, y, z; m). */
const CHEST = [0.26, 1.13, 0.15] as const;

const GOLD = fixed(0xd9a92c);
const DARK = fixed(0x1a1b1f);
const WOOD = fixed(0x7a5634);
const WHITE = fixed(0xf1efe8);

export const COSTUMES: Record<string, Draw> = {
  // ---- science fiction: plates and helmet, hood, cape, a blade of light
  armour(b) {
    b.set(1);
    b.taper(-0.16, 0.16, 0.94, 1.44, -0.22, 0.22, 1, 1.1);
    for (const s of [-1, 1]) b.box(-0.09, 0.09, 1.28, 1.46, s * 0.3 - 0.07, s * 0.3 + 0.07);
    b.lathe(0, 0, 0.15, 0.14, [
      [0.8, 1.45],
      [1.08, 1.53],
      [1, 1.7],
      [0.6, 1.81],
    ]);
    b.set(1, DARK);
    b.box(-0.17, 0.17, 0.9, 0.95, -0.23, 0.23);
    b.box(0.08, 0.165, 1.6, 1.66, -0.09, 0.09);
    b.box(0.1, 0.17, 1.48, 1.52, -0.05, 0.05);
  },
  /** What shows of a shirt under a jacket. */
  shirtfront(b) {
    b.set(1);
    b.quad([0.139, 1.02, -0.012], [0.139, 1.02, 0.012], [0.098, 1.42, 0.055], [0.098, 1.42, -0.055], [0, 1.2, 0]); // prettier-ignore
    b.quad([0.139, 1.27, -0.036], [0.139, 1.27, 0.036], [0.098, 1.42, 0.055], [0.098, 1.42, -0.055], [0, 1.2, 0]); // prettier-ignore
  },
  // ---- film sets
  bowtie(b) {
    b.set(1, DARK);
    for (const s of [-1, 1]) b.beam([0.112, 1.405, 0], [0.112, 1.405, s * 0.062], 0.042);
  },
  beret(b) {
    b.set(1);
    b.lathe(-0.01, 0.02, 0.125, 0.125, [[0.86, 1.7], [1.12, 1.75], [0.9, 1.8], [0.25, 1.815]]); // prettier-ignore
  },
  /** Patches of a uniform, over jacket and trousers. */
  camo(b) {
    const spots = [[1.3, 0.1], [1.12, -0.12], [1.36, -0.1], [1.02, 0.08], [1.2, 0.02]] as const; // prettier-ignore
    spots.forEach(([y, z], k) => {
      b.set(1, fixed(k % 2 ? 0x2e3a22 : 0x6a5836));
      for (const s of [-1, 1])
        b.box(s * 0.135 - 0.012, s * 0.135 + 0.012, y - 0.04, y + 0.045, z - 0.055, z + 0.05);
    });
  },
  /** Field glasses before the eyes. */
  glasses(b) {
    b.set(1, DARK);
    for (const s of [-1, 1]) b.beam([0.1, 1.635, s * 0.034], [0.27, 1.635, s * 0.042], 0.055);
  },
  /** Shoulders of a padded jacket, and its hem. */
  padded(b) {
    b.set(1);
    for (const s of [-1, 1]) {
      b.beam([0, 1.38, s * 0.17], [0, 1.33, s * 0.31], 0.17);
      b.box(-0.15, 0.15, 1.02, 1.1, s * 0.12 - 0.1, s * 0.12 + 0.1);
    }
  },
  knot(b) {
    b.set(1);
    b.lathe(-0.02, 0, 0.062, 0.062, [[0.6, 1.76], [1, 1.82], [0.8, 1.89], [0.2, 1.92]]); // prettier-ignore
  },
  /** A clear raincoat: what one sees of it are its wet edges. */
  raincoat(b) {
    b.set(1, fixed(0x8fa3ad));
    for (const s of [-1, 1]) {
      b.beam([0.16, 1.4, s * 0.09], [0.2, 0.55, s * 0.16], 0.014);
      b.beam([-0.16, 1.4, s * 0.12], [-0.2, 0.55, s * 0.17], 0.014);
      b.beam([0.2, 0.55, s * 0.16], [-0.2, 0.55, s * 0.17], 0.018);
      b.beam([0.05, 1.42, s * 0.2], [0.03, 0.98, s * 0.33], 0.014);
    }
    b.beam([0.2, 0.55, -0.16], [0.2, 0.55, 0.16], 0.018);
    b.beam([-0.2, 0.55, -0.17], [-0.2, 0.55, 0.17], 0.018);
  },
  hood(b) {
    b.set(0.9);
    b.lathe(-0.06, 0, 0.14, 0.135, [
      [1.25, 1.4],
      [1.05, 1.55],
      [1, 1.68],
      [0.45, 1.8],
    ]);
  },
  cape(b) {
    b.set(1);
    b.prism(
      [
        [-0.13, 1.45],
        [-0.17, 1.45],
        [-0.42, 0.2],
        [-0.36, 0.2],
      ],
      -0.3,
      0.3,
    );
  },
  blade(b) {
    const [x, y, z] = CHEST;
    b.set(1, fixed(0x8b8f96));
    b.beam([x - 0.02, y - 0.12, z], [x + 0.05, y + 0.14, z], 0.045);
    [0x3a8cff, 0x35e06a, 0xff3528].forEach((c, k) => {
      b.set(1, lamp(c), 1 << k);
      b.beam([x + 0.05, y + 0.14, z], [x + 0.32, y + 1.1, z], 0.04);
    });
    b.optional = 0;
  },
  // ---- St Nicholas Eve
  mitre(b) {
    b.set(1, WHITE);
    b.prism(
      [
        [-0.12, 1.62],
        [0.12, 1.62],
        [0.02, 2.02],
        [-0.02, 2.02],
      ],
      -0.11,
      0.11,
    );
    b.set(1, GOLD);
    b.box(-0.125, 0.125, 1.62, 1.68, -0.115, 0.115);
    b.prism(
      [
        [0.112, 1.68],
        [0.128, 1.68],
        [0.04, 1.97],
        [0.026, 1.97],
      ],
      -0.02,
      0.02,
    );
  },
  crozier(b) {
    const [x, , z] = CHEST;
    b.set(1, GOLD);
    b.beam([x, 0.12, z], [x, 1.95, z], 0.035);
    b.beam([x, 1.95, z], [x + 0.12, 2.1, z], 0.035);
    b.beam([x + 0.12, 2.1, z], [x + 0.24, 1.98, z], 0.035);
    b.beam([x + 0.24, 1.98, z], [x + 0.15, 1.87, z], 0.035);
  },
  beard(b) {
    b.set(1, WHITE);
    b.taper(0.05, 0.15, 1.3, 1.55, -0.075, 0.075, 1, 1.15);
  },
  wings(b) {
    b.set(1, fixed(0xfaf8f2));
    for (const s of [-1, 1]) {
      const c: [number, number, number] = [-0.18, 1.2, s * 0.35];
      const P: [number, number][] = [
        [1.0, 0.05],
        [1.62, 0.36],
        [1.5, 0.72],
        [0.92, 0.52],
      ];
      for (const x of [-0.2, -0.16])
        b.quad(
          [x, P[0]![0], s * P[0]![1]],
          [x, P[1]![0], s * P[1]![1]],
          [x, P[2]![0], s * P[2]![1]],
          [x, P[3]![0], s * P[3]![1]],
          c,
        );
      for (let k = 0; k < 4; k++) {
        const [p, q] = [P[k]!, P[(k + 1) % 4]!];
        b.quad(
          [-0.2, p[0], s * p[1]],
          [-0.2, q[0], s * q[1]],
          [-0.16, q[0], s * q[1]],
          [-0.16, p[0], s * p[1]],
          c,
        );
      }
    }
    b.set(1, lamp(0xf5d77a));
    b.lathe(
      0,
      0,
      0.13,
      0.13,
      [
        [0.95, 1.86],
        [1, 1.875],
        [0.95, 1.89],
      ],
      10,
    );
  },
  horns(b) {
    b.set(1, fixed(0x2a1712));
    b.lathe(-0.01, 0, 0.115, 0.105, [
      [1.02, 1.58],
      [1, 1.68],
      [0.6, 1.76],
    ]);
    b.set(1, fixed(0xb3221c));
    for (const s of [-1, 1]) {
      b.beam([0, 1.7, s * 0.07], [0.02, 1.83, s * 0.14], 0.05);
      b.beam([0.02, 1.83, s * 0.14], [0.07, 1.94, s * 0.12], 0.03);
    }
    b.beam([-0.2, 0.75, 0], [-0.42, 0.45, 0], 0.03);
    b.beam([-0.42, 0.45, 0], [-0.55, 0.62, 0], 0.03);
  },
  sack(b) {
    b.set(1, fixed(0x8f7650));
    b.lathe(-0.36, 0, 0.21, 0.24, [
      [0.55, 0.78],
      [1, 0.95],
      [0.85, 1.25],
      [0.25, 1.44],
    ]);
  },
  // ---- kings, carnival, witches, baroque
  crown(b) {
    b.set(1, GOLD);
    b.lathe(0, 0, 0.115, 0.11, [
      [1, 1.66],
      [1.1, 1.76],
    ]);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const [x, z] = [Math.cos(a) * 0.115, Math.sin(a) * 0.11];
      b.beam([x, 1.75, z], [x * 1.12, 1.86, z * 1.12], 0.035);
    }
  },
  mask(b) {
    // a big animal head: ears, snout
    b.set(1);
    b.lathe(0, 0, 0.21, 0.2, [
      [0.7, 1.42],
      [1.05, 1.56],
      [1, 1.76],
      [0.55, 1.9],
    ]);
    b.taper(0.15, 0.4, 1.5, 1.64, -0.08, 0.08, 0.85);
    for (const s of [-1, 1]) b.taper(-0.05, 0.03, 1.82, 2.04, s * 0.13 - 0.05, s * 0.13 + 0.05, 0.3);
    b.set(1, DARK);
    b.box(0.38, 0.42, 1.55, 1.62, -0.05, 0.05);
    for (const s of [-1, 1]) b.box(0.19, 0.215, 1.7, 1.75, s * 0.09 - 0.025, s * 0.09 + 0.025);
  },
  cone(b) {
    b.set(1);
    b.lathe(0, 0, 0.12, 0.115, [
      [1.05, 1.64],
      [0.55, 1.88],
      [0.08, 2.12],
    ]);
  },
  brim(b) {
    b.set(1);
    b.lathe(0, 0, 0.27, 0.27, [
      [1, 1.65],
      [1, 1.67],
      [0.42, 1.68],
    ]);
  },
  broom(b) {
    const [x, y, z] = CHEST;
    b.set(1, WOOD);
    b.beam([x - 0.3, y - 0.75, z], [x + 0.22, y + 0.6, z], 0.035);
    b.set(1, fixed(0xb08a45));
    b.beam([x + 0.21, y + 0.57, z], [x + 0.4, y + 1.05, z], 0.1);
  },
  tricorn(b) {
    b.set(1, fixed(0xe9e4d8));
    b.lathe(-0.02, 0, 0.125, 0.12, [
      [1.05, 1.42],
      [1.05, 1.6],
      [0.8, 1.69],
    ]);
    b.set(1);
    b.lathe(
      0.02,
      0,
      0.24,
      0.24,
      [
        [0.75, 1.66],
        [1, 1.74],
        [0.45, 1.75],
        [0.35, 1.8],
      ],
      3,
    );
  },
  drum(b) {
    b.set(1);
    b.lathe(
      0.42,
      0,
      0.23,
      0.23,
      [
        [1, 0.76],
        [1, 1.06],
      ],
      10,
    );
    b.set(1, WHITE);
    b.lathe(
      0.42,
      0,
      0.24,
      0.24,
      [
        [1, 1.05],
        [1, 1.08],
      ],
      10,
    );
    b.lathe(
      0.42,
      0,
      0.24,
      0.24,
      [
        [1, 0.74],
        [1, 0.77],
      ],
      10,
    );
    b.set(1, DARK);
    b.beam([0.2, 1.05, -0.2], [-0.02, 1.44, 0.12], 0.04);
  },
};
