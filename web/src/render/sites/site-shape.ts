// The shape of one building site (projects.json `site`, pipeline content/sites.py): fence, containers, heaps,
// stacks, crane masts, and the bare shell of every new house, floor by floor. Every vertex knows its foot
// (aFoot), so a piece grows out of the ground, and the share of the building work at which it comes
// (aFrom; below 0: with the site itself). Pure: scene metres relative to an origin, no materials.
import * as THREE from 'three';
import type { Project } from '../../projects/types';

type Rgb = readonly [number, number, number];
const FENCE: Rgb = [0.74, 0.76, 0.77];
const FENCE_B: Rgb = [0.62, 0.66, 0.7];
const FOOT: Rgb = [0.5, 0.5, 0.49];
const CONCRETE: Rgb = [0.7, 0.69, 0.66];
const COLUMN: Rgb = [0.6, 0.59, 0.56];
const CORE: Rgb = [0.57, 0.56, 0.54];
const SOIL: Rgb = [0.47, 0.38, 0.28];
const CRANE: Rgb = [0.86, 0.66, 0.13];
const BOXES: readonly Rgb[] = [
  [0.3, 0.42, 0.55],
  [0.72, 0.72, 0.7],
  [0.55, 0.3, 0.24],
];
const STACKS: readonly Rgb[] = [
  [0.68, 0.55, 0.36],
  [0.62, 0.61, 0.58],
];
export const FENCE_H = 2.1;
/** Pieces go this far into the ground, so that none floats where the ground is drawn a little lower. */
const DEEP = 0.8;
const SLAB = 0.28;
const EDGE = 0.5; // the shell stands this far inside the finished walls
const COLUMN_M = 6.5;
/** Share of the building work one floor takes to grow in. */
export const SPAN = 0.06;
/** `aFrom` of what comes with the site. */
const SITE = -1;

