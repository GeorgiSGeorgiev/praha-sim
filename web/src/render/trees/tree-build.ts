// Builds the model of one kind of tree: a trunk that gets thinner, main branches that bend towards groups of
// leaves, and cards with sprays of leaves around each group. Gaps stay open between the groups. All of it is quads,
// the same number for every kind, written into a float texture: so one draw call can hold trees of all kinds
// (tree-look.ts reads its corner out of the texture).
//
// Space: height 1, crown 1 across, standing on the origin; an instance is scaled by its height and crown width.
import { hash } from '../fx/crowd-util';
import { SPRITES, type TreeKind } from './kinds';

/** Quads of the model right before the camera, and of the one behind it. */
export const FINE_QUADS = 768;
export const MID_QUADS = 256;
/** … and of the light one behind it, made out of the middle one (thinTree). */
export const LOW_QUADS = 96;
/** Floats per corner: x, y, z, code (sprite · 4 + corner, or -1 wood) · normal, light (0 – 1) + 2 · card number. */
export const CORNER = 8;

type V = [number, number, number];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => mul(a, 1 / (len(a) || 1));
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const mix = (a: V, b: V, t: number): V => add(mul(a, 1 - t), b, t);
const UP: V = [0, 1, 0];
const GOLDEN = 2.39996323;

/** Crown radius (share of the widest) at height t (0 – 1) of the crown. */
export function crownRadius(k: TreeKind, t: number): number {
  const x = Math.min(Math.max(t, 0), 1) * 4;
  const i = Math.min(3, Math.floor(x));
  const f = x - i;
  return k.profile[i]! + (k.profile[i + 1]! - k.profile[i]!) * f;
}

interface Clump {
  at: V;
  r: number;
}

class Model {
  readonly out: Float32Array;
  private quads = 0;
  constructor(
    private readonly k: TreeKind,
    readonly room: number,
  ) {
    this.out = new Float32Array(room * 4 * CORNER);
  }

  get left(): number {
    return this.room - this.quads;
  }

  /** Corners go round the quad. Built with true proportions, stored with the crown 1 across. */
  quad(
    p: readonly V[],
    n: readonly V[],
    code: readonly number[],
    light: readonly number[],
    card: number,
  ): void {
    if (this.quads >= this.room) return;
    let o = this.quads++ * 4 * CORNER;
    const a = this.k.aspect;
    for (let i = 0; i < 4; i++) {
      const [q, m] = [p[i]!, unit([n[i]![0] * a, n[i]![1], n[i]![2] * a])];
      const lit = Math.min(0.99, Math.max(0, light[i]!));
      this.out.set([q[0] / a, q[1], q[2] / a, code[i]!, m[0], m[1], m[2], lit + 2 * card], o);
      o += CORNER;
    }
  }

  /** A bent, tapering branch through the points. */
  limb(pts: readonly V[], r: readonly number[], sides: number, light: number): void {
    const ring = (i: number, s: number): { p: V; n: V } => {
      const d = unit(add(pts[Math.min(i + 1, pts.length - 1)]!, pts[Math.max(i - 1, 0)]!, -1));
      const u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : UP));
      const v = cross(d, u);
      const a = (s / sides) * Math.PI * 2;
      const n = add(mul(u, Math.cos(a)), v, Math.sin(a));
      return { p: add(pts[i]!, n, r[i]!), n };
    };
    for (let i = 0; i + 1 < pts.length; i++)
      for (let s = 0; s < sides; s++) {
        const c = [ring(i, s), ring(i, s + 1), ring(i + 1, s + 1), ring(i + 1, s)];
        this.quad(c.map((q) => q.p), c.map((q) => q.n), [-1, -1, -1, -1], [light, light, light, light], 0); // prettier-ignore
      }
  }

  /** A card of leaves: it grows from `at` along `grow`, its face towards `face`. */
  card(at: V, grow: V, face: V, w: number, h: number, soft: V, light: number, no: number): void {
    const g = unit(grow);
    const s = unit(cross(g, face));
    const tip = add(at, g, h);
    const base = SPRITES.indexOf(this.k.sprite) * 4;
    this.quad(
      [add(at, s, -w / 2), add(at, s, w / 2), add(tip, s, w / 2), add(tip, s, -w / 2)],
      // (a little rounder than the group's own direction, so a card does not shade as one flat board)
      [unit(add(soft, s, -0.35)), unit(add(soft, s, 0.35)), unit(add(add(soft, s, 0.35), g, 0.4)), unit(add(add(soft, s, -0.35), g, 0.4))], // prettier-ignore
      [base, base + 1, base + 2, base + 3],
      [light * 0.8, light * 0.8, light, light],
      no,
    );
  }
}

