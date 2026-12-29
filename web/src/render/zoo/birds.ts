// Bodies of birds from proportions: shares of the standing height H (legs, neck, head) and the length L (trunk, tail).
// The folded wing lies on the body; an open one grows out of the shoulder while the bird flies (animal-look.ts).
import type { V3 } from './build';
import { Body, PART, reach, type Cut, type Frame } from './body';

export type Beak = 'cone' | 'hook' | 'duck' | 'spear' | 'down' | 'spoon' | 'pouch' | 'flamingo' | 'shoe' | 'parrot' | 'casque' | 'ratite'; // prettier-ignore

export interface Bird {
  /** Trunk: length (of L), depth and half width (of its length), tilt up (rad). */
  bl: number;
  deep: number;
  wide: number;
  tilt: number;
  /** Legs' length, thickness (of H); how far back they stand (of the trunk's length). */
  leg: number;
  thick: number;
  aft?: number;
  /** Neck: length (of H), thickness, how much it bends back into an S (0–1), lean forward (rad off upright). */
  nl: number;
  nt: number;
  bend: number;
  lean: number;
  /** Head's radius (of H); beak and its length (of H). */
  hr: number;
  beak: Beak;
  bk: number;
  /** Tail's length (of L), width (of its length) and droop (rad). */
  tail: readonly [number, number, number];
  crest?: 'tuft' | 'casque' | 'fan' | 'ears' | 'comb';
  /** The span of its open wings (of L); 0: it does not fly. */
  span?: number;
  /** Stands upright as a penguin does, with flippers. */
  upright?: boolean;
  train?: boolean;
}

export interface Plumage {
  back: number;
  belly: number;
  wing?: number;
  /** End of the wing: flight feathers. */
  tip?: number;
  neck?: number;
  head?: number;
  beak: number;
  /** End of the beak. */
  point?: number;
  legs: number;
  crest?: number;
  tail?: number;
}

