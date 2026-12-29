// Bodies that are neither four-footed on straight legs nor birds: kangaroos, seals, crawling reptiles, apes that
// sit upright, meerkats that stand.
import type { V3 } from './build';
import { Body, PART, type Cut, type Frame } from './body';
import type { Coat } from './mammals';

/** Hind legs like springs, a tail as thick as a leg; `H` is its height when it stands. */
export function kangaroo(b: Body, c: Coat, L: number, H: number): Frame {
  const k = H;
  const legs = c.legs ?? c.back;
  b.tube([[-0.24 * k, 0.27 * k, 0, 0.09 * k, 0.1 * k], [-0.12 * k, 0.33 * k, 0, 0.145 * k, 0.17 * k], [0.04 * k, 0.46 * k, 0, 0.125 * k, 0.145 * k], [0.16 * k, 0.61 * k, 0, 0.085 * k, 0.1 * k], [0.21 * k, 0.72 * k, 0, 0.055 * k, 0.06 * k]], { tone: [c.back, c.belly], round: 12, rings: 3 }); // prettier-ignore
  const wh = (_: number, y: number): number => 1 - y / (0.36 * k);
  b.pair(
    [
      [-0.1 * k, 0.34 * k, 0.09 * k, 0.05 * k, 0.12 * k],
      [0.04 * k, 0.24 * k, 0.115 * k, 0.05 * k, 0.085 * k],
      [-0.07 * k, 0.12 * k, 0.11 * k, 0.026 * k, 0.034 * k],
      [-0.15 * k, 0.03 * k, 0.105 * k, 0.022 * k, 0.024 * k],
      [0.0 * k, 0.012 * k, 0.105 * k, 0.026 * k, 0.014 * k],
      [0.13 * k, 0.01 * k, 0.105 * k, 0.014 * k, 0.01 * k],
    ],
    { part: PART.legHR, w: wh, tone: c.back, end: [0.6, legs, 0.12], round: 8, rings: 2 },
    { part: PART.legHL },
  );
  b.pair([[0.15 * k, 0.6 * k, 0.07 * k, 0.026 * k, 0.03 * k], [0.2 * k, 0.5 * k, 0.085 * k, 0.018 * k, 0.02 * k], [0.27 * k, 0.45 * k, 0.07 * k, 0.014 * k, 0.014 * k], [0.29 * k, 0.4 * k, 0.065 * k, 0.012 * k, 0.012 * k]], { tone: c.back, end: [0.7, legs, 0.1], round: 6, rings: 2 }); // prettier-ignore
  const root: V3 = [-0.2 * k, 0.29 * k, 0];
  const tl = 0.72 * k;
  b.tube([[...root, 0.075 * k, 0.08 * k], [root[0] - 0.3 * tl, 0.12 * k, 0, 0.055 * k, 0.055 * k], [root[0] - 0.55 * tl, 0.035 * k, 0, 0.036 * k, 0.034 * k], [root[0] - tl, 0.02 * k, 0, 0.014 * k, 0.014 * k]], { part: PART.tail, w: [0, 0.35], pivot: root, tone: c.back, end: [0.8, c.odd ?? c.back, 0.15], round: 8, rings: 3 }); // prettier-ignore
  const pivot: V3 = [0.18 * k, 0.66 * k, 0];
  const look = { part: PART.head, w: [1, 1] as const, pivot };
  b.tube([[0.17 * k, 0.66 * k, 0, 0.055 * k, 0.062 * k], [0.22 * k, 0.78 * k, 0, 0.042 * k, 0.046 * k], [0.24 * k, 0.86 * k, 0, 0.04 * k, 0.044 * k]], { ...look, w: [0.2, 1], tone: [c.back, c.belly], round: 8 }); // prettier-ignore
  b.tube([[0.18 * k, 0.88 * k, 0, 0.026 * k, 0.03 * k], [0.24 * k, 0.885 * k, 0, 0.044 * k, 0.05 * k], [0.32 * k, 0.86 * k, 0, 0.034 * k, 0.036 * k], [0.4 * k, 0.835 * k, 0, 0.022 * k, 0.024 * k], [0.42 * k, 0.83 * k, 0, 0.01 * k, 0.012 * k]], { ...look, tone: c.back, end: [0.7, c.face ?? c.back, 0.15], round: 9, rings: 2 }); // prettier-ignore
  b.ball(0.418 * k, 0.838 * k, 0, 0.013 * k, { ...look, tone: 0x1a1512, coat: 0 });
  for (const z of [1, -1])
    b.ball(0.29 * k, 0.885 * k, z * 0.036 * k, 0.011 * k, { ...look, tone: 0x120e0b, coat: 0 });
  b.pair([[0.21 * k, 0.92 * k, 0.026 * k, 0.012 * k, 0.012 * k], [0.195 * k, 0.98 * k, 0.045 * k, 0.026 * k, 0.012 * k], [0.18 * k, 1.05 * k, 0.055 * k, 0.006 * k, 0.006 * k]], { part: PART.ear, w: [0, 1], pivot, tone: c.back, side: [1, 0, 0], round: 6 }); // prettier-ignore
  return { front: 0.1 * k, hind: -0.02 * k, belly: 0.2 * k, stride: 0.95 * k, graze: 1.5, stretch: 0.27 * k, half: 0.5 * L, wide: 0.17 * k }; // prettier-ignore
}

