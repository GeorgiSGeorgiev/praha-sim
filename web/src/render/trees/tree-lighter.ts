// The three models of a tree for near, middle and far. The lighter ones are the full one with fewer sprays, each larger,
// at the same places: so a tree keeps its shape and its gaps while it goes from one to the next (tree-models.ts).
import type { TreeKind } from './kinds';
import { CORNER, FINE_QUADS, fitOf, LOW_QUADS, MID_QUADS, rough, scale } from './tree-build';

/** Sprays of the middle and of the light model: the first so many of the full one, each of them larger. */
export const MID_SPRAYS = 180;
export const LOW_SPRAYS = 68;
/** The card numbers of the sprays whose twigs a bare full model shows (tree-models.ts `sprayHere`). */
export const BARE_SPRAYS = 0.42;
export const shownBare = (card: number): boolean => (card * 0.7548777) % 1 <= BARE_SPRAYS;

/** `n` out of a list, evenly. */
const some = <T>(list: readonly T[], n: number): T[] =>
  n >= list.length
    ? [...list]
    : Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]!);

/**
 * The three models of one tree. They are one and the same: the sprays of the light one are some of the middle one's,
 * and those are some of the full one's, at the same places and in front in the list, each larger by as much as makes
 * up for the ones left out. So a tree keeps its groups, gaps and outline at every distance, and a spray only grows or
 * shrinks when it goes from one to the next (tree-look.ts). Trunk and branches have fewer sides further off.
 */
export function treeModels(
  k: TreeKind,
  seed: number,
): { fine: Float32Array; mid: Float32Array; low: Float32Array } {
  const full = rough(k, FINE_QUADS, seed);
  const fit = fitOf(full);
  const plain = rough(k, MID_QUADS, seed);
  scale(full, fit);
  scale(plain, fit);
  const all = sorted(full);
  // (bare, it goes on with twigs that were there before)
  const shown = all.sprays.filter((q) => shownBare(Math.floor(full[q + 7]! / 2)));
  const midSprays = some(shown.length >= MID_SPRAYS ? shown : all.sprays, MID_SPRAYS);
  const lowSprays = some(midSprays, LOW_SPRAYS);
  const lows = new Set(lowSprays);
  const order = [...lowSprays, ...midSprays.filter((q) => !lows.has(q))];
  const first = new Set(order);
  const rest = all.sprays.filter((q) => !first.has(q));
  const fine = new Float32Array(FINE_QUADS * Q);
  [...order, ...rest, ...all.wood].forEach((q, i) => fine.set(full.subarray(q, q + Q), i * Q));
  const wood = sorted(plain).wood;
  const lighter = (quads: number, sprays: readonly number[]): Float32Array => {
    const out = new Float32Array(quads * Q);
    const grow = 0.94 * Math.sqrt(all.sprays.length / sprays.length);
    sprays.forEach((q, i) => grown(full, q, grow, out, i * Q));
    wood.slice(0, quads - sprays.length).forEach((q, i) => out.set(plain.subarray(q, q + Q), (sprays.length + i) * Q)); // prettier-ignore
    return out;
  };
  return { fine, mid: lighter(MID_QUADS, order), low: lighter(LOW_QUADS, lowSprays) };
}

const Q = 4 * CORNER;

/** The quads in use: trunk and branches, thickest first (the foot of the trunk before all), and the sprays. */
function sorted(model: Float32Array): { wood: number[]; sprays: number[] } {
  const wood: [size: number, at: number][] = [];
  const sprays: number[] = [];
  for (let q = 0; q < model.length; q += Q) {
    const size = across(model, q, 0, 2) * across(model, q, 1, 3);
    if (size < 1e-9) continue; // (not used)
    const foot = Math.min(model[q + 1]!, model[q + 1 + CORNER]!, model[q + 1 + 2 * CORNER]!) < 0.02;
    if (model[q + 3]! < 0) wood.push([foot ? 1 + size : size, q]);
    else sprays.push(q);
  }
  return { wood: wood.sort((a, b) => b[0] - a[0]).map((w) => w[1]), sprays };
}

/** One quad, larger about its middle; one that then stood out of the tree, or in the ground, is moved in. */
function grown(model: Float32Array, q: number, by: number, out: Float32Array, o: number): void {
  out.set(model.subarray(q, q + Q), o);
  for (let k = 0; k < 3; k++) {
    const mid = (model[q + k]! + model[q + CORNER + k]! + model[q + 2 * CORNER + k]! + model[q + 3 * CORNER + k]!) / 4; // prettier-ignore
    for (let c = 0; c < 4; c++) out[o + c * CORNER + k] = mid + (model[q + c * CORNER + k]! - mid) * by;
  }
  // (moving in at one corner can bring out another: a few times)
  for (let time = 0; time < 5; time++) {
    let [wide, x, z, low, top, was] = [0, 0, 0, 1, 0, 1];
    for (let c = 0; c < Q; c += CORNER) {
      const r = Math.hypot(out[o + c]!, out[o + c + 2]!);
      if (r > wide) [wide, x, z] = [r, out[o + c]!, out[o + c + 2]!];
      low = Math.min(low, out[o + c + 1]!);
      top = Math.max(top, out[o + c + 1]!);
      was = Math.min(was, model[q + c + 1]!);
    }
    const back = wide > 0.53 ? (0.529 - wide) / wide : 0;
    const up = top > 1 ? 0.999 - top : Math.max(0, Math.min(was, 0) - 0.03 - low);
    if (!back && !up) return;
    for (let c = 0; c < Q; c += CORNER) {
      out[o + c] = out[o + c]! + x * back;
      out[o + c + 1] = out[o + c + 1]! + up;
      out[o + c + 2] = out[o + c + 2]! + z * back;
    }
  }
  // (wider than the tree itself, as on a poplar: not grown so much)
  if (by > 1) grown(model, q, Math.max(1, by * 0.88), out, o);
}

/** From one corner of a quad to another. */
function across(a: Float32Array, q: number, c: number, d: number): number {
  const [i, j] = [q + c * CORNER, q + d * CORNER];
  return Math.hypot(a[i]! - a[j]!, a[i + 1]! - a[j + 1]!, a[i + 2]! - a[j + 2]!);
}