/** Where the leaf groups of a crown sit: spread evenly by area, near its outside, some within. */
function clumpsOf(k: TreeKind, seed: number): Clump[] {
  const out: Clump[] = [];
  const R = k.aspect / 2;
  const H = 1 - k.bole;
  for (let i = 0; i < k.clumps; i++) {
    const h = (n: number): number => hash(i + seed * 31, n);
    // a cone needs most of its groups below, where it is widest: spread by area, not by height
    const u = (i + 0.5) / k.clumps;
    const cone = k.profile[0] > 0.9 && k.habit === 'clumps';
    const t = cone ? 1 - Math.sqrt(1 - u) : u;
    const wide = crownRadius(k, t);
    const r = R * k.clump * (0.8 + 0.4 * h(1)) * (0.62 + 0.38 * wide);
    const a = i * GOLDEN + h(2) * 0.9;
    // every fourth fills the middle; the crown's edge is where a group's own edge reaches it
    const reach = Math.max(0, R * wide - r * 0.82) * (i % 4 === 3 ? 0.35 : 0.88 + 0.2 * h(3));
    const y = k.bole + H * (cone ? 0.01 + 0.94 * t : 0.07 + 0.88 * t) - (t > 0.8 ? r * k.flat * 0.55 : 0);
    out.push({ at: [Math.cos(a) * reach, y, Math.sin(a) * reach], r });
  }
  return out;
}

/** How much sky a point of the crown sees (0 – 1): dark within and below. */
function openness(k: TreeKind, p: V): number {
  const t = (p[1] - k.bole) / (1 - k.bole);
  const out = Math.hypot(p[0], p[2]) / (0.5 * k.aspect * Math.max(0.25, crownRadius(k, t)));
  return 0.3 + 0.34 * Math.min(1.1, out) + 0.36 * Math.min(1, Math.max(0, t));
}

function trunk(m: Model, k: TreeKind, fine: boolean, top: number, bend: V): (y: number) => V {
  const at = (y: number): V => [bend[0] * y * y, y, bend[2] * y * y];
  const n = fine ? 7 : 3;
  const pts: V[] = [];
  const r: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) ** 1.25;
    pts.push(at(t * top));
    // the foot flares into the roots
    r.push(k.trunk * ((1 - 0.82 * t) * (1 + 0.5 * Math.max(0, 1 - t * 14))));
  }
  m.limb(pts, r, fine ? 6 : 4, 0.8);
  return at;
}

function clumpTree(m: Model, k: TreeKind, fine: boolean, seed: number): void {
  const bend: V = [0.05 * (hash(seed, 5) - 0.5), 0, 0.05 * (hash(seed, 6) - 0.5)];
  const groups = clumpsOf(k, seed);
  const bush = k.habit === 'bush';
  const top = bush ? 0.5 : 0.9;
  const at = trunk(m, k, fine, top, bend);
  const H = 1 - k.bole;
  groups.forEach((g, i) => {
    const y0 = bush ? 0.02 : k.bole * 0.85 + H * 0.62 * Math.max(0, (g.at[1] - k.bole) / H) * (0.8 + 0.2 * hash(i, seed + 8)); // prettier-ignore
    const from = at(Math.min(y0, top - 0.03));
    const way = add(g.at, from, -1);
    // branches of a lime rise and then arch, those of an oak run out level
    const knee = add(add(from, way, 0.5), UP, -k.rise * 0.22 * Math.hypot(way[0], way[2]));
    const r = k.trunk * (0.46 - 0.2 * ((g.at[1] - k.bole) / H));
    const end = add(from, way, 0.94);
    if (fine) m.limb([from, mix(from, knee, 0.55), knee, end], [r, r * 0.78, r * 0.55, r * 0.16], 3, 0.62);
    else m.limb([from, knee, end], [r, r * 0.6, r * 0.2], 2, 0.62);
  });
  leaves(m, k, groups, fine, seed);
}