/** On its fore flippers, chest up, the hind ones turned forward. */
export function seal(b: Body, c: Coat, L: number, H: number): Frame {
  const l = L;
  b.tube([[-0.5 * l, 0.06 * H, 0, 0.03 * l, 0.03 * l], [-0.36 * l, 0.15 * H, 0, 0.09 * l, 0.07 * l], [-0.12 * l, 0.27 * H, 0, 0.145 * l, 0.115 * l], [0.1 * l, 0.42 * H, 0, 0.15 * l, 0.13 * l], [0.22 * l, 0.62 * H, 0, 0.105 * l, 0.1 * l]], { tone: [c.back, c.belly], round: 13, rings: 4 }); // prettier-ignore
  const pivot: V3 = [0.2 * l, 0.58 * H, 0];
  const look = { part: PART.head, w: [1, 1] as const, pivot };
  b.tube([[0.19 * l, 0.55 * H, 0, 0.11 * l, 0.105 * l], [0.27 * l, 0.8 * H, 0, 0.07 * l, 0.07 * l], [0.3 * l, 0.95 * H, 0, 0.056 * l, 0.056 * l]], { ...look, w: [0, 1], tone: [c.back, c.belly], round: 11, rings: 3 }); // prettier-ignore
  b.tube([[0.25 * l, 0.97 * H, 0, 0.034 * l, 0.036 * l], [0.31 * l, 0.99 * H, 0, 0.056 * l, 0.054 * l], [0.38 * l, 0.96 * H, 0, 0.042 * l, 0.038 * l], [0.43 * l, 0.94 * H, 0, 0.028 * l, 0.026 * l], [0.445 * l, 0.94 * H, 0, 0.012 * l, 0.012 * l]], { ...look, tone: c.back, end: [0.65, c.face ?? c.back, 0.15], round: 9, rings: 2 }); // prettier-ignore
  b.ball(0.443 * l, 0.955 * H, 0, 0.012 * l, { ...look, tone: 0x0f0c0a, coat: 0 });
  for (const z of [1, -1])
    b.ball(0.375 * l, 0.995 * H, z * 0.038 * l, 0.012 * l, { ...look, tone: 0x0f0c0a, coat: 0 });
  b.pair([[0.29 * l, 0.99 * H, 0.05 * l, 0.006 * l, 0.006 * l], [0.27 * l, 0.965 * H, 0.066 * l, 0.004 * l, 0.004 * l]], { ...look, tone: c.back, round: 4, rings: 1 }); // prettier-ignore
  const wf = (_: number, y: number): number => 1 - y / (0.45 * H);
  b.pair([[0.12 * l, 0.42 * H, 0.1 * l, 0.045 * l, 0.03 * l], [0.13 * l, 0.16 * H, 0.17 * l, 0.045 * l, 0.02 * l], [0.1 * l, 0.03 * H, 0.21 * l, 0.06 * l, 0.012 * l], [0.02 * l, 0.012 * H, 0.27 * l, 0.045 * l, 0.008 * l]], { part: PART.legFR, w: wf, tone: c.legs ?? c.back, side: [1, 0, 0], round: 7, rings: 3 }, { part: PART.legFL }); // prettier-ignore
  b.pair([[-0.46 * l, 0.07 * H, 0.03 * l, 0.022 * l, 0.018 * l], [-0.5 * l, 0.03 * H, 0.08 * l, 0.03 * l, 0.01 * l], [-0.4 * l, 0.015 * H, 0.14 * l, 0.035 * l, 0.008 * l]], { part: PART.legHR, w: [0.3, 0.6], tone: c.legs ?? c.back, side: [0, 0, 1], round: 6, rings: 2 }, { part: PART.legHL }); // prettier-ignore
  return {
    front: 0.12 * l,
    hind: -0.4 * l,
    belly: 0.22 * H,
    stride: 0.24 * l,
    graze: 0.5,
    stretch: 0,
    half: 0.5 * l,
    wide: 0.2 * l,
  };
}

