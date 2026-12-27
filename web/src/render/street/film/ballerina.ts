// Ballerina (docs/film-shoots.md F): what the crew put up on the quay before the round window of the vault, the crash
// in the street below the National Theatre, the screen over the entrance of the New Stage. Signs are our own drawings.
import { fixed, type GeoBuilder, lamp } from '../../agents/geo-builder';
import { type Draw, INK, slab } from './shapes';

const STEEL = fixed(0x2c2f34);
const NEON = lamp(0xb80008);
const GOLD = lamp(0xb8560a);
const FROST = lamp(0x5d6a66);

const oval = (n: number, rz: number, ry: number, y: number): [number, number][] =>
  Array.from({ length: n }, (_, k) => {
    const a = ((k + 0.5) / n) * 2 * Math.PI;
    return [Math.cos(a) * rz, Math.max(0.04, y + Math.sin(a) * ry)];
  });

/** A bent tube through the points (z, y) at x, closed when `whole`. */
function tube(b: GeoBuilder, p: readonly [number, number][], x: number, t: number, whole: boolean): void {
  const n = p.length;
  for (let k = 0; k < (whole ? n : n - 1); k++) {
    const [q, r] = [p[k]!, p[(k + 1) % n]!];
    b.beam([x, q[1], q[0]], [x, r[1], r[0]], t);
  }
}

