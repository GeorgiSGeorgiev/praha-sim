// Composed walls: a front as a stack of tiers (heights above the landmark's ground), each with its bays
// of openings, an order of pilasters or columns, rustication, a cornice. Used by the facade generator on
// real wall lines and by the tower generator on every side of a tower or drum. The compositions are read
// off how the building looks (counts, proportions, colours; estimates) and drawn with our own plain
// shapes; no ornament or sculpture is copied. Openings lie a few centimetres in front of the wall with
// a surround; what is small goes to the near band and dissolves with distance.
import { rgb, shade, type Rgb } from '../geom';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { corbels, ribbon } from './friezes';
import { buttress, flyer, niche, pointed, portal, rose } from './gothic';
import { block, column, face, pt, type Wall, outward } from './wall';

/** One tier of a composed wall (landmarks.json `tiers`, curated `tiers`; docs/landmark-models.md). */
export interface Tier {
  from: number;
  to: number;
  kind?: string;
  bays?: number;
  /** Opening width and height, and its sill above the tier's foot (m). */
  w?: number;
  h?: number;
  sill?: number;
  wall?: string;
  frame?: string;
  glass?: string;
  /** pilaster | column | paired | none, between the bays. */
  order?: string;
  /** Half width of the order's shafts (m). */
  shaft?: number;
  rust?: boolean;
  /** Depth of the cornice at the tier's top (m). */
  cornice?: number;
  /** Only this span of the wall (0 … 1). */
  span?: [number, number];
  /** The tier stands this far in front of the wall. */
  proud?: number;
  /** Panes across and up. */
  panes?: [number, number];
  balustrade?: boolean;
  statues?: number;
  hood?: string;
  /** On a tower or drum: only every n-th side has the openings, the sides between them the statues. */
  every?: number;
  /** Pinnacles this high (m) on the buttresses (`order: buttress`) or on the flying buttresses' piers. */
  pin?: number;
  /** Flying buttresses at the bay edges, reaching this far (m) out from the wall. */
  flyers?: number;
}

export const GLASS: Rgb = [0.05, 0.068, 0.085];
export const GOLD: Rgb = [0.74, 0.47, 0.09];
const BRONZE: Rgb = [0.07, 0.1, 0.075];

/** Openings: arched tops as a share of their width. */
const RISE: Record<string, number> = {
  arch: 0.5,
  louvre: 0.5,
  loggia: 0.5,
  blind: 0.5,
  lunette: 0.5,
  segment: 0.18,
  lancet: 0.95,
};

