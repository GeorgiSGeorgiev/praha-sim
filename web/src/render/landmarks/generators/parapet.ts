// Parapet generator (part type `parapet`, Charles Bridge): the stone body of an arched bridge under
// its deck — piers with pointed cutwaters, spandrel walls and arch soffits between them — and the
// statue groups standing on the parapets, each on its own pedestal, facing the walkway.
// The deck and its parapet walls are drawn with every bridge (render/worker/ribbon-details.ts).
// Statue positions come from OSM and the piers stand under the statue pairs (the groups stand on
// the pier heads); the figures are our own stylised groups, never reproductions of the sculptures.
import { rgb, shade, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { CAP_LIFT, type Look } from './roofs';
import { statueFigure } from './statue';

const PEDESTAL_ALONG = 1.9;
const PEDESTAL_ACROSS = 1.5;
const DECK_DEPTH = 1.2; // the deck's own side walls (ribbon-details) reach this far down
const SPRING_M = 8.5; // arch springing below the deck top
const CROWN_M = 2.0; // arch crown below the deck top
const PIER_FOOT_M = 16; // piers reach below the water surface
const PIER_ALONG = 7; // pier thickness along the bridge
const CUTWATER = 3.5; // the pointed cutwater beyond the deck edge
const PIER_JOIN_M = 14; // statues this close along the bridge stand on one pier
const STONE = rgb('#857b69', '#857b69'); // weathered sandstone of the bridge body
const FIGURES = rgb('#3f3b35', '#3f3b35'); // blackened sandstone of the statue groups

/** The deck centre line as a polyline [x, z, deck top, half width] (snapped to the drawn deck by
 * the pipeline, so piers and arches follow the bridge's real bend), by arc length s. */
class Line {
  readonly cum: number[] = [0];
  readonly L: number;
  constructor(readonly pts: number[][]) {
    for (let i = 1; i < pts.length; i++)
      this.cum.push(
        this.cum[i - 1]! + Math.hypot(pts[i]![0]! - pts[i - 1]![0]!, pts[i]![1]! - pts[i - 1]![1]!),
      );
    this.L = this.cum[this.cum.length - 1]!;
  }

  /** Segment index and fraction at arc length s (clamped; extended straight beyond the ends). */
  private seg(s: number): [number, number] {
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i]! < s) i++;
    const a = this.cum[i - 1]!;
    return [i, (s - a) / Math.max(this.cum[i]! - a, 1e-6)];
  }

  frame(s: number): { x: number; z: number; ux: number; uz: number } {
    const [i, t] = this.seg(s);
    const a = this.pts[i - 1]!;
    const b = this.pts[i]!;
    const dx = b[0]! - a[0]!;
    const dz = b[1]! - a[1]!;
    const d = Math.hypot(dx, dz) || 1;
    return { x: a[0]! + dx * t, z: a[1]! + dz * t, ux: dx / d, uz: dz / d };
  }

  /** Arc length of the path point nearest to (x, z). */
  project(x: number, z: number): number {
    let best = 0;
    let bd = Infinity;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1]!;
      const b = this.pts[i]!;
      const dx = b[0]! - a[0]!;
      const dz = b[1]! - a[1]!;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.min(Math.max(((x - a[0]!) * dx + (z - a[1]!) * dz) / l2, 0), 1);
      const d = Math.hypot(a[0]! + dx * t - x, a[1]! + dz * t - z);
      if (d < bd) {
        bd = d;
        best = this.cum[i - 1]! + t * Math.sqrt(l2);
      }
    }
    return best;
  }
}

const at = (l: Line, s: number, o: number, y: number) => {
  const f = l.frame(s);
  return { x: f.x - o * f.uz, y, z: f.z + o * f.ux };
};

/** Pier positions along the deck (from the statue pairs) with the deck height there. */
function piers(l: Line, statues: NonNullable<LandmarkPart['statues']>): { s: number; y: number }[] {
  const pts = statues.map(([x, z, , , y]) => ({ s: l.project(x, z), y })).sort((a, b) => a.s - b.s);
  const out: { s: number; y: number; n: number }[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && p.s - last.s / last.n < PIER_JOIN_M) {
      last.s += p.s;
      last.y += p.y;
      last.n += 1;
    } else out.push({ s: p.s, y: p.y, n: 1 });
  }
  return out.map((p) => ({ s: p.s / p.n, y: p.y / p.n })).filter((p) => p.s > 8 && p.s < l.L - 8);
}

/** Deck height at s, linear between the piers (and flat beyond the outer ones). */
function deckY(ps: { s: number; y: number }[], s: number): number {
  if (s <= ps[0]!.s) return ps[0]!.y;
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1]!;
    const b = ps[i]!;
    if (s <= b.s) return a.y + ((b.y - a.y) * (s - a.s)) / Math.max(b.s - a.s, 1e-6);
  }
  return ps[ps.length - 1]!.y;
}

