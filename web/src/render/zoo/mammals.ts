// Four-footed bodies from proportions. All lengths are shares of the shoulder height H, but the trunk's, a share of
// the length L; both come with the species (zoo.json, from the zoo's own lexicon).
import type { V3 } from './build';
import { Body, PART, reach, type Cut, type Frame, type Tone } from './body';

export interface Coat {
  /** Back and belly, lower legs, muzzle, and what is odd: mane, horns, tail tip. */
  back: number;
  belly: number;
  legs?: number;
  face?: number;
  odd?: number;
  horn?: number;
}

export interface Quad {
  /** Trunk: length (of L), belly over the ground, half width, height of the rump, belly drawn in, hump, sagging. */
  bl: number;
  bh: number;
  w: number;
  rump?: number;
  tuck?: number;
  hump?: number;
  sag?: number;
  /** Neck: length, angle over the level (rad), thickness at its foot and its top. */
  nl: number;
  na: number;
  nb: number;
  nt: number;
  /** Head: length, height, width, how thin the muzzle is (0–1), angle down (rad). */
  hl: number;
  hh: number;
  hw: number;
  muz: number;
  ha: number;
  /** Ears: length, width, how far they stand out (0 up, 1 to the side), round. */
  ear: readonly [long: number, wide: number, out: number];
  /** Legs: thickness of the thigh, the shin and the foot; length of the paw. */
  lt: number;
  lb: number;
  ft: number;
  paw?: number;
  /** Tail: length, thickness at its root and before its end; angle down (rad). */
  tail: readonly [long: number, root: number, tip: number, down: number];
  horns?:
    'straight' | 'back' | 'lyre' | 'spiral' | 'curl' | 'bovine' | 'antler' | 'palm' | 'ossicone' | 'short';
  horn?: number;
  mane?: 'erect' | 'lion' | 'long' | 'chest' | 'beard' | 'quills' | 'wool' | 'forelock';
  /** Fatty humps on the back (camel). */
  camel?: boolean;
  trunk?: boolean;
  shell?: boolean;
  snout?: 'pig' | 'tapir' | 'tube';
  tusks?: boolean;
}