export function bird(b: Body, q: Bird, c: Plumage, L: number, H: number): Frame {
  const l = q.bl * L;
  const leg = q.leg * H;
  const [ct, st] = [Math.cos(q.tilt), Math.sin(q.tilt)];
  const [r, w] = [(q.deep * l) / 2, (q.wide * l) / 2];
  // (one that sits upright rests on the end of its body)
  const y0 = leg + (q.tilt > 0.9 ? 0.82 * r * ct + 0.4 * l * st : 0.82 * r);
  const p = (t: number, up: number, z = 0): V3 => [ct * t * l - st * up, y0 + st * t * l + ct * up, z];
  const cut = (t: number, up: number, a: number, e: number): Cut => [...p(t, up * r), w * a, r * e];
  const tail = c.tail ?? c.back;
  b.tube(
    [cut(-0.52, 0.25, 0.25, 0.22), cut(-0.36, 0.12, 0.7, 0.62), cut(-0.12, 0, 0.98, 0.95), cut(0.14, 0, 1, 1), cut(0.34, 0.1, 0.8, 0.82), cut(0.48, 0.28, 0.42, 0.46)],
    { tone: [c.back, c.belly], round: 12, rings: 3 },
  ); // prettier-ignore
  // folded wings
  const wing = c.wing ?? c.back;
  if (q.upright) {
    const o = p(0.3, 0.1 * r, w * 0.92);
    b.pair([[o[0], o[1], o[2], 0.05 * H, 0.02 * H], [o[0] - 0.02 * H, o[1] - 0.18 * H, o[2] + 0.05 * H, 0.055 * H, 0.012 * H], [o[0] - 0.05 * H, o[1] - 0.36 * H, o[2] + 0.06 * H, 0.03 * H, 0.008 * H]], { part: PART.wingR, w: [0, 0], pivot: o, tone: wing, side: [1, 0, 0], round: 6 }, { part: PART.wingL }); // prettier-ignore
  } else {
    const f = (t: number, up: number, z: number, a: number): Cut => [
      ...p(t, up * r, w * z),
      0.09 * w + 0.004,
      a * r,
    ];
    b.pair([f(0.38, 0.25, 0.72, 0.2), f(0.2, 0.18, 0.98, 0.56), f(-0.12, 0.18, 0.98, 0.58), f(-0.42, 0.26, 0.6, 0.34), f(-0.66, 0.3, 0.2, 0.1)], { tone: wing, end: [0.6, c.tip ?? wing, 0.12], round: 8, rings: 2 }); // prettier-ignore
  }
  // legs: thigh in the feathers, shank, toes
  const x = -(q.aft ?? 0) * l;
  const k = q.thick * H;
  const zl = Math.max(w * 0.42, k * 1.4);
  const wh = (_: number, y: number): number => 1 - y / (leg + 0.35 * r);
  b.pair(
    [
      [x - 0.02 * H, leg + 0.35 * r, zl, k * 2.6, k * 3.4],
      [x - 0.01 * H, leg * 0.93, zl, k * 1.5, k * 1.7],
      [x - 0.03 * leg, leg * 0.52, zl, k * 1.15, k * 1.2],
      [x, leg * 0.1, zl, k, k],
      [x + 0.1 * leg, 0.004, zl, k * 1.1, k],
    ],
    { part: PART.legHR, w: wh, tone: c.back, end: [0.24, c.legs, 0.05], round: 6, rings: 2 },
    { part: PART.legHL },
  );
  const toe = Math.min(0.16 * H, 0.6 * leg + 0.03 * H) * (q.beak === 'duck' || q.beak === 'pouch' ? 1.15 : 1);
  for (const a of [-0.45, 0, 0.45, 3.1]) {
    const t = a > 3 ? toe * 0.5 : toe;
    b.pair([[x, k * 0.9, zl, k, k * 0.8], [x + Math.cos(a) * t, k * 0.35, zl + Math.sin(a) * t, k * 0.55, k * 0.35]], { part: PART.legHR, w: [1, 1], tone: c.legs, coat: 0, round: 4, rings: 1 }, { part: PART.legHL }); // prettier-ignore
  }
  // tail
  const [tl, tw, droop] = q.tail;
  if (tl) {
    const o = p(-0.45, 0.2 * r);
    const a = q.tilt - droop;
    const e = (t: number, s: number): Cut => [o[0] - Math.cos(a) * tl * L * t, o[1] - Math.sin(a) * tl * L * t, 0, s * tw * tl * L * 0.5, 0.012 * L]; // prettier-ignore
    b.tube([e(-0.1, 0.5), e(0.4, 0.85), e(0.9, 1.1), e(1, 0.7)], { part: PART.tail, w: [0, 0.6], pivot: o, tone: tail, round: 8, rings: 2 }); // prettier-ignore
    if (q.train) {
      const g = (t: number, s: number): Cut => [o[0] - t * 1.25 * L, o[1] * (1 - t) + 0.05 * t + 0.02, 0, s * 0.17 * L, 0.02 * L * (1 - 0.6 * t) + 0.008]; // prettier-ignore
      b.tube([g(0, 0.4), g(0.3, 0.8), g(0.7, 1.05), g(0.95, 0.9), g(1, 0.4)], { part: PART.tail, w: [0, 0.4], pivot: o, tone: c.crest ?? tail, round: 9, rings: 3 }); // prettier-ignore
    }
  }
  // neck
  const pivot = p(0.4, 0.3 * r);
  const nl = q.nl * H;
  const up = (t: number, off: number): V3 => {
    const a = Math.PI / 2 - q.lean;
    return [
      pivot[0] + Math.cos(a) * nl * t + Math.sin(a) * off,
      pivot[1] + Math.sin(a) * nl * t - Math.cos(a) * off,
      0,
    ];
  };
  const S = q.bend * nl * 0.3;
  const nt = q.nt * H;
  const [n0, n1, n2, n3] = [up(-0.05, 0), up(0.33, S), up(0.7, -S * 0.75), up(1, 0)];
  const nw = (_: number, y: number): number => Math.min(1, 0.1 + (1.2 * (y - pivot[1])) / Math.max(nl, 0.02));
  const neck = c.neck ?? c.back;
  const look = { part: PART.head, w: [1, 1] as const, pivot };
  const inside = p(0.12, 0);
  const wide = q.upright || q.tilt > 0.9 ? 0.58 : 0.42;
  b.tube([[...inside, nt * 0.5, nt * 0.5], [...n0, Math.max(nt * 1.35, wide * 0.9 * w), Math.max(nt * 1.4, wide * r)], [...n1, nt * 1.25, nt * 1.3], [...n2, nt, nt], [...n3, nt * 0.95, nt * 0.95]], { part: PART.head, w: nw, pivot, tone: neck, round: 8, rings: 4 }); // prettier-ignore
  // head and beak
  const hr = q.hr * H;
  const o: V3 = [n3[0] + 0.35 * hr, n3[1] + 0.3 * hr, 0];
  const head = c.head ?? neck;
  b.tube([[o[0] - hr * 1.05, o[1] - 0.12 * hr, 0, hr * 0.35, hr * 0.4], [o[0] - hr * 0.55, o[1], 0, hr * 0.8, hr * 0.82], [o[0] + hr * 0.1, o[1], 0, hr * 0.9, hr * 0.92], [o[0] + hr * 0.75, o[1] - 0.12 * hr, 0, hr * 0.58, hr * 0.6], [o[0] + hr * 1.05, o[1] - 0.2 * hr, 0, hr * 0.32, hr * 0.32]], { ...look, tone: head, round: 9, rings: 2 }); // prettier-ignore
  const owl = q.crest === 'ears' ? 0.5 : 0.85;
  for (const z of [1, -1]) b.ball(o[0] + 0.42 * hr, o[1] + 0.2 * hr, z * hr * owl * 0.92, hr * (owl < 0.6 ? 0.24 : 0.17), { ...look, tone: 0x120e0b, coat: 0, round: 6 }); // prettier-ignore
  const tip = beak(b, q, c, o, hr, H, look);
  crest(b, q, c, o, hr, H, look);
  if (q.span) openWing(b, q, c, L, p(0.26, 0.45 * r, w * 0.75));
  const [graze, stretch] = reach(pivot, tip, 0.02 * H, 0.3 * H);
  return {
    front: 0,
    hind: x,
    belly: leg,
    stride: q.upright ? 0.28 * H : Math.min(1.05 * leg + 0.05 * H, 1.4),
    graze,
    stretch,
    half: Math.max(0.5 * l, 0.12) + 0.05 * L,
    wide: w + 0.02,
  };
}