export class SiteBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly foot: number[] = [];
  readonly from: number[] = [];

  constructor(
    private readonly ox: number,
    private readonly oy: number,
    private readonly oz: number,
  ) {}

  /** Vertex colours are linear; the constants above are sRGB. */
  private readonly lin = new Map<Rgb, Rgb>();
  private linear(c: Rgb): Rgb {
    let v = this.lin.get(c);
    if (!v) this.lin.set(c, (v = c.map((x) => ((x + 0.055) / 1.055) ** 2.4) as unknown as Rgb));
    return v;
  }

  private tri(a: number[], b: number[], c: number[], n: Rgb, col: Rgb, foot: number, from: number): void {
    // turned so that the front looks along n, whatever order the corners came in
    const ux = b[0]! - a[0]!;
    const uy = b[1]! - a[1]!;
    const uz = b[2]! - a[2]!;
    const vx = c[0]! - a[0]!;
    const vy = c[1]! - a[1]!;
    const vz = c[2]! - a[2]!;
    const front = n[0] * (uy * vz - uz * vy) + n[1] * (uz * vx - ux * vz) + n[2] * (ux * vy - uy * vx) > 0;
    const rgb = this.linear(col);
    for (const v of front ? [a, b, c] : [a, c, b]) {
      this.pos.push(v[0]! - this.ox, v[1]! - this.oy, v[2]! - this.oz);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(rgb[0], rgb[1], rgb[2]);
      this.foot.push(foot - this.oy);
      this.from.push(from);
    }
  }

  quad(
    a: number[],
    b: number[],
    c: number[],
    d: number[],
    n: Rgb,
    col: Rgb,
    foot: number,
    from: number,
  ): void {
    this.tri(a, b, c, n, col, foot, from);
    this.tri(a, c, d, n, col, foot, from);
  }

  /** An upright box: middle (x, z), half sizes along and across the direction `a`, from y0 to y1. */
  box(
    x: number,
    z: number,
    a: number,
    hl: number,
    ht: number,
    y0: number,
    y1: number,
    col: Rgb,
    from = SITE,
    foot = y0,
  ): void {
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const at = (i: number, j: number, y: number): number[] => [
      x + ux * hl * i - uz * ht * j,
      y,
      z + uz * hl * i + ux * ht * j,
    ];
    const side = (i0: number, j0: number, i1: number, j1: number, n: Rgb): void =>
      this.quad(at(i0, j0, y0), at(i0, j0, y1), at(i1, j1, y1), at(i1, j1, y0), n, col, foot, from);
    side(-1, 1, 1, 1, [-uz, 0, ux]);
    side(1, 1, 1, -1, [ux, 0, uz]);
    side(1, -1, -1, -1, [uz, 0, -ux]);
    side(-1, -1, -1, 1, [-ux, 0, -uz]);
    this.quad(at(-1, 1, y1), at(-1, -1, y1), at(1, -1, y1), at(1, 1, y1), [0, 1, 0], col, foot, from);
  }

  /** A level slab over an outline with its yards (x, z pairs), y0 to y1, its underside too. */
  slab(rings: readonly number[][], tris: readonly number[][], y0: number, y1: number, from: number): void {
    const all = rings.flat();
    const at = (i: number, y: number): number[] => [all[2 * i]!, y, all[2 * i + 1]!];
    for (const [a, b, c] of tris as [number, number, number][]) {
      this.tri(at(a, y1), at(c, y1), at(b, y1), [0, 1, 0], CONCRETE, y0, from);
      this.tri(at(a, y0), at(b, y0), at(c, y0), [0, -1, 0], CONCRETE, y0, from);
    }
    rings.forEach((ring, r) => {
      const n = ring.length / 2;
      const s = area(ring) > 0 !== r > 0 ? 1 : -1;
      const p = (i: number, y: number): number[] => [ring[2 * i]!, y, ring[2 * i + 1]!];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const dx = ring[2 * j]! - ring[2 * i]!;
        const dz = ring[2 * j + 1]! - ring[2 * i + 1]!;
        const l = Math.hypot(dx, dz) || 1;
        this.quad(
          p(i, y0),
          p(i, y1),
          p(j, y1),
          p(j, y0),
          [(s * dz) / l, 0, (-s * dx) / l],
          CONCRETE,
          y0,
          from,
        );
      }
    });
  }

  /** The lattice of a mast or a jib along y, `w` wide: four chords and one diagonal per side and bay. */
  mast(x: number, z: number, y0: number, y1: number, w: number, col: Rgb): void {
    const h = w / 2;
    for (const [i, j] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      this.box(x + i * h, z + j * h, 0, 0.09, 0.09, y0, y1, col, SITE, y0);
    const bays = Math.max(1, Math.round((y1 - y0) / (w * 1.4)));
    const dy = (y1 - y0) / bays;
    const t = 0.07;
    for (let b = 0; b < bays; b++) {
      const a = y0 + b * dy;
      const e = a + dy;
      const k = b % 2 ? 1 : -1;
      for (const s of [-1, 1]) {
        const q = s * h;
        this.quad(
          [x - k * h, a, z + q],
          [x - k * h, a + 2 * t, z + q],
          [x + k * h, e, z + q],
          [x + k * h, e - 2 * t, z + q],
          [0, 0, s],
          col,
          y0,
          SITE,
        );
        this.quad(
          [x + q, a, z - k * h],
          [x + q, a + 2 * t, z - k * h],
          [x + q, e, z + k * h],
          [x + q, e - 2 * t, z + k * h],
          [s, 0, 0],
          col,
          y0,
          SITE,
        );
      }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aFoot', new THREE.Float32BufferAttribute(this.foot, 1));
    g.setAttribute('aFrom', new THREE.Float32BufferAttribute(this.from, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Twice the signed area of a ring of x, z pairs. */
export function area(r: readonly number[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!;
  return s;
}

/** The ring moved inwards by `d` (mitred; a corner never moves more than 3 d). */
export function inset(r: readonly number[], d: number): number[] {
  const n = r.length / 2;
  const s = area(r) > 0 ? 1 : -1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n;
    const c = (i + 1) % n;
    const e1 = unit(r[2 * i]! - r[2 * a]!, r[2 * i + 1]! - r[2 * a + 1]!);
    const e2 = unit(r[2 * c]! - r[2 * i]!, r[2 * c + 1]! - r[2 * i + 1]!);
    const nx = -s * (e1[1] + e2[1]);
    const nz = s * (e1[0] + e2[0]);
    const k = Math.min(3, 2 / Math.max(nx * nx + nz * nz, 1e-3));
    out.push(r[2 * i]! + nx * k * d, r[2 * i + 1]! + nz * k * d);
  }
  return out;
}

function unit(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

/** What stands of a house: its outline, height, and how the building work of the project maps to it. */
export interface Shell {
  rings: readonly number[][];
  y: number;
  h: number;
  floors: number;
  /** Share of this shell that stands when the project is `at` far (0–1); null: they go together. */
  now: { share: number; at: number } | null;
  /** Stands on a deck: no foundation, it comes with the first floor. */
  deck?: boolean;
}

/** The project's progress at which a shell has come to `share`. */
export function workAt(share: number, now: Shell['now']): number {
  if (!now) return share;
  const at = Math.min(0.96, Math.max(0.02, now.at));
  if (share <= now.share && now.share > 0) return (share / now.share) * (at - SPAN);
  return at + ((share - now.share) / Math.max(1e-3, 1 - now.share)) * (1 - at);
}

/** The bare concrete of a house: slabs, columns along the edges, a stair core one floor ahead. */
export function shell(b: SiteBuilder, { rings, y, h, floors, now, deck }: Shell): void {
  const r = rings.map((ring, k) => inset(ring, k ? -EDGE : EDGE));
  const pts = r.map((ring) =>
    Array.from({ length: ring.length / 2 }, (_, i) => new THREE.Vector2(ring[2 * i]!, ring[2 * i + 1]!)),
  );
  const faces = THREE.ShapeUtils.triangulateShape(pts[0]!, pts.slice(1));
  const storey = (h - SLAB) / floors;
  const cols: [number, number][] = [];
  rings.forEach((ring, k) => {
    const line = inset(ring, k ? -EDGE - 0.45 : EDGE + 0.45);
    for (let i = 0; i < line.length; i += 2) {
      const j = (i + 2) % line.length;
      const dx = line[j]! - line[i]!;
      const dz = line[j + 1]! - line[i + 1]!;
      const n = Math.max(1, Math.round(Math.hypot(dx, dz) / COLUMN_M));
      for (let q = 0; q < n; q++) cols.push([line[i]! + (dx * q) / n, line[i + 1]! + (dz * q) / n]);
    }
  });
  const mid = middle(r.flat(), faces);
  const at = (f: number): number => {
    const share = deck ? (floors + f) / (2 * floors) : f / floors; // the deck itself is the first half
    return Math.max(0, Math.min(1 - SPAN, workAt(share, deck ? null : now)));
  };
  if (!deck) b.slab(r, faces, y - DEEP, y + 0.45, now && now.share <= 0 ? 0 : SITE);
  for (let f = 0; f < floors; f++) {
    const y0 = y + 0.3 + f * storey;
    const top = y + (f + 1) * storey;
    for (const [x, z] of cols) b.box(x, z, 0, 0.2, 0.2, y0, top + 0.02, COLUMN, at(f));
    b.box(mid[0], mid[1], 0, 2.6, 2.1, y0, top + (f + 1 < floors ? 1.2 : 0), CORE, at(f));
    b.slab(r, faces, top, top + SLAB, Math.min(1 - SPAN, at(f) + SPAN * 0.4));
  }
}

/** The middle of the ring's biggest triangle: always inside. */
function middle(r: readonly number[], tris: readonly number[][]): [number, number] {
  let best = -1;
  let out: [number, number] = [r[0]!, r[1]!];
  for (const [a, b, c] of tris as [number, number, number][]) {
    const s = Math.abs(area([a, b, c].flatMap((i) => [r[2 * i]!, r[2 * i + 1]!])));
    if (s <= best) continue;
    best = s;
    out = [(r[2 * a]! + r[2 * b]! + r[2 * c]!) / 3, (r[2 * a + 1]! + r[2 * b + 1]! + r[2 * c + 1]!) / 3];
  }
  return out;
}

function fence(b: SiteBuilder, run: readonly number[]): void {
  for (let i = 0; i + 5 < run.length; i += 3) {
    const [x0, y0, z0, x1, y1, z1] = run.slice(i, i + 6) as [number, number, number, number, number, number];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 0.05) continue;
    const a = Math.atan2(z1 - z0, x1 - x0);
    const y = Math.min(y0, y1);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    b.box(mx, mz, a, l / 2, 0.03, y - DEEP, Math.max(y0, y1) + FENCE_H, i % 2 ? FENCE_B : FENCE);
    b.box(x0, z0, a, 0.25, 0.3, y - 0.3, y0 + 0.16, FOOT);
  }
}

/** The whole site; `origin`: the mesh's place (scene x, m Bpv, z). */
export function siteShape(p: Project, origin: readonly [number, number, number]): THREE.BufferGeometry {
  const b = new SiteBuilder(...origin);
  for (const f of p.site?.fence ?? []) fence(b, f);
  let n = 0;
  for (const [kind, x, y, z, turn] of p.site?.stock ?? []) {
    if (kind === 0) b.box(x, z, turn, 3, 1.2, y - 0.4, y + 2.6, BOXES[n++ % BOXES.length]!);
    else if (kind === 1) {
      // a heap in three steps, each smaller and turned a little
      for (let k = 0; k < 3; k++)
        b.box(x, z, turn + 0.5 * k, 2 - 0.55 * k, 1.8 - 0.5 * k, y - 0.4, y + 0.6 + 0.45 * k, SOIL);
    } else b.box(x, z, turn, 1.6, 0.7, y - 0.3, y + 0.9, STACKS[n++ % STACKS.length]!);
  }
  for (const [x, y, z, h] of p.site?.cranes ?? []) {
    b.box(x, z, 0, 1.5, 1.5, y - DEEP, y + 0.5, CONCRETE);
    b.mast(x, z, y + 0.4, y + h, 1.6, CRANE);
  }
  for (const h of p.buildings.filter((q) => q.h > 0))
    shell(b, {
      deck: !!h.deck,
      rings: [h.ring, ...h.yards],
      y: h.y,
      h: h.h,
      floors: h.floors,
      now: p.status === 'under_construction' ? { share: h.progress, at: p.progress } : null,
    });
  return b.geometry();
}

/** A jib 1 m long in x per metre of reach (scaled to its reach), its counter-jib, cab and top. */
export function jibShape(): THREE.BufferGeometry {
  const b = new SiteBuilder(0, 0, 0);
  const L = 40;
  for (const [y, w] of [
    [0.2, 0.6],
    [0.2, -0.6],
    [1.5, 0],
  ] as const)
    b.box(L / 2 - 6, w, 0, L / 2 + 6, 0.09, y, y + 0.18, CRANE);
  for (let x = -10; x < L - 2; x += 2)
    for (const s of [-0.6, 0.6])
      b.quad(
        [x, 0.25, s],
        [x, 0.4, s],
        [x + 1, 1.6, 0],
        [x + 1, 1.45, 0],
        [0, 0, Math.sign(s)],
        CRANE,
        0,
        SITE,
      );
  b.box(-10, 0, 0, 1.4, 0.8, -1.4, 0.4, CONCRETE);
  b.box(0.2, 1.2, 0, 0.8, 0.6, -1.6, 0.3, BOXES[1]!);
  b.box(0, 0, 0, 0.3, 0.3, 0, 5.2, CRANE);
  // ties from the top to both arms
  for (const x of [L * 0.62, -9])
    b.quad([0, 5.1, 0.03], [0, 5.2, 0.03], [x, 1.75, 0.03], [x, 1.65, 0.03], [0, 0, 1], CRANE, 0, SITE);
  // the rope with its hook
  b.box(L * 0.55, 0, 0, 0.04, 0.04, -9, 0.3, FOOT);
  b.box(L * 0.55, 0, 0, 0.3, 0.3, -9.6, -9, CRANE);
  return b.geometry();
}
export const JIB_M = 40;

const DECK_M = 0.9;
const PARAPET_H = 1.1;

/** The decks over the tracks, columns first; they stay when the site goes. Null when the project has none. */
export function deckShape(
  p: Project,
  origin: readonly [number, number, number],
): THREE.BufferGeometry | null {
  const b = new SiteBuilder(...origin);
  for (const { ring, deck } of p.buildings) {
    if (!deck) continue;
    const n = ring.length / 2;
    const pts = Array.from({ length: n }, (_, i) => new THREE.Vector2(ring[2 * i]!, ring[2 * i + 1]!));
    const under = deck.y - DECK_M;
    for (const [x, y, z] of deck.columns) b.box(x, z, 0, 0.35, 0.35, y - DEEP, under + 0.05, COLUMN, 0);
    b.slab([ring], THREE.ShapeUtils.triangulateShape(pts, []), under, deck.y, 0.12);
    for (let i = 0; i < n; i++) {
      const [ax, az] = [ring[2 * i]!, ring[2 * i + 1]!];
      const [dx, dz] = [ring[(2 * i + 2) % (2 * n)]! - ax, ring[(2 * i + 3) % (2 * n)]! - az];
      const l = Math.hypot(dx, dz);
      b.box(
        ax + dx / 2,
        az + dz / 2,
        Math.atan2(dz, dx),
        l / 2,
        0.08,
        deck.y,
        deck.y + PARAPET_H,
        FENCE_B,
        0.24,
      );
    }
  }
  return b.pos.length ? b.geometry() : null;
}