export function quadruped(b: Body, q: Quad, c: Coat, L: number, H: number): Frame {
  const bl = q.bl * L;
  const bh = q.bh * H;
  const d = H - bh;
  const w = q.w * H;
  const R = (q.rump ?? 0.97) * H;
  const dr = R - bh; // (an ape's or a hyena's back falls off behind)
  const tuck = q.tuck ?? 0.12;
  const hump = (q.hump ?? 0) * H;
  const sag = (q.sag ?? 0.03) * H;
  const legs = c.legs ?? c.back;
  const face = c.face ?? c.back;
  const odd = c.odd ?? c.back;
  const coat: Tone = [c.back, c.belly];
  // [along, top, bottom, width]
  const cuts: Cut[] = (
    [
      [-0.5, R - 0.3 * dr, R - 0.52 * dr, 0.3],
      [-0.46, R - 0.1 * dr, R - 0.74 * dr, 0.62],
      [-0.33, R, bh + (0.14 + 0.5 * tuck) * dr, 0.98],
      [-0.1, (R + H) / 2 - sag + 0.25 * hump, bh + tuck * d, 1],
      [0.14, H - sag + 0.7 * hump, bh + 0.04 * d, 1.04],
      [0.33, H + hump, bh, 0.95],
      [0.45, H - 0.1 * d + 0.5 * hump, bh + 0.16 * d, 0.72],
      [0.51, H - 0.32 * d, bh + 0.36 * d, 0.4],
    ] as const
  ).map(([x, t, u, k]) => [x * bl, (t + u) / 2, 0, w * k, (t - u) / 2]);
  if (!q.shell) b.tube(cuts, { tone: coat, round: 14, rings: 3 });
  const front = 0.34 * bl;
  const hind = -0.36 * bl;
  const zl = w * 0.62;
  const paw = q.paw ?? 0.02;
  const ft = q.ft * H;
  // front legs, straight; hind legs with a hock behind
  const topF = bh + 0.42 * d;
  const fore: Cut[] = [
    [front, topF, w * 0.5, Math.min(0.72 * q.lt * H, 0.42 * w), 0.95 * q.lt * H], // inside the shoulder
    [front - 0.01 * H, bh * 0.92, zl, 0.62 * q.lt * H, 0.7 * q.lt * H],
    [front + 0.01 * H, bh * 0.5, zl, q.lb * H * 1.15, q.lb * H * 1.2],
    [front, bh * 0.22, zl, q.lb * H * 0.9, q.lb * H * 0.95],
    [front + 0.2 * paw * H, ft * 0.75, zl, ft, ft + 0.3 * paw * H],
    [front + 0.35 * paw * H, 0, zl, ft * 1.02, ft + 0.5 * paw * H],
  ];
  const topH = bh + 0.5 * dr;
  const back: Cut[] = [
    // (its upper end goes into the flank: no rim shows there)
    [
      hind + 0.02 * H,
      topH,
      zl * 0.55,
      Math.min(0.55 * q.lt * H, 0.35 * w),
      Math.min(0.8 * q.lt * H, 0.3 * dr),
    ],
    [
      hind + 0.01 * H,
      (topH + bh * 0.98) / 2,
      zl * 0.8,
      Math.min(0.85 * q.lt * H, 0.55 * w),
      Math.min(1.2 * q.lt * H, 0.42 * dr),
    ],
    [hind + 0.03 * H, bh * 0.98, zl, 0.8 * q.lt * H, 1.05 * q.lt * H],
    [hind - 0.05 * H, bh * 0.52, zl, q.lb * H * 1.2, q.lb * H * 1.35],
    [hind - 0.04 * H, bh * 0.25, zl, q.lb * H * 0.95, q.lb * H],
    [hind - 0.01 * H + 0.2 * paw * H, ft * 0.75, zl, ft, ft + 0.3 * paw * H],
    [hind + 0.35 * paw * H, 0, zl, ft * 1.02, ft + 0.5 * paw * H],
  ];
  const wf = (_: number, y: number): number => 1 - y / topF;
  const wh = (_: number, y: number): number => 1 - y / topH;
  b.pair(fore, { part: PART.legFR, w: wf, tone: c.back, end: [0.42, legs, 0.12], round: 8, rings: 2, side: [0, 0, 1] }, { part: PART.legFL }); // prettier-ignore
  b.pair(back, { part: PART.legHR, w: wh, tone: c.back, end: [0.42, legs, 0.12], round: 8, rings: 2, side: [0, 0, 1] }, { part: PART.legHL }); // prettier-ignore

  // neck and head
  const pivot: V3 = [0.38 * bl, H - 0.42 * d, 0];
  const nl = q.nl * H;
  const [cx, sy] = [Math.cos(q.na), Math.sin(q.na)];
  const at = (t: number): V3 => [
    pivot[0] + cx * nl * t,
    pivot[1] + sy * nl * t + 0.06 * nl * Math.sin(Math.PI * t),
    0,
  ];
  const [n0, n1, n2] = [at(0), at(0.5), at(1)];
  const long = nl > 0.75 * H;
  const nw = (x: number, y: number): number => {
    const t = ((x - pivot[0]) * cx + (y - pivot[1]) * sy) / Math.max(nl, 0.05 * H);
    return long ? Math.min(1, 0.15 + 1.1 * t) : Math.min(1, 0.2 + 1.3 * t);
  };
  b.tube(
    [
      // it grows out of the shoulders: thin inside them
      [n0[0] - 0.3 * bl, n0[1] - 0.04 * d, 0, q.nb * H * 0.45, q.nb * H * 0.5],
      [n0[0] - 0.02 * H, n0[1], 0, q.nb * H * 0.76, q.nb * H * 0.94],
      [n1[0], n1[1], 0, ((q.nb + q.nt) / 2) * H * 0.78, ((q.nb + q.nt) / 2) * H],
      [n2[0], n2[1], 0, q.nt * H * 0.8, q.nt * H],
    ],
    { part: PART.head, w: nw, pivot, tone: long ? coat : [c.back, c.belly], round: 10, rings: long ? 6 : 3 },
  );
  const hl = q.hl * H;
  const [hc, hs] = [Math.cos(q.ha), Math.sin(q.ha)];
  const h = (t: number, up = 0, z = 0): V3 => [
    n2[0] + hc * hl * t + hs * up,
    n2[1] - hs * hl * t + hc * up,
    z,
  ];
  const [hh, hw] = [(q.hh * H) / 2, (q.hw * H) / 2];
  const m = 1 - q.muz;
  const cut = (t: number, up: number, a: number, e: number): Cut => [...h(t, up * hh), hw * a, hh * e];
  const headLook = { part: PART.head, w: [1, 1] as const, pivot };
  b.tube(
    [
      cut(-0.22, 0.05, 0.55, 0.6),
      cut(-0.05, 0.1, 0.95, 0.95),
      cut(0.2, 0.06, 1, 1),
      cut(0.45, -0.1, 0.72 * (0.45 + 0.55 * m) + 0.2, 0.55 + 0.3 * m),
      cut(0.72, -0.24, 0.35 + 0.45 * m, 0.3 + 0.42 * m),
      cut(0.93, -0.32, 0.3 + 0.45 * m, 0.24 + 0.4 * m),
      cut(1, -0.34, 0.16 + 0.3 * m, 0.12 + 0.26 * m),
    ],
    { ...headLook, tone: c.back, end: [0.66, face, 0.12], round: 10, rings: 2 },
  );
  // eyes and nose
  const eye = Math.max(0.085 * hh, 0.0045);
  for (const z of [1, -1]) b.ball(...h(0.28, 0.32 * hh, z * hw * 0.9), eye, { ...headLook, tone: 0x14100d, coat: 0, round: 6 }); // prettier-ignore
  const tip = h(1, -0.3 * hh);
  if (q.snout === 'pig') {
    b.tube([[...h(0.95, -0.32 * hh), hw * 0.42, hh * 0.36], [...h(1.08, -0.34 * hh), hw * 0.44, hh * 0.38]], { ...headLook, tone: odd, coat: 0 }); // prettier-ignore
  } else if (q.snout === 'tapir') {
    b.tube([[...h(0.85, -0.18 * hh), hw * 0.4, hh * 0.35], [...h(1.1, -0.35 * hh), hw * 0.3, hh * 0.28], [...h(1.2, -0.8 * hh), hw * 0.24, hh * 0.18]], { ...headLook, tone: face }); // prettier-ignore
  } else if (!q.trunk) b.ball(tip[0], tip[1] + 0.12 * hh, 0, 0.17 * hh * (0.6 + m), { ...headLook, tone: 0x1d1713, coat: 0, round: 6 }); // prettier-ignore

  // ears
  const [el, ew, out] = q.ear;
  if (el) {
    const o = h(-0.02, 0.62 * hh, hw * 0.72);
    const [ey, ez] = [Math.cos(out * 1.4), Math.sin(out * 1.4)];
    const e = (t: number, k: number): Cut => [o[0] - t * el * H * 0.18, o[1] + ey * t * el * H, o[2] + ez * t * el * H, k * ew * H, 0.014 * H]; // prettier-ignore
    b.pair([e(-0.1, 0.4), e(0.25, 0.9), e(0.62, 1), e(0.9, 0.6), e(1, 0.15)], { part: PART.ear, w: [0, 1], pivot, tone: c.back, end: [0.75, c.odd ?? c.back, 0.2], side: [1, 0, 0], round: 6, rings: 1 }); // prettier-ignore
  }
  if (q.trunk) elephantFace(b, c, H, pivot, h, hh, hw, !!q.tusks);
  else if (q.tusks) b.pair([[...h(0.8, -0.5 * hh, hw * 0.5), 0.02 * H, 0.02 * H], [...h(0.92, 0.1 * hh, hw * 0.75), 0.008 * H, 0.008 * H]], { ...headLook, tone: 0xe6dcc4, coat: 0, round: 5 }); // prettier-ignore

  if (q.horns) horns(b, q.horns, (q.horn ?? 0.4) * H, c.horn ?? 0x3f352b, H, pivot, h, hh, hw);
  if (q.mane) mane(b, q, c, H, L, bl, d, w, pivot, at, h, hh, hw, nw);
  if (q.camel)
    for (const x of [0.17, -0.2]) {
      const y = H * 0.97;
      b.tube([[x * bl - 0.17 * H, y - 0.06 * H, 0, 0.08 * H, 0.03 * H], [x * bl - 0.1 * H, y + 0.02 * H, 0, 0.11 * H, 0.12 * H], [x * bl - 0.01 * H, y + 0.06 * H, 0, 0.09 * H, 0.14 * H], [x * bl + 0.07 * H, y + 0.02 * H, 0, 0.1 * H, 0.12 * H], [x * bl + 0.13 * H, y - 0.06 * H, 0, 0.07 * H, 0.03 * H]], { tone: c.back, end: [0.4, odd, 0.4], round: 10, rings: 4 }); // prettier-ignore
    }
  if (q.shell) shell(b, c, L, H, bh);

  // tail
  const [tl, tr, te, down] = q.tail;
  if (tl) {
    const root: V3 = [-0.49 * bl, R - 0.24 * dr, 0];
    const p = (t: number, r: number): Cut => {
      const a = down * Math.min(1, 0.35 + 1.3 * t);
      return [root[0] - Math.cos(a) * tl * H * t, root[1] - Math.sin(a) * tl * H * t, 0, r * H, r * H];
    };
    b.tube([p(-0.06, tr), p(0.3, tr * 0.95), p(0.65, (tr + te) / 2), p(0.88, te), p(1, te * 0.35)], { part: PART.tail, w: [0, 1], pivot: root, tone: c.back, end: [0.72, odd, 0.12], round: 7, rings: 3 }); // prettier-ignore
  }
  const mouth = h(1, -0.6 * hh);
  const [graze, stretch] = q.trunk ? [0.12, 0] : reach(pivot, [mouth[0], mouth[1]], 0.03 * H, 0.34 * H);
  return {
    front,
    hind,
    belly: bh,
    stride: Math.min(0.62 * L, 1.15 * bh + 0.1 * H),
    graze,
    stretch,
    half: (q.nl > 0.6 ? 0.58 * bl : 0.5 * L) + 0.02,
    wide: w + 0.03,
  };
}