function opening(
  G: LandmarkGeoms,
  w: Wall,
  t: Tier,
  s: number,
  o: number,
  y0: number,
  look: Look,
  wall: Rgb,
): void {
  const kind = t.kind ?? 'rect';
  const ow = t.w ?? 1.4;
  const y = y0 + t.from + (t.sill ?? 0);
  const frame = t.frame ? rgb(t.frame, '#ffffff') : look.trim;
  const glass = t.glass ? rgb(t.glass, '#22303a') : GLASS;
  const rise = (RISE[kind] ?? 0) * ow;
  const oh = Math.max(t.h ?? 2, rise);
  const yt = y + oh - rise;
  const a = s - ow / 2;
  const b = s + ow / 2;
  if (kind === 'round') {
    const r = ow / 2;
    disc(G, w, s, o + 0.05, y + r, r * 1.25, frame);
    disc(G, w, s, o + 0.1, y + r, r, glass);
    return;
  }
  if (kind === 'rose') return rose(G, w, s, o, y + ow / 2, ow / 2, look, glass);
  if (kind === 'portal') return portal(G, w, s, o, y, ow, oh, look, wall);
  if (kind === 'round-portal')
    return portal(G, w, s, o, y, ow, oh, look, wall, true, t.glass ? glass : undefined);
  if (kind === 'niche') return niche(G, w, s, o, y, ow, oh, look, wall);
  const sharp = kind === 'lancet';
  const m = Math.min(0.28, 0.16 * ow);
  // the surround, its sill and its key stone or hood
  face(G.main, w, a - m, b + m, o + 0.05, y - (kind === 'loggia' ? 0 : 0.1), yt, frame);
  if (rise > 0) fan(G, w, s, o + 0.05, yt, ow / 2 + m, rise * (1 + (2 * m) / ow), frame, false, sharp);
  else face(G.main, w, a - m, b + m, o + 0.05, yt, yt + m, frame);
  if (kind !== 'loggia') block(G.near, w, a - m * 1.6, b + m * 1.6, o + 0.22, y - 0.28, y - 0.1, frame);
  if (t.hood) {
    const hy = y + oh + m + 0.12;
    block(G.near, w, a - m * 2, b + m * 2, o + 0.35, hy, hy + 0.18, frame);
    if (t.hood === 'triangle') {
      const p = (u: number, v: number) => pt(w, u, o + 0.28, v);
      G.near.tri(p(a - m * 2, hy + 0.18), p(b + m * 2, hy + 0.18), p(s, hy + 0.18 + ow * 0.32), frame);
    } else if (t.hood === 'segment')
      fan(G, w, s, o + 0.28, hy + 0.18, ow / 2 + m * 2, ow * 0.26, frame, true);
  }
  if (kind === 'blind') {
    // a shallow niche: a darker field, no glass
    face(G.main, w, a, b, o + 0.09, y, yt, shade(wall, 0.72));
    fan(G, w, s, o + 0.09, yt, ow / 2, rise, shade(wall, 0.72));
    return;
  }
  if (kind === 'loggia') {
    // an open hall seen through the arch: its painted back wall in the shade of the vault
    const back = shade(glass, 0.6);
    face(G.main, w, a, b, o + 0.09, y, yt, back);
    fan(G, w, s, o + 0.09, yt, ow / 2, rise, shade(glass, 0.34));
    face(G.main, w, a, b, o + 0.13, yt - oh * 0.1, yt, shade(glass, 0.42));
    face(G.main, w, a, a + ow * 0.1, o + 0.15, y, yt, shade(glass, 0.36));
    face(G.near, w, s - ow * 0.17, s + ow * 0.17, o + 0.17, y, y + oh * 0.42, shade(glass, 0.26)); // a door
    fan(G, w, s, o + 0.17, y + oh * 0.42, ow * 0.17, ow * 0.17, shade(glass, 0.26), true);
    return;
  }
  face(G.main, w, a, b, o + 0.1, y, yt, glass);
  if (rise > 0) fan(G, w, s, o + 0.1, yt, ow / 2, rise, glass, false, sharp);
  if (kind === 'louvre') {
    for (let k = 0.35; k < yt - y; k += 0.45)
      face(G.near, w, a, b, o + 0.17, y + k, y + k + 0.16, [0.17, 0.13, 0.09]);
    return;
  }
  const [px, py] = t.panes ?? [ow > 1.1 ? 2 : 1, Math.max(2, Math.round(oh / 1.1))];
  const bar = ow > 8 ? 0.28 : Math.min(0.09, ow * 0.05);
  const bars = t.glass ? shade(frame, 0.9) : ([0.5, 0.47, 0.4] as Rgb);
  for (let k = 1; k < px; k++) {
    const u = a + (ow * k) / px;
    const up =
      rise > 0
        ? rise * (sharp ? pointed((u - s) / (ow / 2)) : Math.sqrt(Math.max(0, 1 - ((u - s) / (ow / 2)) ** 2)))
        : 0;
    face(G.near, w, u - bar / 2, u + bar / 2, o + 0.14, y, yt + up, bars);
  }
  for (let k = 1; k < py; k++) {
    const v = y + ((yt - y) * k) / py;
    face(G.near, w, a, b, o + 0.14, v - bar / 2, v + bar / 2, bars);
  }
  if (rise > 0) face(G.near, w, a, b, o + 0.14, yt - bar / 2, yt + bar / 2, bars);
}

/** Half an ellipse standing on y: the head of an arch (more segments when large). */
export function fan(
  G: LandmarkGeoms,
  w: Wall,
  s: number,
  o: number,
  y: number,
  r: number,
  rise: number,
  c: Rgb,
  near = false,
  sharp = false,
): void {
  const g = near ? G.near : G.main;
  const up = (a: number): number => rise * (sharp ? pointed(Math.cos(a)) : Math.sin(a));
  const n = r > 4 ? 24 : r > 1 ? 10 : 6;
  for (let i = 0; i < n; i++) {
    const a0 = (Math.PI * i) / n;
    const a1 = (Math.PI * (i + 1)) / n;
    g.tri(
      pt(w, s, o, y),
      pt(w, s + r * Math.cos(a0), o, y + up(a0)),
      pt(w, s + r * Math.cos(a1), o, y + up(a1)),
      c,
    );
  }
}

export function disc(G: LandmarkGeoms, w: Wall, s: number, o: number, y: number, r: number, c: Rgb): void {
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a0 = (2 * Math.PI * i) / n;
    const a1 = (2 * Math.PI * (i + 1)) / n;
    G.main.tri(
      pt(w, s, o, y),
      pt(w, s + r * Math.cos(a0), o, y + r * Math.sin(a0)),
      pt(w, s + r * Math.cos(a1), o, y + r * Math.sin(a1)),
      c,
    );
  }
}