function leaves(m: Model, k: TreeKind, groups: Clump[], fine: boolean, seed: number): void {
  const area = groups.reduce((s, g) => s + g.r * g.r, 0);
  const total = m.left;
  const size = k.card * (fine ? 1 : 1.5);
  const mid: V = [0, k.bole + (1 - k.bole) * 0.42, 0];
  let no = 0;
  let due = 0;
  groups.forEach((g, gi) => {
    due += (total * g.r * g.r) / area;
    const n = Math.round(due) - no;
    for (let i = 0; i < n; i++, no++) {
      const h = (q: number): number => hash(gi * 97 + i + seed * 13, q);
      const y = 1 - (2 * (i + 0.5)) / n;
      const a = i * GOLDEN + gi;
      const q = Math.sqrt(1 - y * y);
      const d: V = [Math.cos(a) * q, y, Math.sin(a) * q];
      const s = size * (0.75 + 0.5 * h(1));
      // the card stands off the group's skin, its tip out and hanging a little
      const p: V = [g.at[0] + d[0] * g.r * 0.72, g.at[1] + d[1] * g.r * 0.72 * k.flat, g.at[2] + d[2] * g.r * 0.72]; // prettier-ignore
      const side = unit([h(2) - 0.5, (h(3) - 0.62) * 0.9, h(4) - 0.5]);
      const grow = unit(add(mul(d, 0.62), side, 0.8));
      const face = unit(add(mul(d, 0.8), side, -0.45));
      const soft = unit(add(mul(d, 0.62), unit(add(p, mid, -1)), 0.75));
      const light = openness(k, p) * (0.8 + 0.2 * d[1]) + 0.1 * (h(5) - 0.5);
      m.card(add(p, grow, -s * 0.35), grow, face, s, s, soft, light, no % 64);
    }
  });
}