type HeadAt = (t: number, up?: number, z?: number) => V3;

function elephantFace(
  b: Body,
  c: Coat,
  H: number,
  pivot: V3,
  h: HeadAt,
  hh: number,
  hw: number,
  tusks: boolean,
): void {
  // prettier-ignore
  const look = { part: PART.trunk, pivot: h(0.8, 0), tone: c.back };
  const o = h(0.72, -0.25 * hh);
  const k = 0.1 * H;
  b.tube(
    [
      [o[0] - 0.06 * H, o[1] + 0.05 * H, 0, k * 1.15, k * 1.15],
      [o[0] + 0.05 * H, o[1] - 0.1 * H, 0, k * 0.95, k * 0.95],
      [o[0] + 0.08 * H, o[1] - 0.32 * H, 0, k * 0.72, k * 0.74],
      [o[0] + 0.05 * H, o[1] - 0.54 * H, 0, k * 0.52, k * 0.54],
      [o[0] + 0.12 * H, o[1] - 0.68 * H, 0, k * 0.42, k * 0.4],
    ],
    { ...look, w: [0, 1], round: 9, rings: 4, end: [0.75, c.face ?? c.back, 0.4] },
  );
  // ears: broad flaps that hang from the back of the head
  const e = h(0.0, 0.25 * hh, hw * 0.92);
  const flap = (t: number, y: number, k: number): Cut => [e[0] - 0.03 * H - t * 0.1 * H, e[1] + y * H, e[2] + (0.03 + 0.1 * Math.sin(t * 2.2)) * H, k * H, 0.012 * H]; // prettier-ignore
  b.pair([flap(0.2, 0.1, 0.03), flap(0.5, 0.06, 0.1), flap(0.8, -0.06, 0.13), flap(0.75, -0.19, 0.1), flap(0.5, -0.3, 0.025)], { part: PART.ear, w: [0.3, 1], pivot, tone: c.back, end: [0.85, c.face ?? c.back, 0.2], side: [1, 0, 0.45], round: 7, rings: 2 }); // prettier-ignore
  // two bumps of an Asian elephant's forehead
  b.pair([[...h(-0.1, 0.6 * hh, hw * 0.35), hw * 0.4, hh * 0.45], [...h(0.15, 0.85 * hh, hw * 0.36), hw * 0.42, hh * 0.4], [...h(0.42, 0.45 * hh, hw * 0.3), hw * 0.3, hh * 0.3]], { part: PART.head, w: [1, 1], pivot, tone: c.back, round: 8 }); // prettier-ignore
  if (tusks) {
    const t = (x: number, y: number, r: number): Cut => [
      ...h(0.74 + x, y * hh, hw * (0.62 + 0.3 * x)),
      r * H,
      r * H,
    ];
    b.pair([t(0, -0.7, 0.028), t(0.2, -1.2, 0.024), t(0.5, -1.35, 0.018), t(0.75, -1.1, 0.006)], { part: PART.head, w: [1, 1], pivot, tone: 0xe9dfc6, coat: 0, round: 6 }); // prettier-ignore
  }
}

