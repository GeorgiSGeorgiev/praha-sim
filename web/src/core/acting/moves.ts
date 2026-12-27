// The moves of a stage fight and what they do to the other one. A move is told by the moment it lands: before it the
// arm or leg draws back and the hips and shoulders turn into it; then the other one takes it where it lands, blocks it,
// or was not there any more. bake.ts puts the two at the right distance and the fist on the spot.
import { ease, hands } from './poses';
import { R, type Rig } from './rig';

export type Limb = 'handL' | 'handR' | 'footL' | 'footR' | 'both';
export type Zone = 'head' | 'chest' | 'belly' | 'ribs' | 'thigh' | 'hand';

export interface Move {
  limb: Limb;
  zone: Zone;
  /** How far apart they stand when it lands (m), draw back and come back (s). */
  reach: number;
  wind: number;
  back: number;
  /** Stays there this long (s): a grip, a push. */
  hold?: number;
  /** Where the limb draws back to, as at rest (hands on the trunk, feet from the ground). */
  from: readonly [number, number, number];
  /** How far to the side and up it swings on its way (m). */
  arc?: readonly [number, number];
  /** Turned back before it, turned into it after (rad); leant and moved ahead as it lands. */
  twist: readonly [number, number];
  lean: number;
  hip: number;
  /** The held thing lands, not the hand: how long it is (m). */
  tool?: number;
  /** How far the other one goes back for it (m). */
  push: number;
}

export const MOVES: Record<string, Move> = {
  jab: { limb: 'handL', zone: 'head', reach: 0.82, wind: 0.24, back: 0.26, from: [0.24, 1.32, -0.12], twist: [0.4, -0.2], lean: 0.2, hip: 0.1, push: 0.12 }, // prettier-ignore
  cross: { limb: 'handR', zone: 'head', reach: 0.86, wind: 0.36, back: 0.34, from: [0.04, 1.3, 0.24], twist: [0.62, -0.62], lean: 0.26, hip: 0.16, push: 0.3 }, // prettier-ignore
  hook: { limb: 'handR', zone: 'head', reach: 0.7, wind: 0.4, back: 0.38, from: [0.0, 1.3, 0.42], arc: [0.34, 0.03], twist: [0.7, -0.75], lean: 0.18, hip: 0.1, push: 0.28 }, // prettier-ignore
  upper: { limb: 'handR', zone: 'head', reach: 0.64, wind: 0.42, back: 0.4, from: [0.12, 0.92, 0.2], arc: [0, -0.18], twist: [0.5, -0.4], lean: 0.05, hip: 0.14, push: 0.3 }, // prettier-ignore
  body: { limb: 'handL', zone: 'belly', reach: 0.72, wind: 0.34, back: 0.3, from: [0.1, 1.05, -0.26], twist: [-0.4, 0.4], lean: 0.34, hip: 0.1, push: 0.16 }, // prettier-ignore
  frontkick: { limb: 'footR', zone: 'belly', reach: 0.98, wind: 0.46, back: 0.48, from: [0.22, 0.62, 0.12], twist: [0.2, 0], lean: -0.26, hip: 0.14, push: 0.75 }, // prettier-ignore
  round: { limb: 'footR', zone: 'ribs', reach: 0.86, wind: 0.5, back: 0.52, from: [-0.1, 0.52, 0.42], arc: [0.42, 0.12], twist: [0.35, -0.55], lean: -0.32, hip: 0.1, push: 0.45 }, // prettier-ignore
  lowkick: { limb: 'footR', zone: 'thigh', reach: 0.78, wind: 0.36, back: 0.4, from: [-0.25, 0.3, 0.3], arc: [0.3, 0.04], twist: [0.3, -0.45], lean: -0.1, hip: 0.08, push: 0.08 }, // prettier-ignore
  push: { limb: 'both', zone: 'chest', reach: 0.72, wind: 0.34, back: 0.36, hold: 0.1, from: [0.16, 1.24, 0.17], twist: [0.1, 0], lean: 0.32, hip: 0.14, push: 0.9 }, // prettier-ignore
  grab: { limb: 'both', zone: 'chest', reach: 0.62, wind: 0.34, back: 0.3, hold: 0.55, from: [0.3, 1.25, 0.2], twist: [0.2, 0], lean: 0.16, hip: 0.06, push: 0 }, // prettier-ignore
  wrist: { limb: 'both', zone: 'hand', reach: 0.8, wind: 0.26, back: 0.28, hold: 0.45, from: [0.3, 1.2, 0.16], twist: [0.1, -0.1], lean: 0.12, hip: 0.06, push: 0 }, // prettier-ignore
  /** Over the hip: only after a grab. */
  throw: { limb: 'both', zone: 'chest', reach: 0.42, wind: 0.2, back: 0.5, hold: 0.24, from: [0.34, 1.25, 0.18], twist: [0.1, -1.1], lean: 0.7, hip: 0.0, push: 0 }, // prettier-ignore
  /** With a stick: down on the shoulder or head, across, a prod. */
  strike: { limb: 'handR', zone: 'head', reach: 1.06, wind: 0.46, back: 0.42, from: [0.02, 1.72, 0.26], arc: [0, 0.2], twist: [0.5, -0.4], lean: 0.24, hip: 0.12, tool: 0.42, push: 0.3 }, // prettier-ignore
  swing: { limb: 'handR', zone: 'ribs', reach: 1.02, wind: 0.46, back: 0.42, from: [-0.08, 1.28, 0.46], arc: [0.36, 0], twist: [0.7, -0.6], lean: 0.16, hip: 0.1, tool: 0.42, push: 0.24 }, // prettier-ignore
  low: { limb: 'handR', zone: 'thigh', reach: 0.9, wind: 0.42, back: 0.42, from: [0.0, 1.2, 0.44], arc: [0.3, 0], twist: [0.6, -0.5], lean: 0.5, hip: 0.08, tool: 0.42, push: 0.1 }, // prettier-ignore
  prod: { limb: 'handR', zone: 'belly', reach: 1.05, wind: 0.4, back: 0.4, hold: 0.12, from: [0.06, 1.06, 0.26], twist: [0.35, -0.2], lean: 0.18, hip: 0.08, tool: 0.42, push: 0.1 }, // prettier-ignore
};

