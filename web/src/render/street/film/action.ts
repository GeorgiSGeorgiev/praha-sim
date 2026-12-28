// What makes the sets of the winter film and of the stunt film known at first sight (user 2026-12-27): the palace wall
// he climbs down with the red bag below; the rail he rides on a waiter's tray, the club with its flames, the table
// under the sniper, the boat without a crew and the parachute. After descriptions (data/curated/film_scenes.B.yaml).
import { fixed, lamp } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

const SNOW = fixed(0xf4f6f8);

export const ACTION: Record<string, Draw> = {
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

  // ---- the stunt film
  tray(b) {
    b.set(1, fixed(0x8f98a2));
    b.lathe(0, 0, 0.36, 0.27, [[1, 0], [1.06, 0.035]], 14); // prettier-ignore
    b.set(1, fixed(0xb9c2cb));
    b.lathe(0, 0, 0.3, 0.22, [[1, 0.036], [0.05, 0.037]], 14); // prettier-ignore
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
      for (const x of [-1.2, 0.3]) b.beam([x, 1.3, s * 0.62], [x + 0.1, 1.76, s * 0.66], 0.07);
      b.set(1, INK.white);
      b.beam([-1.8, 1.72, s * 0.66], [0.9, 1.9, s * 0.66], 0.24);
      b.set(1, INK.red);
      b.beam([0.9, 1.9, s * 0.66], [1.25, 1.923, s * 0.66], 0.18);
    }
    b.set(1, lamp(0xff3020));
    b.box(-1.3, -1.1, 2.0, 2.12, -0.1, 0.1);
  },
  /** A cable of one metre, along x (stretched by its instance). */
  cable(b) {
    b.set(1, fixed(0x20262c));
    b.box(0, 1, -0.02, 0.02, -0.02, 0.02);
  },
  /** The roof of the car, blown off. */
  lostroof(b) {
    b.set(1, fixed(0x2c1226));
    b.taper(-0.85, 0.85, 0.05, 0.13, -0.72, 0.72, 0.9);
    b.set(1, INK.steel);
    b.beam([0.8, 0.1, -0.7], [1.15, 0.03, -0.75], 0.05);
    b.beam([0.8, 0.1, 0.7], [1.15, 0.03, 0.75], 0.05);
  },
};