/** A clock: a dark or white dial with gilt rim, hour marks and hands (ten past ten). */
export function clockFace(
  G: LandmarkGeoms,
  w: Wall,
  s: number,
  o: number,
  y: number,
  r: number,
  dark: boolean,
): void {
  disc(G, w, s, o, y, r, GOLD);
  disc(G, w, s, o + 0.05, y, r * 0.9, dark ? [0.012, 0.014, 0.03] : [0.75, 0.73, 0.66]);
  dial(G, w, s, o + 0.1, y, r, dark ? GOLD : [0.02, 0.02, 0.02]);
}

/** Hour marks and hands. */
function dial(G: LandmarkGeoms, w: Wall, s: number, o: number, y: number, r: number, c: Rgb): void {
  const ray = (a: number, r0: number, r1: number, b: number): void => {
    const [u, v] = [Math.sin(a), Math.cos(a)];
    const p = (rr: number, q: number) => pt(w, s + u * rr + v * q, o, y + v * rr - u * q);
    G.near.quad(p(r0, b), p(r0, -b), p(r1, -b), p(r1, b), c);
  };
  for (let k = 0; k < 12; k++) ray((k * Math.PI) / 6, r * 0.68, r * 0.84, r * 0.035);
  ray(-Math.PI / 3 + 0.08, 0, r * 0.5, r * 0.05);
  ray(Math.PI / 3, 0, r * 0.76, r * 0.035);
}

/** Rows of small light stones set in a dark brick wall (Plečnik's church), every other row shifted. */
function studs(
  G: LandmarkGeoms,
  w: Wall,
  t: Tier,
  s0: number,
  s1: number,
  lo: number,
  hi: number,
  o: number,
  c: Rgb,
): void {
  const [sw, sh] = [t.w ?? 0.16, t.h ?? 0.4];
  const n = Math.max(1, Math.round((s1 - s0) / 1.3));
  const rows = Math.max(1, Math.round((hi - lo) / 1.05));
  const step = (s1 - s0) / n;
  for (let r = 0; r < rows; r++)
    for (let i = 0; i < n; i++) {
      const s = s0 + step * (i + (r % 2 ? 0.75 : 0.25));
      const y = lo + ((hi - lo) * (r + 0.5)) / rows;
      face(G.near, w, s - sw / 2, s + sw / 2, o + 0.09, y - sh / 2, y + sh / 2, c);
    }
}

function shafts(
  G: LandmarkGeoms,
  w: Wall,
  t: Tier,
  edges: number[],
  o: number,
  y0: number,
  look: Look,
): void {
  const r = t.shaft ?? 0.35;
  const base = y0 + t.from;
  const top = y0 + t.to - (t.cornice ? 0.55 : 0);
  if (t.order === 'buttress') {
    const wall = t.wall ? rgb(t.wall, '#c9bfa8') : look.wall;
    for (const s of edges)
      buttress(
        G.main,
        w,
        Math.min(Math.max(s, r), w.L - r),
        r,
        o,
        base,
        y0 + t.to,
        t.pin ?? 0,
        wall,
        look.trim,
      );
    return;
  }
  const spots = t.order === 'paired' ? edges.flatMap((s) => [s - r * 1.5, s + r * 1.5]) : edges;
  for (const s0 of spots) {
    const s = Math.min(Math.max(s0, r * 1.2), w.L - r * 1.2);
    const c = look.trim;
    if (t.order === 'pilaster') block(G.main, w, s - r, s + r, o + 0.22, base, top, c);
    else {
      const ww: Wall = { ...w, ax: w.ax + w.nx * o, az: w.az + w.nz * o };
      column(G.main, ww, s, r, base + 0.3, top - 0.35, c);
    }
    const d = o + (t.order === 'pilaster' ? 0.32 : 2.3 * r);
    block(G.main, w, s - r * 1.3, s + r * 1.3, d, top - 0.4, top, c);
    block(G.near, w, s - r * 1.3, s + r * 1.3, d, base, base + 0.32, c);
  }
}

/** Every tier of a composed wall; `y0` is the landmark's ground. */
export function paintTiers(G: LandmarkGeoms, w: Wall, y0: number, tiers: readonly Tier[], look: Look): void {
  outward(G, w, () => paint(G, w, y0, tiers, look));
}

