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

/** A block letter of strokes (z to the right as one reads it, y up), as wide as 0.6 of its height. */
export const LETTER: Record<string, readonly (readonly [number, number, number, number])[]> = {
  A: [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.2, 0.4, 0.8, 0.4]],
  B: [[0, 0, 0, 1], [0, 1, 0.8, 0.9], [0.8, 0.9, 0.7, 0.52], [0, 0.52, 0.7, 0.52], [0.7, 0.52, 0.95, 0.2], [0.95, 0.2, 0, 0]],
  C: [[1, 0.9, 0.3, 1], [0.3, 1, 0, 0.7], [0, 0.7, 0, 0.3], [0, 0.3, 0.3, 0], [0.3, 0, 1, 0.1]],
  D: [[0, 0, 0, 1], [0, 1, 0.6, 1], [0.6, 1, 1, 0.65], [1, 0.65, 1, 0.35], [1, 0.35, 0.6, 0], [0.6, 0, 0, 0]],
  E: [[0, 0, 0, 1], [0, 1, 0.9, 1], [0, 0.5, 0.7, 0.5], [0, 0, 0.9, 0]],
  F: [[0, 0, 0, 1], [0, 1, 0.9, 1], [0, 0.5, 0.7, 0.5]],
  G: [[1, 0.9, 0.3, 1], [0.3, 1, 0, 0.6], [0, 0.6, 0, 0.3], [0, 0.3, 0.3, 0], [0.3, 0, 1, 0.05], [1, 0.05, 1, 0.45], [1, 0.45, 0.6, 0.45]],
  H: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0.5, 1, 0.5]],
  I: [[0.5, 0, 0.5, 1]],
  J: [[0.8, 1, 0.8, 0.25], [0.8, 0.25, 0.5, 0], [0.5, 0, 0.1, 0.15]],
  K: [[0, 0, 0, 1], [0, 0.45, 1, 1], [0.3, 0.6, 1, 0]],
  L: [[0, 0, 0, 1], [0, 0, 0.9, 0]],
  M: [[0, 0, 0, 1], [0, 1, 0.5, 0.45], [0.5, 0.45, 1, 1], [1, 1, 1, 0]],
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
  O: [[0.3, 0, 0, 0.3], [0, 0.3, 0, 0.7], [0, 0.7, 0.3, 1], [0.3, 1, 0.7, 1], [0.7, 1, 1, 0.7], [1, 0.7, 1, 0.3], [1, 0.3, 0.7, 0], [0.7, 0, 0.3, 0]],
  P: [[0, 0, 0, 1], [0, 1, 0.8, 0.95], [0.8, 0.95, 0.85, 0.55], [0.85, 0.55, 0, 0.45]],
  R: [[0, 0, 0, 1], [0, 1, 0.8, 0.95], [0.8, 0.95, 0.85, 0.55], [0.85, 0.55, 0, 0.45], [0.4, 0.45, 1, 0]],
  S: [[1, 0.9, 0.4, 1], [0.4, 1, 0, 0.78], [0, 0.78, 1, 0.3], [1, 0.3, 0.6, 0], [0.6, 0, 0, 0.1]],
  T: [[0, 1, 1, 1], [0.5, 0, 0.5, 1]],
  U: [[0, 1, 0, 0.25], [0, 0.25, 0.3, 0], [0.3, 0, 0.7, 0], [0.7, 0, 1, 0.25], [1, 0.25, 1, 1]],
  V: [[0, 1, 0.5, 0], [0.5, 0, 1, 1]],
  W: [[0, 1, 0.22, 0], [0.22, 0, 0.5, 0.6], [0.5, 0.6, 0.78, 0], [0.78, 0, 1, 1]],
  X: [[0, 0, 1, 1], [0, 1, 1, 0]],
  Y: [[0, 1, 0.5, 0.5], [1, 1, 0.5, 0.5], [0.5, 0.5, 0.5, 0]],
  Z: [[0, 1, 1, 1], [1, 1, 0, 0], [0, 0, 1, 0]],
}; // prettier-ignore