export interface Crawler {
  /** Trunk (of L; the tail is the rest), half width, height off the ground (of H). */
  bl: number;
  w: number;
  clear: number;
  head: readonly [long: number, wide: number, snout: number];
  leg: number;
  flat?: number;
}

/** Legs to the side, belly low, a long tail: monitors, gharials, giant salamanders. */
export function crawler(b: Body, q: Crawler, c: Coat, L: number, H: number): Frame {
  const l = q.bl * L;
  const w = q.w * L;
  const y = q.clear * H + 0.5 * H * (q.flat ?? 0.8);
  const e = 0.5 * H * (q.flat ?? 0.8);
  const hl = q.head[0] * L;
  const x0 = L / 2 - hl - 0.06 * L;
  b.tube([[x0 - l, y, 0, w * 0.6, e * 0.7], [x0 - 0.75 * l, y, 0, w * 0.95, e * 0.95], [x0 - 0.4 * l, y, 0, w, e], [x0 - 0.12 * l, y, 0, w * 0.85, e * 0.9], [x0, y + 0.1 * e, 0, w * 0.6, e * 0.7]], { tone: [c.back, c.belly], round: 11, rings: 3 }); // prettier-ignore
  const root: V3 = [x0 - l, y, 0];
  const tl = L / 2 + x0 - l;
  b.tube([[root[0] + 0.02 * L, y, 0, w * 0.62, e * 0.72], [root[0] - 0.35 * tl, y * 0.7, 0, w * 0.32, e * 0.6], [root[0] - 0.7 * tl, y * 0.45, 0, w * 0.14, e * 0.42], [root[0] - tl, y * 0.25, 0, 0.004 * L, e * 0.12]], { part: PART.tail, w: [0, 1], pivot: root, tone: [c.back, c.belly], round: 9, rings: 4 }); // prettier-ignore
  const pivot: V3 = [x0 - 0.02 * L, y, 0];
  const hw = q.head[1] * L;
  const s = q.head[2];
  const look = { part: PART.head, w: [1, 1] as const, pivot };
  b.tube([[x0 - 0.05 * L, y, 0, w * 0.6, e * 0.7], [x0 + 0.06 * L, y + 0.15 * e, 0, hw * 0.75, e * 0.62]], { ...look, w: [0, 1], tone: [c.back, c.belly], round: 9 }); // prettier-ignore
  const hx = x0 + 0.05 * L;
  b.tube([[hx - 0.1 * hl, y + 0.15 * e, 0, hw * 0.75, e * 0.55], [hx + 0.2 * hl, y + 0.2 * e, 0, hw, e * 0.68], [hx + 0.45 * hl, y + 0.1 * e, 0, hw * (1 - 0.75 * s) * 0.8, e * (0.55 - 0.3 * s)], [hx + 0.9 * hl, y, 0, hw * (1 - 0.82 * s) * 0.6, e * (0.4 - 0.22 * s)], [hx + hl, y - 0.02 * e, 0, hw * 0.16, e * 0.12]], { ...look, tone: [c.back, c.belly], round: 9, rings: 3 }); // prettier-ignore
  for (const z of [1, -1]) b.ball(hx + 0.28 * hl, y + 0.72 * e, z * hw * 0.6, 0.12 * e + 0.004, { ...look, tone: 0x17120b, coat: 0 }); // prettier-ignore
  const k = q.leg * L;
  const wl = (_: number, yy: number): number => 1 - yy / (1.2 * y);
  for (const [x, part, left, turn] of [[x0 - 0.12 * l, PART.legFR, PART.legFL, 1], [x0 - 0.82 * l, PART.legHR, PART.legHL, -1]] as const)
    b.pair([[x, y, w * 0.6, k * 0.24, k * 0.24], [x - turn * 0.1 * k, y * 0.95, w * 0.9 + 0.55 * k, k * 0.17, k * 0.17], [x + 0.12 * k, 0.012 * L * 0.8, w * 0.9 + 0.75 * k, k * 0.13, k * 0.1], [x + 0.55 * k, 0.004, w * 0.9 + 0.85 * k, k * 0.14, k * 0.05]], { part, w: wl, tone: c.legs ?? c.back, round: 6, rings: 2 }, { part: left }); // prettier-ignore
  return { front: x0 - 0.12 * l, hind: x0 - 0.82 * l, belly: y - e, stride: 0.6 * k + 0.12 * L, graze: 0.12, stretch: 0, half: 0.5 * L, wide: w + 0.03 }; // prettier-ignore
}