type Look = { part: number; w: readonly [number, number]; pivot: V3 };

function beak(
  b: Body,
  q: Bird,
  c: Plumage,
  o: V3,
  hr: number,
  H: number,
  look: Look,
): readonly [number, number] {
  const k = q.bk * H;
  const x = o[0] + hr * 0.85;
  const y = o[1] - 0.18 * hr;
  const run = (p: readonly (readonly [number, number, number, number])[], from = 0.75): void =>
    b.tube(p.map(([a, e, s, u]) => [x + a * k, y + e * k, 0, s * hr, u * hr] as const), { ...look, tone: c.beak, end: [from, c.point ?? c.beak, 0.08], coat: 0, round: 7, rings: 2 }); // prettier-ignore
  switch (q.beak) {
    case 'hook':
      run([
        [-0.1, 0.05, 0.4, 0.42],
        [0.45, 0.06, 0.32, 0.4],
        [0.85, -0.08, 0.2, 0.28],
        [0.98, -0.42, 0.05, 0.08],
      ]);
      return [x + k, y - 0.4 * k];
    case 'parrot':
      run([
        [-0.15, 0.1, 0.5, 0.62],
        [0.35, 0.12, 0.42, 0.6],
        [0.8, -0.25, 0.26, 0.4],
        [0.75, -0.85, 0.05, 0.08],
      ]);
      return [x + 0.8 * k, y - 0.8 * k];
    case 'duck':
      run([
        [-0.1, 0.02, 0.5, 0.5],
        [0.4, -0.02, 0.5, 0.26],
        [0.85, -0.05, 0.55, 0.16],
        [1, -0.07, 0.3, 0.08],
      ]);
      return [x + k, y];
    case 'down':
      run([
        [-0.05, 0, 0.35, 0.35],
        [0.3, 0.02, 0.24, 0.24],
        [0.7, -0.12, 0.17, 0.17],
        [1, -0.38, 0.06, 0.06],
      ]);
      return [x + k, y - 0.38 * k];
    case 'spoon':
      run([[-0.05, 0, 0.4, 0.35], [0.4, -0.02, 0.3, 0.14], [0.75, -0.05, 0.36, 0.12], [0.92, -0.06, 0.72, 0.12], [1, -0.07, 0.35, 0.06]]); // prettier-ignore
      return [x + k, y];
    case 'pouch':
      run([
        [-0.05, 0, 0.5, 0.45],
        [0.35, 0, 0.42, 0.25],
        [0.85, 0, 0.34, 0.14],
        [1, -0.05, 0.12, 0.1],
      ]);
      b.tube([[x - 0.1 * k, y - 0.06 * k, 0, 0.4 * hr, 0.4 * hr], [x + 0.25 * k, y - 0.12 * k, 0, 0.45 * hr, 0.75 * hr], [x + 0.9 * k, y - 0.03 * k, 0, 0.16 * hr, 0.14 * hr]], { ...look, tone: c.crest ?? c.beak, coat: 0, round: 7 }); // prettier-ignore
      return [x + k, y];
    case 'flamingo':
      run([[-0.1, 0, 0.42, 0.45], [0.35, -0.02, 0.4, 0.5], [0.62, -0.22, 0.34, 0.42], [0.68, -0.62, 0.2, 0.24], [0.6, -0.85, 0.05, 0.06]], 0.6); // prettier-ignore
      return [x + 0.65 * k, y - 0.8 * k];
    case 'shoe':
      run([
        [-0.1, 0, 0.7, 0.75],
        [0.35, -0.02, 0.85, 0.72],
        [0.8, -0.08, 0.7, 0.55],
        [1, -0.28, 0.15, 0.2],
      ]);
      return [x + k, y - 0.25 * k];
    case 'casque':
      run([
        [-0.1, 0, 0.5, 0.55],
        [0.4, 0.02, 0.36, 0.42],
        [0.8, -0.16, 0.22, 0.26],
        [1, -0.38, 0.05, 0.06],
      ]);
      b.tube([[x - 0.25 * k, y + 0.16 * k, 0, 0.45 * hr, 0.3 * hr], [x + 0.2 * k, y + 0.25 * k, 0, 0.42 * hr, 0.36 * hr], [x + 0.55 * k, y + 0.2 * k, 0, 0.25 * hr, 0.2 * hr]], { ...look, tone: c.crest ?? c.beak, coat: 0, round: 7 }); // prettier-ignore
      return [x + k, y - 0.35 * k];
    case 'ratite':
      run([
        [-0.1, 0.02, 0.6, 0.45],
        [0.5, 0, 0.5, 0.26],
        [1, -0.05, 0.25, 0.1],
      ]);
      return [x + k, y];
    default: {
      const s = q.beak === 'spear' ? 0.34 : 0.4;
      run([
        [-0.1, 0, s, s * 1.1],
        [0.5, -0.02, s * 0.6, s * 0.65],
        [1, -0.05, 0.04, 0.05],
      ]);
      return [x + k, y];
    }
  }
}

