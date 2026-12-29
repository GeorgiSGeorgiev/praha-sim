// Grows an animal's skin from tubes along its bones. x is forward, y up, z to its right; metres; the feet stand at
// y = 0. Every corner knows which part it belongs to and how far that part's movement takes it (animal-look.ts moves
// them): legs reach and lift so that a foot on the ground stays where it is, necks bend, tails and ears swing.
import * as THREE from 'three';
import type { V3 } from './build';

/** The moving parts. Legs: front left and right, hind left and right. */
export const PART = {
  body: 0,
  legFL: 1,
  legFR: 2,
  legHL: 3,
  legHR: 4,
  head: 5,
  tail: 6,
  wingL: 7,
  wingR: 8,
  trunk: 9,
  ear: 10,
} as const;

/** One cut across a tube: its middle, and half its width (to the side) and half its height. */
export type Cut = readonly [x: number, y: number, z: number, side: number, up: number];
/** Colours: upper side, underside. */
export type Tone = number | readonly [top: number, below: number];

export interface TubeLook {
  part?: number;
  /** How far the movement takes it, at the first and the last cut (0–1), or worked out from the place. */
  w?: readonly [number, number] | ((x: number, y: number) => number);
  pivot?: V3;
  tone: Tone;
  /** Another colour from this share of its length on (0–1), blending over `soft`. */
  end?: readonly [from: number, tone: Tone, soft?: number];
  /** What "to the side" is; a wing or an ear has another. */
  side?: V3;
  /** Corners around and rings between two cuts, times the detail. */
  round?: number;
  rings?: number;
  /** 1: the coat's pattern is on it (default), 0: plain. */
  coat?: number;
}