function paint(G: LandmarkGeoms, w: Wall, y0: number, tiers: readonly Tier[], look: Look): void {
  for (const t of tiers) {
    const [f0, f1] = t.span ?? [0, 1];
    const s0 = w.L * f0;
    const s1 = w.L * f1;
    const o = t.proud ?? 0;
    const lo = y0 + t.from;
    const hi = y0 + t.to;
    const wall = t.wall ? rgb(t.wall, '#c9bfa8') : look.wall;
    if (o > 0.05) block(G.main, w, s0, s1, o, lo, hi, wall);
    else if (t.wall) face(G.main, w, s0, s1, 0.025, lo, hi, wall);
    if (t.kind === 'clock' || t.kind === 'clock-dark') {
      const r = (t.w ?? 2) / 2;
      clockFace(G, w, (s0 + s1) / 2, o + 0.1, (lo + hi) / 2, r, t.kind === 'clock-dark');
      continue;
    }
    if (t.kind === 'clock-glass') {
      // a glazed clock: panes behind a light rim, marks and hands
      const [s, y, r] = [(s0 + s1) / 2, (lo + hi) / 2, (t.w ?? 6) / 2];
      disc(G, w, s, o + 0.06, y, r * 1.16, shade(look.dark, 0.8));
      disc(G, w, s, o + 0.1, y, r * 1.04, look.trim);
      disc(G, w, s, o + 0.14, y, r * 0.93, t.glass ? rgb(t.glass, '#5b6b78') : GLASS);
      dial(G, w, s, o + 0.18, y, r, look.trim);
      continue;
    }
    if (t.kind === 'corbel') {
      corbels(G, w, t, s0, s1, lo, hi, o, look);
      continue;
    }
    if (t.kind === 'studs') {
      studs(G, w, t, s0, s1, lo, hi, o, look.trim);
      continue;
    }
    if (t.kind === 'pediment') {
      // a gable field on a cornice, with raking mouldings
      const m = (s0 + s1) / 2;
      const d = o + 0.55;
      G.main.tri(pt(w, s0, o + 0.2, lo), pt(w, s1, o + 0.2, lo), pt(w, m, o + 0.2, hi), wall);
      for (const e of [s0, s1]) {
        G.main.quad(pt(w, e, o, lo), pt(w, e, d, lo), pt(w, m, d, hi), pt(w, m, o, hi), look.trim);
        G.main.quad(
          pt(w, e, d, lo),
          pt(w, m, d, hi),
          pt(w, m, d, hi - 0.6),
          pt(w, e, d, lo - 0.45),
          look.trim,
        );
        G.main.quad(
          pt(w, e, d, lo - 0.45),
          pt(w, m, d, hi - 0.6),
          pt(w, m, o, hi - 0.6),
          pt(w, e, o, lo - 0.45),
          shade(look.trim, 0.7),
        );
      }
      continue;
    }
    if (t.rust)
      for (let y = lo + 0.6; y < hi - 0.2; y += 0.6)
        face(G.near, w, s0, s1, o + 0.05, y - 0.05, y + 0.02, shade(wall, 0.66));
    const n = Math.max(1, Math.round(t.bays ?? 1));
    const bay = (s1 - s0) / n;
    if (t.kind === 'ribbon') ribbon(G, w, t, s0, s1, lo, hi, o, look);
    else if (t.kind !== 'none')
      for (let i = 0; i < n; i++) opening(G, w, t, s0 + bay * (i + 0.5), o, y0, look, wall);
    if (t.flyers)
      // between the bays; a wall of one short bay (the choir's polygon) has one at its corner
      for (let i = n > 1 ? 1 : 0; i < (n > 1 ? n : bay < 5.5 ? 1 : 0); i++)
        flyer(G.main, w, s0 + bay * i, t.flyers, lo, hi, t.pin ?? 5, wall, look.trim);
    if (t.order && t.order !== 'none') {
      const edges = Array.from({ length: n + 1 }, (_, i) => s0 + bay * i);
      shafts(G, w, t, edges, o, y0, look);
    }
    if (t.cornice) {
      block(G.main, w, s0, s1, o + t.cornice, hi - 0.32, hi, look.trim);
      block(G.main, w, s0, s1, o + t.cornice * 0.5, hi - 0.6, hi - 0.32, shade(look.trim, 0.9));
    }
    if (t.balustrade) {
      const h = 1.05;
      block(G.main, w, s0, s1, o + 0.3, hi + 0.02, hi + 0.2, look.trim);
      block(G.main, w, s0, s1, o + 0.3, hi + h - 0.18, hi + h, look.trim);
      for (let s = s0 + 0.3; s < s1 - 0.1; s += 0.5)
        block(G.near, w, s - 0.1, s + 0.1, o + 0.24, hi + 0.2, hi + h - 0.18, look.trim);
    }
    for (let i = 0; i < (t.statues ?? 0); i++) {
      const s = s0 + ((s1 - s0) * (i + 0.5)) / t.statues!;
      const y = hi + (t.balustrade ? 1.05 : 0);
      block(G.main, w, s - 0.45, s + 0.45, o + 0.6, hi, y + 0.15, look.trim);
      const c = pt(w, s, o + 0.3, 0);
      G.main.lathe(
        { x: c.x, z: c.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx },
        6,
        0.75,
        0.6,
        [
          [1, y + 0.15],
          [0.72, y + 1.2],
          [1.05, y + 1.65],
          [0.4, y + 1.85],
          [0.5, y + 2.1],
          [0, y + 2.35],
        ],
        look.trim,
      );
    }
  }
}

export { BRONZE };