/** What the other one does: takes it, wards it off, is not there, goes down, is thrown. */
export const REPLIES = ['takes', 'blocks', 'ducks', 'sways', 'drops', 'thrown', 'held'] as const;
export type Reply = (typeof REPLIES)[number];

const clamp = (x: number): number => Math.min(1, Math.max(0, x));
/** Sharp up, slow down again. */
const pulse = (s: number, fade: number): number =>
  s <= 0 ? 0 : s < 0.07 ? s / 0.07 : Math.exp(-(s - 0.07) / fade);
/** Up before the moment, down after it. */
const about = (s: number, before: number, after: number): number =>
  s < 0 ? ease(1 + s / before) : ease(1 - s / after);

/** How far the limb is: −1 … 0 drawn back, 0 … 1 on its way, 1 there. */
export function strikeAt(m: Move, s: number): { back: number; out: number } {
  const go = Math.min(0.15, m.wind * 0.45);
  const hold = m.hold ?? 0.05;
  if (s < -go) return { back: ease((s + m.wind) / (m.wind - go)), out: 0 };
  if (s < 0) {
    const u = 1 + s / go;
    return { back: 1, out: u * u };
  }
  if (s < hold) return { back: 1, out: 1 };
  const u = clamp((s - hold) / m.back);
  return { back: 1 - ease(u), out: 1 - ease(u) };
}