/** Weeping willow: a dome of arching branches with curtains of long thin twigs. */
function weeping(m: Model, k: TreeKind, fine: boolean, seed: number): void {
  const at = trunk(m, k, fine, 0.62, [0.08 * (hash(seed, 5) - 0.5), 0, 0.06]);
  const R = k.aspect / 2;
  const arcs = 16;
  const ends: V[][] = [];
  for (let i = 0; i < arcs; i++) {
    const a = i * GOLDEN;
    const out = R * (0.28 + 0.62 * Math.sqrt(hash(i, seed + 3)));
    const from = at(0.24 + 0.34 * (i / arcs));
    const high = 0.96 - 0.4 * (out / R) ** 2 - 0.09 * hash(i, seed + 4);
    const c = Math.cos(a) * out;
    const s = Math.sin(a) * out;
    const arc: V[] = [
      from,
      [c * 0.4, high * 0.86, s * 0.4],
      [c * 0.78, high, s * 0.78],
      [c, high - 0.05 - 0.09 * (out / R), s],
    ];
    m.limb(fine ? arc : [arc[0]!, arc[1]!, arc[3]!], fine ? [0.014, 0.01, 0.006, 0.003] : [0.014, 0.009, 0.003], fine ? 3 : 2, 0.6); // prettier-ignore
    ends.push(arc);
  }
  // the crown is a heap of domes: over each arching branch the twigs first run out and down, and then hang
  const lumps = ends.map((arc, i) => ({ x: arc[2]![0], z: arc[2]![2], up: 0.17 * hash(i, seed + 6) - 0.11 }));
  const skin = (x: number, z: number): number => {
    const e = Math.min(1, Math.hypot(x, z) / R);
    let near = 9;
    let up = 0;
    for (const l of lumps) {
      const d = Math.hypot(l.x - x, l.z - z) / R;
      if (d < near) [near, up] = [d, l.up];
    }
    return 0.5 + 0.44 * Math.sqrt(Math.max(0, 1 - 0.94 * e * e)) + up - 0.75 * Math.min(0.45, near) ** 2;
  };
  const total = m.left;
  const cap = Math.round(total * 0.26);
  for (let i = 0; i < total; i++) {
    const h = (q: number): number => hash(i + seed * 17, q);
    const over = i < cap;
    const e = over ? Math.sqrt((i + 0.5) / cap) : Math.sqrt(0.16 + 0.84 * h(1));
    // the twigs hang in bunches under their branches, with gaps between
    const a = over ? i * GOLDEN : (i % arcs) * GOLDEN + 0.62 * (h(2) + h(3) - 1);
    const d: V = [Math.cos(a), 0, Math.sin(a)];
    const p: V = [d[0] * e * R * 0.94, 0, d[2] * e * R * 0.94];
    p[1] = skin(p[0], p[2]);
    const light = 0.5 + 0.4 * e * (0.7 + 0.3 * h(9));
    if (over) {
      const q: V = add(p, d, 0.07);
      q[1] = Math.min(skin(q[0], q[2]), p[1]) - 0.05 * e;
      const way = add(q, p, -1);
      const nose = unit([d[0] * (0.25 + e), 1.1 - 0.6 * e, d[2] * (0.25 + e)]);
      const l = k.card * (0.75 + 0.5 * h(5)) * (fine ? 1 : 1.35);
      m.card(add(p, unit(way), -0.4 * l), way, add(nose, [h(7) - 0.5, 0, h(8) - 0.5], 0.5), k.card * (0.7 + 0.4 * h(6)) * (fine ? 1 : 1.5), l, nose, light + 0.08, i % 64); // prettier-ignore
      continue;
    }
    // curtains reach low at the edge, short within; each part of the crown keeps them at a height of its own
    p[1] -= 0.02 + 0.42 * h(10) * e;
    const part = hash(i % arcs, seed + 8);
    const foot = 0.04 + 0.3 * part ** 1.7 + 0.09 * h(12) ** 2;
    const long = Math.min(Math.max(p[1] - foot, 0.12), k.card * (1.1 + 2 * e * (0.5 + h(5))) * (fine ? 1 : 1.12)); // prettier-ignore
    const w = k.card * (0.55 + 0.3 * h(6)) * (fine ? 1 : 1.6);
    const face = unit(add(d, [h(7) - 0.5, 0.15, h(8) - 0.5], 0.9));
    m.card(p, [d[0] * 0.12, -1, d[2] * 0.12], face, w, long, unit([d[0], 0.45, d[2]]), light, i % 64);
  }
}

/** Spruce: storeys of branches, each hanging a little and turning up at its tip. */
function tiers(m: Model, k: TreeKind, fine: boolean, seed: number): void {
  const at = trunk(m, k, fine, 0.97, [0, 0, 0]);
  const R = k.aspect / 2;
  const floors = fine ? k.clumps : 11;
  const per = fine ? 9 : 6;
  const cards = Math.floor(m.left / (floors * per));
  let no = 0;
  for (let f = 0; f < floors; f++) {
    const t = (f + 0.35) / floors;
    const y = k.bole + (1 - k.bole) * t * 0.97;
    for (let b = 0; b < per; b++) {
      const h = (q: number): number => hash(f * 37 + b + seed * 7, q);
      const a = (b / per) * Math.PI * 2 + f * 1.13 + (h(1) - 0.5) * 0.5;
      const long = R * crownRadius(k, t) * (0.78 + 0.32 * h(2)) + 0.012;
      const d: V = [Math.cos(a), k.rise * (1 - 0.8 * t), Math.sin(a)];
      const from = at(y + (h(3) - 0.5) * 0.03);
      for (let c = 0; c < cards; c++, no++) {
        // a row of sprays along the branch, each wider than the gap to the next, the last one the tip
        const s0 = (long * c) / cards;
        const l = (long / cards) * 1.55;
        const w = Math.min(k.card * 1.5, long * 0.62) * (fine ? 1 : 1.35);
        const p = add(from, d, s0);
        const roll: V = unit([-d[2] * (h(4 + c) - 0.5) * 0.9, 1, d[0] * (h(4 + c) - 0.5) * 0.9]);
        const out = (s0 + l * 0.5) / (long + 1e-6);
        m.card(p, add(d, UP, c === cards - 1 ? 0.18 : 0), roll, w, l, unit([d[0], 0.75, d[2]]), 0.34 + 0.4 * out + 0.26 * t, no % 64); // prettier-ignore
      }
    }
  }
  // the top shoot, and the rest of the budget as sprays around it
  for (let i = 0; m.left > 0 && i < 40; i++, no++) {
    const a = i * GOLDEN;
    const y = 0.86 + 0.1 * hash(i, seed);
    const d: V = [Math.cos(a), 0.7, Math.sin(a)];
    m.card(at(y), d, [d[1], 0.2, -d[0]], 0.025, 0.045, unit(d), 0.95, no % 64);
  }
}