export const BALLERINA: Record<string, Draw> = {
  /** The red ring of light, as large as the opening, on its dark steel hoop. */
  hoop(b) {
    const p = oval(36, 3.02, 2.62, 2.5);
    b.set(1, STEEL);
    tube(
      b,
      p.map(([z, y]) => [z, Math.max(y, 0.1)]),
      -0.13,
      0.2,
      true,
    );
    for (const s of [-1, 1]) {
      b.box(-0.55, 0.35, 0, 0.12, s * 1.55 - 0.22, s * 1.55 + 0.22);
      b.beam([-0.5, 0.1, s * 1.55], [-0.15, 1.2, s * 2.55], 0.09);
    }
    b.set(1, NEON);
    tube(b, oval(36, 2.94, 2.54, 2.5), 0.06, 0.11, true);
  },
  /** The frosted pane, lit from behind, with a sign of our own: a sickle over two prongs. */
  goldpane(b) {
    b.set(1, STEEL);
    tube(b, oval(28, 2.62, 2.2, 2.42), 0, 0.12, true);
    b.set(1, FROST);
    slab(b, oval(28, 2.58, 2.16, 2.42), -0.04, 0.03);
    // guests at small lamps behind it
    b.set(1, fixed(0x3a3530));
    for (const [z, y] of [
      [-1.7, 1.2],
      [1.75, 1.3],
      [1.2, 1.1],
    ] as const) {
      slab(b, [[z - 0.22, 0.75], [z + 0.22, 0.75], [z + 0.17, y + 0.25], [z - 0.17, y + 0.25]], 0.03, 0.045); // prettier-ignore
      slab(b, oval(8, 0.13, 0.16, y + 0.42).map(([q, r]) => [q + z, r]), 0.03, 0.045); // prettier-ignore
    }
    b.set(1, GOLD);
    // a crescent, open to one side, on a shaft with two short prongs
    const bow: [number, number][] = [];
    for (let k = 0; k <= 16; k++) {
      const a = ((55 + k * 15.6) / 180) * Math.PI;
      bow.push([-Math.cos(a) * 0.72, 3.3 + Math.sin(a) * 0.72]);
    }
    tube(b, bow, 0.13, 0.15, false);
    b.beam([0.13, 0.75, 0], [0.13, 2.6, 0], 0.15);
    b.beam([0.13, 1.2, -0.62], [0.13, 1.2, 0.62], 0.13);
    for (const s of [-1, 1]) b.beam([0.13, 1.2, s * 0.62], [0.13, 2.05, s * 0.62], 0.13);
    b.set(1, STEEL);
    b.beam([-0.11, 0.3, 0], [-0.11, 4.55, 0], 0.13);
  },
  /** The flat black canopy on four thin posts, a tube of cold light under it. */
  porch(b) {
    b.set(1, INK.black);
    for (const x of [-1.5, 1.5]) for (const z of [-2, 2]) b.beam([x, 0, z], [x, 3.05, z], 0.09);
    b.box(-1.65, 1.65, 3.05, 3.28, -2.15, 2.15);
    b.box(-1.5, 1.5, 0, 0.05, -2, 2);
    b.set(1, lamp(0xdcecff));
    for (const s of [-1, 1]) b.box(-1.35, 1.35, 2.97, 3.03, s * 1.6 - 0.05, s * 1.6 + 0.05);
    b.box(1.2, 1.3, 2.97, 3.03, -1.5, 1.5);
  },
  lectern(b) {
    b.set(1, fixed(0x33150f));
    b.box(-0.22, 0.22, 0, 1.05, -0.5, 0.5);
    b.set(1, INK.gold);
    b.box(0.22, 0.25, 0.3, 0.8, -0.3, 0.3);
    b.set(1, INK.black);
    b.prism([[-0.3, 1.05], [0.3, 1.05], [-0.3, 1.22]], -0.56, 0.56); // prettier-ignore
    b.beam([-0.2, 1.2, 0.4], [-0.2, 1.55, 0.4], 0.03);
    b.set(1, INK.warm);
    b.box(-0.3, -0.05, 1.52, 1.6, 0.22, 0.52);
  },
  /** A tall iron lamp post with three lanterns, brought for the picture. */
  riverlamp(b) {
    b.set(1, INK.black);
    b.lathe(0, 0, 0.26, 0.26, [[1, 0], [1, 0.25], [0.62, 0.35], [0.5, 0.9], [0.3, 1.1], [0.22, 3.6], [0.3, 3.7]], 8); // prettier-ignore
    b.beam([0, 3.3, -0.62], [0, 3.3, 0.62], 0.06);
    for (const [z, y] of [
      [-0.62, 3.3],
      [0.62, 3.3],
      [0, 3.7],
    ] as const) {
      b.set(1, INK.black);
      b.lathe(0, z, 0.17, 0.17, [[0.5, y], [0.62, y + 0.06]], 6); // prettier-ignore
      b.lathe(0, z, 0.24, 0.24, [[1, y + 0.46], [0.2, y + 0.66], [0.06, y + 0.78]], 6); // prettier-ignore
      b.set(1, INK.warm);
      b.lathe(0, z, 0.2, 0.2, [[0.6, y + 0.06], [1, y + 0.46]], 6); // prettier-ignore
    }
  },
  /** The black balloon that keeps other light off the set. */
  blackair(b) {
    b.set(1, fixed(0x1d1e22));
    b.lathe(0, 0, 1.05, 1.05, [[0.8, 0], [1, 0.4], [1, 2.2], [0.94, 2.35], [1, 2.5], [1, 4.4], [0.7, 4.9], [0.1, 5.05]], 14); // prettier-ignore
    b.set(1, INK.grey);
    b.box(0.95, 1.5, 0, 0.45, -0.25, 0.25);
  },
  slush(b) {
    b.set(1, fixed(0x8f98a2));
    b.lathe(0, 0, 0.95, 0.6, [[1, 0.012], [0.82, 0.05], [0.3, 0.07]], 9); // prettier-ignore
    b.lathe(0.7, 0.5, 0.42, 0.34, [[1, 0.012], [0.5, 0.045]], 7); // prettier-ignore
  },
  /** Bits of bodywork and glass on the asphalt. */
  debris(b) {
    b.set(1, fixed(0x26292e));
    b.prism([[-0.3, 0], [0.25, 0], [0.3, 0.09], [-0.1, 0.16]], -0.16, 0.12); // prettier-ignore
    b.beam([0.35, 0.03, 0.3], [0.7, 0.05, 0.05], 0.05);
    b.set(1, fixed(0x9fb4bd));
    for (let k = 0; k < 7; k++) {
      const [x, z] = [Math.cos(k * 2.4) * (0.3 + 0.1 * k), Math.sin(k * 2.4) * (0.3 + 0.1 * k)];
      b.box(x - 0.045, x + 0.045, 0.004, 0.024, z - 0.03, z + 0.03);
    }
  },
  /** The screen over the entrance of the New Stage (its picture: signs.ts), in a thin frame. */
  swanscreen(b) {
    b.set(1, INK.black);
    b.box(-0.2, 0.05, 0.05, 2.95, -5, 5);
    b.box(-0.62, -0.1, 0, 0.15, -5.1, 5.1);
    for (const y of [0.05, 2.87]) b.box(0.05, 0.1, y, y + 0.08, -5, 5);
    for (const s of [-1, 1]) b.box(0.05, 0.1, 0.05, 2.95, s * 4.92 - 0.08, s * 4.92 + 0.08);
  },
  /** A glazed case for one poster, on two feet, a lamp under its top. */
  postercase(b) {
    b.set(1, INK.black);
    b.box(-0.1, 0.07, 0.5, 2.62, -0.62, 0.62);
    b.box(-0.12, 0.2, 2.56, 2.66, -0.64, 0.64);
    b.box(0.07, 0.12, 0.5, 0.6, -0.62, 0.62);
    for (const s of [-1, 1]) {
      b.box(0.07, 0.12, 0.5, 2.6, s * 0.58 - 0.05, s * 0.58 + 0.05);
      b.box(-0.06, 0.04, 0, 0.5, s * 0.5 - 0.04, s * 0.5 + 0.04);
      b.box(-0.2, 0.2, 0, 0.03, s * 0.5 - 0.06, s * 0.5 + 0.06);
    }
    b.set(1, lamp(0xe8f2ff));
    b.box(0.12, 0.17, 2.535, 2.56, -0.5, 0.5);
  },
};