function crest(b: Body, q: Bird, c: Plumage, o: V3, hr: number, H: number, look: Look): void {
  const tone = c.crest ?? c.head ?? c.back;
  const t = (p: readonly Cut[], extra = {}): void =>
    b.tube(p, { ...look, tone, coat: 0, round: 6, rings: 2, ...extra });
  switch (q.crest) {
    case 'tuft':
      for (const s of [-0.5, 0, 0.5]) t([[o[0] - 0.4 * hr, o[1] + 0.6 * hr, s * 0.4 * hr, 0.16 * hr, 0.2 * hr], [o[0] - 1.6 * hr, o[1] + 0.7 * hr, s * hr, 0.13 * hr, 0.12 * hr], [o[0] - 2.4 * hr, o[1] + 0.1 * hr, s * 1.3 * hr, 0.04 * hr, 0.04 * hr]]); // prettier-ignore
      break;
    case 'casque':
      t([[o[0] - 0.6 * hr, o[1] + 0.4 * hr, 0, 0.3 * hr, 0.5 * hr], [o[0] - 0.1 * hr, o[1] + 1.1 * hr, 0, 0.24 * hr, 0.8 * hr], [o[0] + 0.7 * hr, o[1] + 0.35 * hr, 0, 0.16 * hr, 0.4 * hr]]); // prettier-ignore
      break;
    case 'fan':
      for (let i = 0; i < 7; i++) {
        const a = 0.9 + i * 0.2;
        const [x, y] = [o[0] - 0.2 * hr + Math.cos(a) * hr * 2.3, o[1] + Math.sin(a) * hr * 2.3];
        t(
          [
            [o[0] - 0.2 * hr, o[1] + 0.6 * hr, 0, 0.05 * hr, 0.05 * hr],
            [x, y, 0, 0.12 * hr, 0.18 * hr],
          ],
          { round: 4 },
        );
      }
      break;
    case 'comb':
      t([[o[0] - 0.5 * hr, o[1] + 0.8 * hr, 0, 0.1 * hr, 0.35 * hr], [o[0] + 0.3 * hr, o[1] + 1.05 * hr, 0, 0.1 * hr, 0.42 * hr], [o[0] + 0.95 * hr, o[1] + 0.4 * hr, 0, 0.08 * hr, 0.18 * hr]]); // prettier-ignore
      t([[o[0] + 0.7 * hr, o[1] - 0.5 * hr, 0, 0.14 * hr, 0.2 * hr], [o[0] + 0.7 * hr, o[1] - 1.2 * hr, 0, 0.1 * hr, 0.12 * hr]]); // prettier-ignore
      break;
    case 'ears': {
      // an owl's face: a pale disc
      const f = 0.02 * H;
      t([[o[0] + 0.45 * hr, o[1] - 0.02 * hr, 0, 0.95 * hr, 0.95 * hr], [o[0] + 0.72 * hr, o[1] - 0.02 * hr, 0, 0.86 * hr, 0.88 * hr], [o[0] + 0.72 * hr + f, o[1] - 0.02 * hr, 0, 0.3 * hr, 0.4 * hr]], { round: 12 }); // prettier-ignore
    }
  }
}

function openWing(b: Body, q: Bird, c: Plumage, L: number, o: V3): void {
  const s = (q.span! * L) / 2;
  const a = Math.min(0.32 * L, 0.3 * s) / 2;
  const wing = c.wing ?? c.back;
  const f = (t: number, x: number, k: number): Cut => [o[0] - x * a, o[1] + 0.03 * s * Math.sin(3 * t), o[2] + t * s, k * a, 0.012 * L]; // prettier-ignore
  b.pair([f(0, 0.4, 1), f(0.3, 0.3, 1.1), f(0.6, 0.5, 0.95), f(0.88, 1.1, 0.6), f(1, 1.7, 0.2)], { part: PART.wingR, w: [0.02, 1], pivot: o, tone: wing, end: [0.62, c.tip ?? wing, 0.14], side: [1, 0, 0], round: 6, rings: 2 }, { part: PART.wingL }); // prettier-ignore
}
