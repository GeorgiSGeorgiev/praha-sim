// Mission: Impossible (docs/film-shoots.md B): two gates by the river, a boxy car of the seventies and the taxis of the
// scene, iron lanterns, the lamps of 1996. Fog machine, balloon lamp and the table of gadgets are in spy.ts.
import { fixed, lamp } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

const STONE = fixed(0x9b8f7c);
const IRON = fixed(0x24362c);
const OAK = fixed(0x9a5a28);
const OAK_IN = fixed(0x7e4720);
const SLAT = fixed(0x2a221c);

export const MISSION: Record<string, Draw> = {
  /** A boxy saloon of about 1975, in the colour of its instance; bit 1: a taxi's sign on the roof. */
  boxcar(b) {
    b.set(1);
    b.prism([[-2.1, 0.32], [2.1, 0.32], [2.14, 0.62], [2.08, 0.84], [-2.08, 0.88], [-2.14, 0.6]], -0.8, 0.8); // prettier-ignore
    b.set(0.92);
    b.taper(-1.42, 0.82, 0.88, 1.38, -0.74, 0.74, 0.78, 0.86);
    b.set(1, fixed(0x1a2026));
    // windows, a hair before the pillars
    for (const s of [-1, 1]) {
      slab3(b, [[-1.22, 0.92], [-0.36, 0.92], [-0.36, 1.32], [-1.06, 1.32]], s); // prettier-ignore
      slab3(b, [[-0.26, 0.92], [0.62, 0.92], [0.44, 1.32], [-0.26, 1.32]], s); // prettier-ignore
    }
    b.quad([0.835, 0.92, -0.66], [0.835, 0.92, 0.66], [0.6, 1.34, 0.58], [0.6, 1.34, -0.58], [0, 1, 0]);
    b.quad([-1.435, 0.92, -0.66], [-1.435, 0.92, 0.66], [-1.2, 1.34, 0.58], [-1.2, 1.34, -0.58], [0, 1, 0]);
    b.set(1, INK.black);
    b.box(2.13, 2.17, 0.52, 0.72, -0.72, 0.72);
    for (const x of [-1.28, 1.28]) for (const s of [-1, 1]) b.wheel(x, 0.29, 0.29, s * 0.72 - 0.09, s * 0.72 + 0.09, 12); // prettier-ignore
    b.set(1, INK.steel);
    for (const s of [-1, 1]) b.box(s * 2.18 - 0.05, s * 2.18 + 0.05, 0.38, 0.47, -0.8, 0.8);
    b.set(1, lamp(0xfff0cc));
    for (const s of [-1, 1]) for (const q of [0.5, 0.66]) b.box(2.17, 2.19, 0.56, 0.69, s * q - 0.065, s * q + 0.065); // prettier-ignore
    b.set(1, lamp(0xc01810));
    for (const s of [-1, 1]) b.box(-2.17, -2.14, 0.56, 0.72, s * 0.62 - 0.12, s * 0.62 + 0.12);
    b.set(1, lamp(0xffa82a), 1);
    b.box(-0.36, -0.14, 1.4, 1.54, -0.3, 0.3);
    b.set(1, null, 0);
  },
  /** The gate of the way out: two panelled wings between stone posts, chest high. */
  oakgate(b) {
    b.set(1, STONE);
    for (const s of [-1, 1]) {
      b.box(-0.3, 0.3, 0, 1.85, s * 1.85 - 0.3, s * 1.85 + 0.3);
      b.box(-0.38, 0.38, 1.85, 2.0, s * 1.85 - 0.38, s * 1.85 + 0.38);
      b.taper(-0.38, 0.38, 2.0, 2.3, s * 1.85 - 0.38, s * 1.85 + 0.38, 0.12);
      b.box(-0.2, 0.2, 0, 1.25, s * 3.0 - 0.85, s * 3.0 + 0.85);
      b.box(-0.26, 0.26, 1.25, 1.36, s * 3.0 - 0.85, s * 3.0 + 0.85);
    }
    for (const s of [-1, 1]) {
      b.set(1, OAK);
      b.box(-0.05, 0.05, 0.08, 1.45, Math.min(s * 0.02, s * 1.53), Math.max(s * 0.02, s * 1.53));
      b.set(1, OAK_IN);
      for (const [y0, y1] of [
        [0.2, 0.72],
        [0.84, 1.34],
      ] as const)
        for (const q of [0.4, 1.14])
          for (const x of [-1, 1])
            b.box(x * 0.065 - 0.012, x * 0.065 + 0.012, y0, y1, s * q - 0.29, s * q + 0.29);
    }
    b.set(1, INK.black);
    for (const x of [-1, 1]) b.box(x * 0.09 - 0.02, x * 0.09 + 0.02, 0.72, 0.84, -0.16, 0.16);
  },
  /** The other gate: dark upright slats, their tops in a wave; one wing stands ajar. */
  slatgate(b) {
    b.set(1, STONE);
    for (const s of [-1, 1]) {
      b.box(-0.26, 0.26, 0, 2.3, s * 1.62 - 0.26, s * 1.62 + 0.26);
      b.box(-0.34, 0.34, 2.3, 2.44, s * 1.62 - 0.34, s * 1.62 + 0.34);
    }
    b.set(1, SLAT);
    for (let k = 0; k < 15; k++) {
      const z = -1.29 + k * 0.184;
      const top = 1.9 + 0.22 * Math.cos((z / 1.3) * Math.PI * 2);
      b.box(-0.02, 0.03, 0.1, top, z - 0.07, z + 0.07);
    }
    for (const y of [0.45, 1.5]) b.box(-0.08, -0.02, y, y + 0.12, -1.34, 1.34);
  },
  /** A cast-iron lantern of Kampa, green. */
  greenlamp(b) {
    b.set(1, IRON);
    b.lathe(0, 0, 0.2, 0.2, [[1, 0], [1, 0.3], [0.7, 0.4], [0.5, 1.0], [0.34, 1.15], [0.26, 3.1], [0.5, 3.2]], 8); // prettier-ignore
    b.lathe(0, 0, 0.24, 0.24, [[1.05, 3.78], [0.5, 4.0], [0.1, 4.2]], 6); // prettier-ignore
    b.set(1, INK.warm);
    b.lathe(0, 0, 0.21, 0.21, [[0.6, 3.22], [1, 3.78]], 6); // prettier-ignore
  },
  /** A bar of round lamps on a stand, as a night was lit in 1996. */
  parcans(b) {
    b.set(1, INK.black);
    b.beam([0, 0.02, 0], [0, 3.3, 0], 0.06);
    for (const [x, z] of [[0.7, 0.4], [-0.7, 0.4], [0, -0.8]] as const) b.beam([x, 0.03, z], [0, 1.0, 0], 0.045); // prettier-ignore
    for (const y of [2.5, 3.3]) {
      b.set(1, INK.black);
      b.beam([0, y, -1.0], [0, y, 1.0], 0.05);
      for (const z of [-0.78, -0.26, 0.26, 0.78]) {
        b.set(1, INK.dark);
        b.beam([-0.16, y + 0.02, z], [0.2, y - 0.04, z], 0.25);
        b.set(1, lamp(0xe6eeff));
        b.beam([0.2, y - 0.04, z], [0.23, y - 0.045, z], 0.19);
      }
    }
  },
  /** The rescuers' boat under the bridge, a lamp on its bar. */
  safeboat(b) {
    b.set(1, fixed(0xd8601c));
    for (const s of [-1, 1]) {
      b.beam([-2.2, 0.35, s * 0.8], [1.5, 0.38, s * 0.8], 0.46);
      b.beam([1.5, 0.38, s * 0.8], [2.6, 0.55, s * 0.16], 0.42);
    }
    b.set(1, INK.dark);
    b.box(-2.1, 1.6, 0.16, 0.3, -0.62, 0.62);
    b.box(-2.5, -2.15, 0.1, 1.05, -0.25, 0.25);
    b.box(-0.6, -0.1, 0.3, 1.0, -0.3, 0.3);
    b.set(1, INK.steel);
    for (const s of [-1, 1]) b.beam([-1.9, 0.5, s * 0.6], [-1.9, 1.9, s * 0.5], 0.05);
    b.beam([-1.9, 1.9, -0.5], [-1.9, 1.9, 0.5], 0.05);
    b.set(1, lamp(0xfff2d0));
    b.box(-1.86, -1.78, 1.92, 2.08, -0.22, 0.22);
    b.set(1, lamp(0x3a7cff));
    b.box(-1.95, -1.88, 1.92, 2.08, 0.28, 0.42);
    // two rescuers in it
    for (const [x, z] of [
      [-1.2, 0.25],
      [0.5, -0.2],
    ] as const) {
      b.set(1, INK.red);
      b.lathe(x, z, 0.24, 0.2, [[0.8, 0.3], [1, 0.8], [0.9, 1.15], [0.4, 1.25]], 7); // prettier-ignore
      b.set(1, INK.white);
      b.lathe(x, z, 0.13, 0.12, [[0.7, 1.25], [1, 1.38], [0.8, 1.5], [0.2, 1.56]], 7); // prettier-ignore
    }
  },
  /** Small fish on the paving. */
  strayfish(b) {
    for (const [x, z, h, c] of [
      [0, 0, 0.4, 0xff9a3c],
      [0.9, 0.7, 2.1, 0xe8e2d0],
      [-0.7, 1.1, 4.0, 0xffe27a],
      [0.4, -1.0, 5.2, 0xff6a5a],
    ] as const) {
      // prettier-ignore
      const [q, s] = [Math.cos(h), Math.sin(h)];
      b.set(1, fixed(c));
      b.beam([x - q * 0.13, 0.05, z - s * 0.13], [x + q * 0.13, 0.05, z + s * 0.13], 0.09);
      b.beam([x + q * 0.14, 0.05, z + s * 0.14], [x + q * 0.24, 0.06, z + s * 0.24], 0.05);
    }
  },
};

/** A pane on the side of a car: x, y points, on side `s`, leaning in with the roof. */
function slab3(b: Parameters<Draw>[0], p: readonly (readonly [number, number])[], s: number): void {
  const at = ([x, y]: readonly [number, number]): [number, number, number] => [
    x,
    y,
    s * (0.752 - ((y - 0.88) / 0.5) * 0.1),
  ];
  b.quad(at(p[0]!), at(p[1]!), at(p[2]!), at(p[3]!), [-0.3, 1, 0]);
}