const cache = new Map<number, readonly [number, number, number]>();
function linear(hex: number): readonly [number, number, number] {
  let c = cache.get(hex);
  if (!c) {
    const k = new THREE.Color(hex);
    cache.set(hex, (c = [k.r, k.g, k.b]));
  }
  return c;
}
const tones = (t: Tone): readonly [number, number] => (typeof t === 'number' ? [t, t] : t);
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Body {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly rig: number[] = [];
  private readonly piv: number[] = [];
  private readonly idx: number[] = [];

  /** `fine`: 1 near, about 0.5 for the model seen from afar. */
  constructor(readonly fine: number) {}

  tube(cuts: readonly Cut[], look: TubeLook): void {
    const sides = Math.max(4, Math.round((look.round ?? 10) * this.fine));
    const per = Math.max(1, Math.round((look.rings ?? 3) * this.fine));
    const n = (cuts.length - 1) * per + 1;
    const base = this.pos.length / 3;
    const c: number[][] = [];
    for (let i = 0; i < n; i++) {
      const k = Math.min(cuts.length - 2, Math.floor(i / per));
      const t = i / per - k;
      const [p0, p1, p2, p3] = [cuts[Math.max(0, k - 1)]!, cuts[k]!, cuts[k + 1]!, cuts[Math.min(cuts.length - 1, k + 2)]!]; // prettier-ignore
      c.push(
        [0, 1, 2, 3, 4].map((j) => {
          const v = 0.5 * (2 * p1[j]! + (p2[j]! - p0[j]!) * t + (2 * p0[j]! - 5 * p1[j]! + 4 * p2[j]! - p3[j]!) * t * t + (3 * p1[j]! - p0[j]! - 3 * p2[j]! + p3[j]!) * t * t * t); // prettier-ignore
          return j > 2 ? Math.max(v, 0.0008) : v;
        }),
      );
    }
    const s0 = look.side ?? [0, 0, 1];
    const [hexTop, hexBelow] = tones(look.tone);
    const [top, below] = [linear(hexTop), linear(hexBelow)];
    const end = look.end;
    const [endTop, endBelow] = end ? tones(end[1]) : [hexTop, hexBelow];
    const [top2, below2] = [linear(endTop), linear(endBelow)];
    const pivot = look.pivot ?? [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const [a, b] = [c[Math.max(0, i - 1)]!, c[Math.min(n - 1, i + 1)]!];
      let [tx, ty, tz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const l = Math.hypot(tx, ty, tz) || 1;
      [tx, ty, tz] = [tx / l, ty / l, tz / l];
      const d = s0[0] * tx + s0[1] * ty + s0[2] * tz;
      let [sx, sy, sz] = [s0[0] - d * tx, s0[1] - d * ty, s0[2] - d * tz];
      const sl = Math.hypot(sx, sy, sz) || 1;
      [sx, sy, sz] = [sx / sl, sy / sl, sz / sl];
      const [ux, uy, uz] = [sy * tz - sz * ty, sz * tx - sx * tz, sx * ty - sy * tx];
      const q = c[i]!;
      const u = i / (n - 1);
      const mix = end ? smooth(end[0] - (end[2] ?? 0.06), end[0] + (end[2] ?? 0.06), u) : 0;
      for (let k = 0; k < sides; k++) {
        const g = (k / sides) * 2 * Math.PI;
        const [e, f] = [Math.sin(g) * q[3]!, Math.cos(g) * q[4]!];
        const p = [q[0]! + sx * e + ux * f, q[1]! + sy * e + uy * f, q[2]! + sz * e + uz * f];
        this.pos.push(p[0]!, p[1]!, p[2]!);
        this.nor.push(0, 0, 0);
        const low = 1 - smooth(-0.75, -0.2, Math.cos(g));
        for (let j = 0; j < 3; j++) {
          const v = top[j]! + (below[j]! - top[j]!) * low;
          const w = top2[j]! + (below2[j]! - top2[j]!) * low;
          this.col.push(v + (w - v) * mix);
        }
        const w = look.w;
        const far = !w ? 0 : typeof w === 'function' ? w(p[0]!, p[1]!) : w[0] + (w[1] - w[0]) * u;
        this.rig.push(look.part ?? 0, Math.min(1, Math.max(0, far)), look.coat ?? 1);
        this.piv.push(pivot[0], pivot[1], pivot[2]);
      }
    }
    for (let i = 0; i + 1 < n; i++)
      for (let k = 0; k < sides; k++) {
        const [a, b] = [base + i * sides + k, base + i * sides + ((k + 1) % sides)];
        this.idx.push(a, b, a + sides, b, b + sides, a + sides);
      }
    // closed ends
    for (let k = 1; k + 1 < sides; k++) {
      this.idx.push(base, base + k + 1, base + k);
      const o = base + (n - 1) * sides;
      this.idx.push(o, o + k, o + k + 1);
    }
  }

  /** The same on both sides: `cuts` for its right side (z > 0). */
  pair(cuts: readonly Cut[], look: TubeLook, left?: Partial<TubeLook>): void {
    this.tube(cuts, look);
    const m = (v: V3 | undefined): V3 | undefined => v && [v[0], v[1], -v[2]];
    this.tube(cuts.map((q) => [q[0], q[1], -q[2], q[3], q[4]] as const), { ...look, pivot: m(look.pivot), side: look.side && [-look.side[0], -look.side[1], look.side[2]], ...left }); // prettier-ignore
  }

  /** A ball: an eye, a knob, a rump. */
  ball(x: number, y: number, z: number, r: number, look: TubeLook, long = 1, high = 1): void {
    const cuts: Cut[] = [-1, -0.8, -0.35, 0.35, 0.8, 1].map((t) => {
      const k = Math.sqrt(Math.max(0, 1 - t * t)) * r;
      return [x + t * r * long, y, z, k, k * high];
    });
    this.tube(cuts, { round: 7, rings: 1, ...look });
  }

  geometry(): THREE.BufferGeometry {
    const { pos, idx } = this;
    const nor = this.nor;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
      const [ux, uy, uz] = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!];
      const [vx, vy, vz] = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const o of [a, b, c]) for (let j = 0; j < 3; j++) nor[o + j] = nor[o + j]! + n[j]!;
    }
    const n = pos.length / 3;
    const nb = new Int8Array(n * 4);
    const cb = new Uint8Array(n * 4);
    const rb = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(nor[3 * i]!, nor[3 * i + 1]!, nor[3 * i + 2]!) || 1;
      for (let j = 0; j < 3; j++) {
        nb[4 * i + j] = Math.round((127 * nor[3 * i + j]!) / l);
        cb[4 * i + j] = Math.round(255 * Math.sqrt(Math.min(1, this.col[3 * i + j]!)));
      }
      cb[4 * i + 3] = Math.round(255 * this.rig[3 * i + 2]!);
      rb[4 * i] = this.rig[3 * i]!;
      rb[4 * i + 1] = Math.round(255 * this.rig[3 * i + 1]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nb, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(cb, 4, true));
    g.setAttribute('aRig', new THREE.BufferAttribute(rb, 4, false));
    g.setAttribute('aPivot', new THREE.Float32BufferAttribute(this.piv, 3));
    g.setIndex(idx);
    return g;
  }
}

/** What the movement needs to know of a grown body. */
export interface Frame {
  /** The front and the hind feet's place along it, and the height of the belly. */
  front: number;
  hind: number;
  belly: number;
  /** One full step of a foot (m) and how far down the head goes to the ground (rad; 0: cannot). */
  stride: number;
  graze: number;
  stretch: number;
  /** Half its length, for its shadow. */
  half: number;
  wide: number;
}

/**
 * How far the head goes down about `pivot` for the mouth to reach `to` over the ground (rad), and by how much the
 * neck has to stretch and the shoulders to sink for it (m). Neither, when that is more than `most`.
 */
export function reach(
  pivot: V3,
  mouth: readonly [number, number],
  to: number,
  most: number,
): readonly [number, number] {
  // prettier-ignore
  const [dx, dy] = [mouth[0] - pivot[0], mouth[1] - pivot[1]];
  let low = Infinity;
  let at = 0;
  for (let a = 0; a < 1.55; a += 0.02) {
    const y = pivot[1] + Math.cos(a) * dy - Math.sin(a) * dx;
    if (y <= to) return [a, 0];
    if (y < low) [low, at] = [y, a];
  }
  return low - to > most ? [0, 0] : [at, low - to];
}