function horns(
  b: Body,
  kind: NonNullable<Quad['horns']>,
  l: number,
  tone: number,
  H: number,
  pivot: V3,
  h: HeadAt,
  hh: number,
  hw: number,
): void {
  // prettier-ignore
  const o = h(0.06, 0.8 * hh, hw * 0.35);
  const look = { part: PART.head, w: [1, 1] as const, pivot, tone, coat: 0, round: 6, rings: 2 };
  // points: back, up, out (shares of the length), thickness
  const run = (p: readonly (readonly [number, number, number, number])[]): void =>
    b.pair(
      p.map(([x, y, z, r]) => [o[0] - x * l, o[1] + y * l, o[2] + z * l, r * l, r * l] as const),
      look,
    );
  switch (kind) {
    case 'straight':
      return run([[0, -0.05, 0, 0.035], [0.3, 0.45, 0.06, 0.03], [0.62, 0.95, 0.12, 0.006]]); // prettier-ignore
    case 'short':
      return run([[0, -0.1, 0, 0.12], [0.15, 0.5, 0.08, 0.09], [0.2, 1, 0.12, 0.015]]); // prettier-ignore
    case 'back':
      return run([[0, -0.05, 0, 0.075], [0.18, 0.5, 0.1, 0.07], [0.6, 0.72, 0.2, 0.045], [0.95, 0.5, 0.28, 0.008]]); // prettier-ignore
    case 'lyre':
      return run([[0, -0.05, 0, 0.045], [0.25, 0.3, 0.14, 0.045], [0.42, 0.68, 0.24, 0.032], [0.3, 1, 0.2, 0.006]]); // prettier-ignore
    case 'spiral':
      return run([[0, -0.05, 0, 0.05], [0.16, 0.22, 0.13, 0.046], [0.22, 0.45, 0.04, 0.04], [0.42, 0.66, 0.18, 0.03], [0.5, 1, 0.1, 0.006]]); // prettier-ignore
    case 'curl':
      return run([[0, -0.05, 0, 0.1], [0.25, 0.28, 0.2, 0.1], [0.62, 0.2, 0.42, 0.08], [0.7, -0.25, 0.5, 0.05], [0.4, -0.45, 0.48, 0.012]]); // prettier-ignore
    case 'bovine':
      return run([[0.02, -0.1, 0.05, 0.09], [0.05, 0.02, 0.45, 0.08], [0, 0.35, 0.75, 0.05], [-0.05, 0.75, 0.68, 0.01]]); // prettier-ignore
    case 'ossicone': {
      run([[0, -0.1, 0, 0.13], [0.1, 0.5, 0.05, 0.1], [0.14, 0.95, 0.08, 0.13], [0.15, 1.08, 0.08, 0.05]]); // prettier-ignore
      return b.ball(...h(0.35, 0.72 * hh), 0.028 * H * 0.6, { ...look });
    }
    case 'antler':
      run([[0, -0.03, 0, 0.032], [0.28, 0.32, 0.18, 0.028], [0.32, 0.7, 0.3, 0.022], [0.12, 1, 0.26, 0.006]]);
      run([[0.03, 0.03, 0.02, 0.022], [-0.2, 0.2, 0.08, 0.016], [-0.28, 0.36, 0.1, 0.004]]);
      run([[0.29, 0.36, 0.19, 0.02], [0.12, 0.52, 0.26, 0.014], [0.04, 0.66, 0.28, 0.004]]);
      return run([[0.32, 0.68, 0.29, 0.018], [0.45, 0.85, 0.36, 0.012], [0.48, 0.98, 0.38, 0.003]]); // prettier-ignore
    case 'palm': {
      run([
        [0, 0, 0, 0.05],
        [0.05, 0.1, 0.35, 0.045],
        [0.1, 0.22, 0.6, 0.05],
      ]);
      const f = (x: number, y: number, z: number, a: number): Cut => [o[0] - x * l, o[1] + y * l, o[2] + z * l, a * l, 0.025 * l]; // prettier-ignore
      b.pair([f(0.1, 0.18, 0.5, 0.08), f(0.1, 0.34, 0.72, 0.24), f(0.12, 0.58, 0.95, 0.28), f(0.14, 0.8, 1.08, 0.12)], { ...look, side: [1, 0, 0] }); // prettier-ignore
      for (const [x, y, z] of [[-0.15, 0.62, 0.9], [0.0, 0.85, 1.02], [0.2, 0.92, 1.08], [0.38, 0.75, 1.02]] as const)
        run([[x * 0.6 + 0.08, y * 0.75, z * 0.93, 0.03], [x, y, z, 0.005]]); // prettier-ignore
    }
  }
}