/** Corners of one kind's model, `quads` · 4 · CORNER floats (unused quads are points). */
export function buildTree(k: TreeKind, quads: number, seed: number): Float32Array {
  const m = new Model(k, quads);
  const fine = quads >= FINE_QUADS;
  if (k.habit === 'weeping') weeping(m, k, fine, seed);
  else if (k.habit === 'tiers') tiers(m, k, fine, seed);
  else clumpTree(m, k, fine, seed);
  fit(m.out);
  return m.out;
}

/** Bring a model to 1 high and 1 wide: the tips of its leaves reach further than the crown they are set on. */
function fit(a: Float32Array): void {
  let r = 0;
  let top = 0;
  for (let c = 0; c < a.length; c += CORNER) {
    r = Math.max(r, Math.hypot(a[c]!, a[c + 2]!));
    top = Math.max(top, a[c + 1]!);
  }
  // (a little over the half: single tips may stand out of the crown's measured width)
  const wide = Math.min(1, 0.53 / r);
  const high = Math.min(1, 1 / top);
  for (let c = 0; c < a.length; c += CORNER) {
    a[c] = a[c]! * wide;
    a[c + 1] = a[c + 1]! * high;
    a[c + 2] = a[c + 2]! * wide;
  }
}

/**
 * The same tree with fewer quads for further away: trunk and thickest branches as they are, and of the sprays every
 * third or so, larger by as much as makes up for the others. So outline, gaps and colours stay (a wood of full models
 * cost a laptop a third of its frame, 2026-12-30).
 */
export function thinTree(model: Float32Array, quads: number): Float32Array {
  const Q = 4 * CORNER;
  const wood: [size: number, at: number][] = [];
  const sprays: number[] = [];
  for (let q = 0; q < model.length; q += Q) {
    const size = across(model, q, 0, 2) * across(model, q, 1, 3);
    if (size < 1e-9) continue; // (not used)
    // (the foot of the trunk always stays)
    const foot = Math.min(model[q + 1]!, model[q + 1 + CORNER]!, model[q + 1 + 2 * CORNER]!) < 0.02;
    if (model[q + 3]! < 0) wood.push([foot ? 1 + size : size, q]);
    else sprays.push(q);
  }
  const out = new Float32Array(quads * Q);
  const thick = wood.sort((a, b) => b[0] - a[0]).slice(0, Math.floor(quads * 0.3));
  let o = 0;
  for (const [, q] of thick) {
    out.set(model.subarray(q, q + Q), o);
    o += Q;
  }
  const n = Math.min(sprays.length, quads - thick.length);
  const grow = 0.94 * Math.sqrt(sprays.length / n);
  for (let i = 0; i < n; i++, o += Q) {
    const q = sprays[Math.floor(((i + 0.5) * sprays.length) / n)]!;
    out.set(model.subarray(q, q + Q), o);
    for (let k = 0; k < 3; k++) {
      const mid = (model[q + k]! + model[q + CORNER + k]! + model[q + 2 * CORNER + k]! + model[q + 3 * CORNER + k]!) / 4; // prettier-ignore
      for (let c = 0; c < 4; c++) out[o + c * CORNER + k] = mid + (model[q + c * CORNER + k]! - mid) * grow;
    }
  }
  fit(out);
  return out;
}

/** From one corner of a quad to another. */
function across(a: Float32Array, q: number, c: number, d: number): number {
  const [i, j] = [q + c * CORNER, q + d * CORNER];
  return Math.hypot(a[i]! - a[j]!, a[i + 1]! - a[j + 1]!, a[i + 2]! - a[j + 2]!);
}
