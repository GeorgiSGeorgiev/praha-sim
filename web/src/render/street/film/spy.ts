// What makes the sets of the spy films known at first sight (user 2026-12-27): the glass restaurant with its wall of
// fish, the burnt car, the lamps that float over the bridge; the black and white office, the card players that are
// figures of a show, the front of "Miami". After written descriptions (data/curated/film_scenes.*.yaml).
import { fixed, lamp } from '../../agents/geo-builder';
import { type Draw, INK } from './shapes';

export const SPY: Record<string, Draw> = {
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
};