function mane(
  b: Body,
  q: Quad,
  c: Coat,
  H: number,
  L: number,
  bl: number,
  d: number,
  w: number,
  pivot: V3,
  at: (t: number) => V3,
  h: HeadAt,
  hh: number,
  hw: number,
  nw: (x: number, y: number) => number,
): void {
  // prettier-ignore
  const tone = c.odd ?? c.back;
  const look = { part: PART.head, w: nw, pivot, tone, coat: 0 };
  const nt = q.nt * H;
  switch (q.mane) {
    case 'erect': {
      const p = (t: number, r: number): Cut => {
        const o = at(t);
        const off = (q.nb + (q.nt - q.nb) * t) * H * 0.95;
        return [o[0] - Math.sin(q.na) * off, o[1] + Math.cos(q.na) * off, 0, 0.018 * H, r * H];
      };
      b.tube([p(0.05, 0.02), p(0.4, 0.05), p(0.8, 0.055), p(1.08, 0.03)], { ...look, round: 6, rings: 3 });
      break;
    }
    case 'forelock':
    case 'long': {
      const p = (t: number, r: number): Cut => {
        const o = at(t);
        return [o[0] - Math.sin(q.na) * nt * 0.35, o[1] + Math.cos(q.na) * nt * 0.35, 0, (q.nb * (1 - t) + q.nt * t) * H * 0.88, r * H]; // prettier-ignore
      };
      b.tube([p(-0.1, q.nb * 0.8), p(0.4, q.nb * 0.95), p(0.9, q.nt), p(1.15, q.nt * 0.5)], {
        ...look,
        round: 9,
      });
      break;
    }
    case 'lion': {
      const [o, e] = [at(0.15), h(-0.1, 0.1 * hh)];
      b.tube([[o[0] - 0.05 * H, o[1] - 0.02 * H, 0, w * 0.7, d * 0.5], [o[0] + 0.1 * H, o[1] + 0.02 * H, 0, w * 1.12, d * 0.74], [e[0], e[1] - 0.07 * H, 0, hw * 1.75, hh * 1.75], [e[0] + 0.1 * H, e[1] - 0.06 * H, 0, hw * 1.3, hh * 1.3]], { ...look, end: [0.65, c.horn ?? tone, 0.25], round: 13, rings: 3 }); // prettier-ignore
      break;
    }
    case 'chest': {
      // long hair of the throat and the front (Barbary sheep, bison)
      const o = at(0.35);
      const big = q.hump ? 1.35 : 1;
      b.tube([[0.42 * bl, H - 0.2 * d, 0, w * 0.75, 0.2 * d * big], [o[0], o[1] - 0.1 * d, 0, w * 0.72 * big, 0.42 * d * big], [o[0] + 0.02 * H, o[1] - 0.45 * d, 0, w * 0.4 * big, 0.3 * d * big], [o[0], o[1] - 0.72 * d * big, 0, w * 0.12, 0.08 * d]], { ...look, round: 9, rings: 3 }); // prettier-ignore
      if (big > 1) b.tube([[...h(0.0, 0.5 * hh), hw * 0.9, hh * 0.8], [...h(0.35, 0.45 * hh), hw * 0.8, hh * 0.7], [...h(0.55, 0.1 * hh), hw * 0.4, hh * 0.35]], { ...look, w: [1, 1] }); // prettier-ignore
      break;
    }
    case 'beard':
      b.tube([[...h(0.6, -0.55 * hh), hw * 0.35, hh * 0.3], [...h(0.62, -1.3 * hh), hw * 0.2, hh * 0.35], [...h(0.55, -2.1 * hh), hw * 0.05, hh * 0.1]], { ...look, w: [1, 1], side: [0, 0, 1], round: 6 }); // prettier-ignore
      break;
    case 'wool':
      b.ball(...h(-0.08, 0.6 * hh), hw * 0.85, { ...look, w: [1, 1], coat: 1 });
      b.tube([[-0.5 * bl, H * 0.75, 0, w * 0.7, 0.28 * d], [-0.3 * bl, H * 0.8, 0, w * 1.18, 0.6 * d], [0.2 * bl, H * 0.82, 0, w * 1.2, 0.6 * d], [0.5 * bl, H * 0.82, 0, w * 0.7, 0.35 * d]], { tone, round: 12, rings: 3 }); // prettier-ignore
      break;
    case 'quills': {
      const n = Math.round(130 * b.fine);
      for (let i = 0; i < n; i++) {
        const t = (i * 0.618) % 1;
        const s = ((i * 0.377) % 1) * 2 - 1;
        const x = (0.22 - 0.7 * t) * bl;
        const a = s * 1.1;
        const [y, z] = [q.bh * H + 0.5 * d + 0.45 * d * Math.cos(a), w * 0.9 * Math.sin(a)];
        const len = (0.22 + 0.2 * t) * L;
        b.tube([[x, y, z, 0.012 * H, 0.012 * H], [x - len * 0.8, y + len * 0.42 * Math.cos(a), z * 1.5, 0.006 * H, 0.006 * H]], { tone: 0x2a211b, end: [0.5, i % 3 ? tone : 0x2a211b, 0.12], coat: 0, round: 4, rings: 2 }); // prettier-ignore
      }
    }
  }
}

function shell(b: Body, c: Coat, L: number, H: number, bh: number): void {
  const l = 0.46 * L;
  const [y, r] = [bh * 0.9, H - bh * 0.9];
  b.tube(
    [
      [-l, y + 0.12 * r, 0, 0.1 * l, 0.12 * r],
      [-0.86 * l, y + 0.3 * r, 0, 0.5 * l, 0.34 * r],
      [-0.4 * l, y + 0.45 * r, 0, 0.72 * l, 0.55 * r],
      [0.15 * l, y + 0.46 * r, 0, 0.74 * l, 0.56 * r],
      [0.75 * l, y + 0.36 * r, 0, 0.55 * l, 0.4 * r],
      [0.98 * l, y + 0.3 * r, 0, 0.18 * l, 0.16 * r],
    ],
    { tone: [c.odd ?? c.back, c.belly], round: 14, rings: 3 },
  );
}