function pier(g: Geom, l: Line, s: number, y: number, half: number, c: Rgb): void {
  const top = y - DECK_DEPTH;
  const foot = y - PIER_FOOT_M;
  const a = PIER_ALONG / 2;
  // body across the deck and the two cutwaters, as one outline (counter-clockwise from above)
  const ring: [number, number][] = [
    [-a, -half],
    [a, -half],
    [0, -half - CUTWATER],
  ];
  const ring2: [number, number][] = [
    [a, half],
    [-a, half],
    [0, half + CUTWATER],
  ];
  // the four side faces of the body
  const corners: [number, number][] = [
    [-a, -half],
    [a, -half],
    [a, half],
    [-a, half],
  ];
  for (let i = 0; i < 4; i++) {
    // all four walls: the cutwaters cover only part of the long sides (they rise 2 m less), and
    // without these the pier between two arches showed the river through it (user 2026-12-02)
    const [s0, o0] = corners[i]!;
    const [s1, o1] = corners[(i + 1) % 4]!;
    g.quad(
      at(l, s + s0, o0, foot),
      at(l, s + s1, o1, foot),
      at(l, s + s1, o1, top),
      at(l, s + s0, o0, top),
      c,
    );
  }
  for (const r of [ring, ring2]) {
    for (let i = 0; i < 3; i++) {
      const [s0, o0] = r[i]!;
      const [s1, o1] = r[(i + 1) % 3]!;
      if (i === 0) continue; // the inner edge lies on the body
      g.quad(
        at(l, s + s0, o0, foot),
        at(l, s + s1, o1, foot),
        at(l, s + s1, o1, top - 2),
        at(l, s + s0, o0, top - 2),
        c,
      );
    }
    // cutwater cap sloping up to the deck edge
    g.tri(
      at(l, s + r[0]![0], r[0]![1], top - 2),
      at(l, s + r[1]![0], r[1]![1], top - 2),
      at(l, s + r[2]![0], r[2]![1], top - 2),
      shade(c, 1.05),
    );
  }
}

/** Spandrel walls on both faces and the arch soffit between two pier faces s0 < s1. */
function arch(
  g: Geom,
  l: Line,
  ps: { s: number; y: number }[],
  s0: number,
  s1: number,
  half: number,
  c: Rgb,
): void {
  const n = 12;
  const ya = (s: number, t: number) => {
    const y = deckY(ps, s);
    return y - SPRING_M + (SPRING_M - CROWN_M) * Math.sin(Math.PI * t);
  };
  for (let k = 0; k < n; k++) {
    const t0 = k / n;
    const t1 = (k + 1) / n;
    const a = s0 + (s1 - s0) * t0;
    const b = s0 + (s1 - s0) * t1;
    const top0 = deckY(ps, a) - DECK_DEPTH;
    const top1 = deckY(ps, b) - DECK_DEPTH;
    const y0 = ya(a, t0);
    const y1 = ya(b, t1);
    for (const o of [-half, half])
      g.quad(at(l, a, o, y0), at(l, b, o, y1), at(l, b, o, top1), at(l, a, o, top0), c);
    g.quad(at(l, a, -half, y0), at(l, a, half, y0), at(l, b, half, y1), at(l, b, -half, y1), shade(c, 0.7)); // soffit
  }
}

export function parapet(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const list = p.statues ?? [];
  const ped = p.pedestalH ?? 2;
  const fig = p.statueH ?? 3.5;
  const top = p.parapetH ?? 1;
  const figures: Look = { ...look, roof: FIGURES, trim: FIGURES };
  for (const [x, z, nx, nz, y] of list) {
    // frame facing the walkway: front = (nx, nz), right = front turned clockwise
    const f = { x, z, fx: nx, fz: nz, rx: -nz, rz: nx };
    const y0 = y + top - 0.2;
    G.main.box(f, PEDESTAL_ALONG, PEDESTAL_ACROSS, y - 0.3, y0 + ped, look.wall);
    G.main.box(
      f,
      PEDESTAL_ALONG * 1.1,
      PEDESTAL_ACROSS * 1.1,
      y0 + ped - 0.25,
      y0 + ped + CAP_LIFT,
      shade(look.wall, 1.1),
    );
    // the group stands within the pedestal's cap (half its smaller side, less a hand's width)
    const spread = Math.min(PEDESTAL_ALONG, PEDESTAL_ACROSS) * 0.55 - 0.1;
    statueFigure(G.main, f, 'group', y0 + ped + CAP_LIFT, fig, figures, spread);
  }
  // the arched stone body under the deck, when the record gives the deck line
  if (p.x0 === undefined || p.z0 === undefined || p.x1 === undefined || p.z1 === undefined || !list.length)
    return;
  const y = list[0]![4];
  const l = new Line(
    p.path?.length
      ? p.path
      : [
          [p.x0, p.z0, y, (p.w ?? 9.5) / 2],
          [p.x1, p.z1, y, (p.w ?? 9.5) / 2],
        ],
  );
  const L = l.L;
  if (L < 20) return;
  const ps = piers(l, list);
  if (!ps.length) return;
  const halves = l.pts.map((q) => q[3] ?? 4.75);
  const half = halves.reduce((a, b) => a + b, 0) / halves.length + 0.05;
  const faces = [0, ...ps.flatMap((q) => [q.s - PIER_ALONG / 2, q.s + PIER_ALONG / 2]), L];
  for (const q of ps) pier(G.main, l, q.s, q.y, half, STONE);
  for (let i = 0; i + 1 < faces.length; i += 2) arch(G.main, l, ps, faces[i]!, faces[i + 1]!, half, STONE);
  void lm;
}