/** Letters asked for that nobody has drawn (a test wants it empty). */
export const UNDRAWN = new Set<string>();

/** Words on a board that looks along +x: `z0` its middle, `y` the foot of the letters, `high` their height. */
export function words(
  b: GeoBuilder,
  text: string,
  x: number,
  z0: number,
  y: number,
  high: number,
  t = high * 0.13,
): void {
  const w = high * 0.62;
  const step = w * 1.42;
  // (looked at against +x the reader's right is −z)
  let z = z0 + ((text.length - 1) * step + w) / 2;
  for (const c of text) {
    if (c !== ' ' && !LETTER[c]) UNDRAWN.add(c);
    for (const [u0, v0, u1, v1] of LETTER[c] ?? [])
      b.beam([x, y + v0 * high, z - u0 * w], [x, y + v1 * high, z - u1 * w], t);
    z -= step;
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
  /** A black car on its roof. */
  upturned(b) {
    b.set(1, fixed(0x14161a));
    // the body, wheels up
    b.prism([[-2.35, 0.72], [-2.3, 1.12], [2.25, 1.16], [2.38, 0.86], [2.2, 0.62], [-2.2, 0.6]], -0.88, 0.88); // prettier-ignore
    b.set(1, fixed(0x20242a));
    b.prism([[-1.35, 0.6], [1.0, 0.62], [0.55, 0.1], [-1.05, 0.02]], -0.72, 0.72); // prettier-ignore
    b.set(1, fixed(0x0f1012));
    b.box(-1.9, 1.9, 1.15, 1.22, -0.6, 0.6);
    for (const x of [-1.42, 1.4]) for (const s of [-1, 1]) b.wheel(x, 1.2, 0.32, s * 0.78 - 0.11, s * 0.78 + 0.11, 12); // prettier-ignore
    b.set(1, INK.steel);
    b.beam([-1.1, 1.26, 0.2], [1.5, 1.26, 0.1], 0.08);
    b.beam([-1.42, 1.24, -0.6], [-1.42, 1.24, 0.6], 0.07);
    b.set(1, lamp(0xff2a20));
    for (const s of [-1, 1]) b.box(-2.4, -2.33, 0.82, 0.94, s * 0.62 - 0.16, s * 0.62 + 0.16);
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
  /** The far end of the street: what stands for the towers put in later, on a black frame with a red sign. */
  nyskyline(b) {
    b.set(1, INK.black);
    for (const s of [-1, 1]) b.beam([-0.9, 0.05, s * 2.6], [-0.1, 5.4, s * 2.6], 0.09);
    b.box(-0.1, 0, 0, 7.6, -3.4, 3.4);
    // towers of windows
    for (const [z0, z1, h, c] of [
      [-3.2, -1.5, 6.6, 0x1f3f4c],
      [-1.3, 0.1, 7.3, 0x26343f],
      [0.4, 1.3, 5.6, 0x1f3f4c],
    ] as const) {
      b.set(1, fixed(c));
      b.box(0, 0.05, 0.2, h, z0, z1);
      const [n, m] = [Math.round((z1 - z0) / 0.32), Math.round(h / 0.42)];
      for (let i = 0; i < n; i++)
        for (let k = 1; k < m; k++) {
          const q = (i * 7 + k * 13 + Math.round(h * 3)) % 11;
          if (q > 5) continue;
          b.set(1, lamp(q < 2 ? 0xffd9a0 : q < 4 ? 0x9fd6e6 : 0xc79a5c));
          const z = z0 + ((i + 0.5) * (z1 - z0)) / n;
          const y = (k * h) / m + 0.08;
          b.box(0.05, 0.07, y, y + 0.22, z - 0.09, z + 0.09);
        }
    }
    b.set(1, INK.black);
    b.box(0, 0.14, 1.5, 7.2, 1.62, 2.5);
    b.set(1, NEON);
    'HOTEL'.split('').forEach((c, k) => words(b, c, 0.18, 2.06, 6.2 - k * 1.08, 0.78, 0.1));
  },
  /** The screen over the entrance of the New Stage: the evening's ballet. */
  swanscreen(b) {
    b.set(1, INK.black);
    b.box(-0.2, 0.05, 0.1, 3.1, -5, 5);
    b.box(-0.62, -0.1, 0, 0.15, -5.1, 5.1);
    b.set(1, lamp(0x1c4fae));
    b.box(0.05, 0.08, 0.16, 2.84, -4.84, 4.84);
    b.set(1, lamp(0x5aa6ee));
    for (let k = 0; k < 46; k++) {
      const [u, v] = [Math.sin(k * 12.99) * 43758.5, Math.sin(k * 78.23) * 12543.1];
      const [z, y] = [-4.6 + 9.2 * (u - Math.floor(u)), 0.3 + 2.35 * (v - Math.floor(v))];
      const r = 0.03 + 0.05 * (k % 3);
      b.box(0.08, 0.095, y - r, y + r, z - r, z + r);
    }
    b.set(1, lamp(0xf4f8ff));
    words(b, 'SWAN LAKE', 0.12, 1.3, 1.55, 0.78, 0.1);
    b.set(1, lamp(0xbfe0ff));
    words(b, 'TATIANA JEREMENKO', 0.12, 1.3, 0.72, 0.28, 0.045);
    dancerOf(b, 0.12, -3.3, 0.3);
    b.set(1, lamp(0xff3020));
    b.box(0.05, 0.09, 0.02, 0.09, -4.2, 4.2);
  },
  postercase(b) {
    b.set(1, INK.black);
    b.box(-0.1, 0.08, 0.5, 2.6, -0.65, 0.65);
    for (const s of [-1, 1]) b.box(-0.06, 0.04, 0, 0.5, s * 0.55 - 0.04, s * 0.55 + 0.04);
    b.set(1, lamp(0xd8e6f2));
    b.box(0.08, 0.1, 0.6, 2.5, -0.56, 0.56);
    b.set(1, fixed(0x1c3f8a));
    b.box(0.1, 0.115, 0.7, 1.05, -0.46, 0.46);
    b.box(0.1, 0.115, 1.2, 2.38, -0.46, 0.46);
  },
};

/** A dancer on one toe in a pale turquoise tutu (flat, on a screen). */
function dancerOf(b: GeoBuilder, x: number, z: number, y: number): void {
  const P = (u: number, v: number): [number, number, number] => [x, y + v, z - u];
  b.set(1, lamp(0xf0c8b4));
  b.beam(P(0, 0), P(0, 1.05), 0.075);
  b.beam(P(0, 1.02), P(0.62, 0.72), 0.07);
  b.beam(P(0.62, 0.72), P(1.0, 1.02), 0.055);
  b.beam(P(0, 1.62), P(-0.42, 1.98), 0.05);
  b.beam(P(-0.42, 1.98), P(-0.2, 2.32), 0.045);
  b.beam(P(0, 1.62), P(0.48, 1.82), 0.05);
  slab(b, oval(8, 0.105, 0.13, y + 1.94).map(([q, r]) => [q + z, r]), x - 0.02, x + 0.03); // prettier-ignore
  b.set(1, lamp(0x8fe6dc));
  b.beam(P(0, 1.12), P(0, 1.68), 0.17);
  slab(b, [[z - 0.72, y + 1.2], [z - 0.4, y + 1.06], [z + 0.4, y + 1.06], [z + 0.72, y + 1.2], [z + 0.3, y + 1.3], [z - 0.3, y + 1.3]], x - 0.03, x + 0.05); // prettier-ignore
}
