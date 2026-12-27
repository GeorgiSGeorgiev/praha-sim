// xXx (docs/film-shoots.md D): the rail by the steps and the look-out on the bridge. The boat nobody steers, its cable
// and the tray are in action.ts.
import { type Draw, INK } from './shapes';

/** How much the rail falls on one metre (as pack/scenes/xxx.py has it). */
const RAIL_FALL = 0.2;

export const XXX: Record<string, Draw> = {
  /** The double tube beside the steps, on props: nine metres that go down 1 in 5 from where they begin; a loop at the top. */
  tuberail(b) {
    const y = (x: number): number => 0.95 - x * RAIL_FALL;
    b.set(1, INK.steel);
    for (const s of [-1, 1]) {
      b.beam([0, y(0), s * 0.11], [9, y(9), s * 0.11], 0.075);
      b.beam([0, y(0), s * 0.11], [-0.5, y(0) + 0.05, s * 0.11], 0.075);
    }
    for (let k = 0; k < 8; k++) {
      const [a, c] = [Math.PI / 2 + (k * Math.PI) / 8, Math.PI / 2 + ((k + 1) * Math.PI) / 8];
      const at = (w: number): [number, number, number] => [-0.5 + Math.cos(w) * 0.3, y(0) + 0.05, Math.sin(w) * 0.11]; // prettier-ignore
      b.beam(at(a), at(c), 0.075);
    }
    b.set(1, INK.dark);
    for (let k = 0; k < 6; k++) {
      const x = 0.3 + k * 1.7;
      b.beam([x, y(x) - 1.35, 0], [x, y(x) - 0.03, 0], 0.07);
      b.beam([x, y(x) - 0.03, -0.12], [x, y(x) - 0.03, 0.12], 0.06);
    }
  },
  /** Field glasses on a tripod and a case of radios, by the parapet. */
  lookout(b) {
    b.set(1, INK.olive);
    b.box(-0.35, 0.35, 0, 0.42, 0.55, 1.15);
    b.beam([0.2, 0.42, 1.0], [0.2, 1.35, 1.0], 0.02);
    b.set(1, INK.black);
    for (const [x, z] of [
      [0.35, 0.2],
      [-0.35, 0.2],
      [0, -0.4],
    ] as const)
      b.beam([x, 0.02, z], [0, 1.3, 0], 0.04);
    for (const s of [-1, 1]) b.beam([-0.16, 1.38, s * 0.06], [0.2, 1.38, s * 0.08], 0.09);
  },
};