/** The trunk of the one who strikes, `s` seconds from the moment it lands (the arm: bake.ts). */
export function throwBody(r: Rig, m: Move, s: number): void {
  const { back, out } = strikeAt(m, s);
  if (back <= 0 && out <= 0) return;
  r[R.twist] = r[R.twist]! * (1 - Math.max(back, out)) + m.twist[0] * back * (1 - out) + m.twist[1] * out;
  r[R.look] = -r[R.twist]! * 0.9;
  r[R.lean] = r[R.lean]! + (m.lean - r[R.lean]!) * out - 0.06 * back * (1 - out);
  r[R.hipX] = r[R.hipX]! + m.hip * out - 0.07 * back * (1 - out);
  r[R.hipY] = r[R.hipY]! - (m.limb.startsWith('foot') ? -0.03 : 0.035) * out;
}

/** The other one, `s` seconds from the moment it lands; `side`: from which side it came (−1 … 1). */
export function takeIt(r: Rig, zone: Zone, reply: Reply, s: number, side: number, hard: number): void {
  if (reply === 'blocks') {
    const k = about(s, 0.22, 0.35);
    r[R.lean] = r[R.lean]! - 0.08 * k - 0.07 * pulse(s, 0.15);
    r[R.hipY] = r[R.hipY]! - 0.04 * k;
    r[R.nod] = r[R.nod]! + 0.15 * k;
    return;
  }
  if (reply === 'ducks') {
    const k = about(s, 0.26, 0.42);
    r[R.hipY] = r[R.hipY]! - 0.33 * k;
    r[R.lean] = r[R.lean]! + 0.3 * k;
    r[R.nod] = r[R.nod]! - 0.35 * k;
    r[R.side] = r[R.side]! - 0.2 * side * k;
    return;
  }
  if (reply === 'sways') {
    const k = about(s, 0.24, 0.42);
    r[R.lean] = r[R.lean]! - 0.62 * k;
    r[R.hipX] = r[R.hipX]! - 0.08 * k;
    r[R.nod] = r[R.nod]! + 0.35 * k;
    return;
  }
  if (reply === 'held') {
    // pulled at: goes with it, back and forth
    const k = s < 0 ? 0 : ease(s / 0.08) * ease((0.8 - s) / 0.25);
    r[R.lean] = r[R.lean]! + 0.16 * k + 0.09 * k * Math.sin(s * 17);
    r[R.side] = r[R.side]! + 0.12 * k * Math.sin(s * 12);
    return;
  }
  const h = hard;
  if (zone === 'head') {
    const p = pulse(s, 0.24) * h;
    r[R.nod] = r[R.nod]! - 0.7 * p;
    r[R.look] = r[R.look]! - 0.75 * side * p;
    r[R.lean] = r[R.lean]! - 0.3 * pulse(s - 0.03, 0.3) * h;
    r[R.twist] = r[R.twist]! - 0.4 * side * pulse(s - 0.03, 0.3) * h;
    r[R.hipX] = r[R.hipX]! - 0.05 * p;
    r[R.handL + 1] = r[R.handL + 1]! - 0.22 * p;
    r[R.handR + 1] = r[R.handR + 1]! - 0.26 * p;
    return;
  }
  if (zone === 'thigh') {
    const p = pulse(s, 0.4) * h;
    r[R.hipY] = r[R.hipY]! - 0.15 * p;
    r[R.side] = r[R.side]! + 0.22 * side * p;
    r[R.lean] = r[R.lean]! + 0.25 * p;
    return;
  }
  const p = pulse(s, 0.45) * h;
  r[R.lean] = r[R.lean]! + 0.55 * p;
  r[R.nod] = r[R.nod]! + 0.3 * p;
  r[R.hipY] = r[R.hipY]! - 0.08 * p;
  r[R.hipX] = r[R.hipX]! - 0.12 * p;
  if (zone === 'ribs') r[R.side] = r[R.side]! - 0.35 * side * p;
  // the arms close over it
  const [l0, l1, l2, r0, r1, r2] = [0, 1, 2, 4, 5, 6].map((k) => r[R.handL + k]!) as [number, number, number, number, number, number]; // prettier-ignore
  const k = Math.min(1, p * 1.1);
  const at = (a: number, b: number): number => a + (b - a) * k;
  hands(r, at(l0, 0.2), at(l1, 1.02), at(l2, -0.04), at(r0, 0.19), at(r1, 1.06), at(r2, 0.05));
}