/** Stands on its hind legs, arms down: a meerkat on guard, a gibbon, a penguin's height in fur. */
export function upright(b: Body, c: Coat, L: number, H: number, arms: number): Frame {
  const k = H;
  b.tube([[-0.05 * k, 0.24 * k, 0, 0.1 * k, 0.09 * k], [-0.03 * k, 0.4 * k, 0, 0.115 * k, 0.1 * k], [0, 0.58 * k, 0, 0.1 * k, 0.085 * k], [0.02 * k, 0.74 * k, 0, 0.06 * k, 0.055 * k]], { tone: c.back, round: 10, rings: 3 }); // prettier-ignore
  b.tube([[0.05 * k, 0.28 * k, 0, 0.07 * k, 0.03 * k], [0.075 * k, 0.45 * k, 0, 0.08 * k, 0.03 * k], [0.07 * k, 0.64 * k, 0, 0.055 * k, 0.03 * k]], { tone: c.belly, round: 8 }); // prettier-ignore
  const wh = (_: number, y: number): number => 1 - y / (0.3 * k);
  b.pair([[-0.04 * k, 0.28 * k, 0.07 * k, 0.05 * k, 0.075 * k], [0.03 * k, 0.16 * k, 0.085 * k, 0.034 * k, 0.045 * k], [-0.03 * k, 0.03 * k, 0.08 * k, 0.025 * k, 0.028 * k], [0.08 * k, 0.012 * k, 0.085 * k, 0.026 * k, 0.014 * k]], { part: PART.legHR, w: wh, tone: c.back, end: [0.7, c.legs ?? c.back, 0.1], round: 7 }, { part: PART.legHL }); // prettier-ignore
  const a = arms * k;
  b.pair([[0.02 * k, 0.68 * k, 0.075 * k, 0.026 * k, 0.03 * k], [0.05 * k, 0.68 * k - 0.5 * a, 0.115 * k, 0.02 * k, 0.022 * k], [0.1 * k, 0.68 * k - 0.95 * a, 0.09 * k, 0.017 * k, 0.018 * k], [0.12 * k, 0.68 * k - 1.08 * a, 0.085 * k, 0.012 * k, 0.012 * k]], { tone: c.back, end: [0.8, c.legs ?? c.back, 0.1], round: 6 }); // prettier-ignore
  const pivot: V3 = [0.02 * k, 0.74 * k, 0];
  const look = { part: PART.head, w: [1, 1] as const, pivot };
  b.tube([[-0.06 * k, 0.86 * k, 0, 0.045 * k, 0.05 * k], [0.01 * k, 0.87 * k, 0, 0.075 * k, 0.08 * k], [0.09 * k, 0.85 * k, 0, 0.055 * k, 0.055 * k], [0.15 * k, 0.83 * k, 0, 0.022 * k, 0.024 * k]], { ...look, tone: c.back, end: [0.62, c.face ?? c.back, 0.1], round: 9 }); // prettier-ignore
  b.tube([[0, 0.72 * k, 0, 0.055 * k, 0.055 * k], [0.01 * k, 0.84 * k, 0, 0.05 * k, 0.05 * k]], { ...look, w: [0, 1], tone: c.back }); // prettier-ignore
  for (const z of [1, -1]) {
    b.ball(0.095 * k, 0.88 * k, z * 0.036 * k, 0.017 * k, { ...look, tone: c.odd ?? 0x17110d, coat: 0 });
    b.ball(0.0, 0.89 * k, z * 0.075 * k, 0.02 * k, { ...look, tone: c.odd ?? c.back, coat: 0 });
  }
  const root: V3 = [-0.09 * k, 0.24 * k, 0];
  if (L > 0.9 * H) b.tube([[...root, 0.025 * k, 0.025 * k], [root[0] - 0.2 * k, 0.05 * k, 0, 0.02 * k, 0.02 * k], [root[0] - 0.55 * k, 0.02 * k, 0, 0.012 * k, 0.012 * k]] as Cut[], { part: PART.tail, w: [0, 1], pivot: root, tone: c.back, end: [0.8, c.odd ?? c.back, 0.1], round: 6 }); // prettier-ignore
  return {
    front: 0,
    hind: 0,
    belly: 0.2 * k,
    stride: 0.4 * k,
    graze: 0.9,
    stretch: 0,
    half: 0.22 * k,
    wide: 0.12 * k,
  };
}
