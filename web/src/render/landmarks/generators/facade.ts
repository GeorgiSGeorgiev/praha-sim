// Facade generator (part type `facade`): a composed front on a real wall line (snapped to the
// building outline by the pipeline, 0.15 m proud of it). From the data: a wall plane up to the main
// cornice, a window grid (storeys × bays, by window shape), the ground floor (rusticated bands, an
// arcade, a portal), a giant or storey order (pilasters, half columns, columns), string course and
// cornice, an attic with a balustrade and statues, central or end projections (risalits), a
// pediment and a gable (triangle, stepped, curved, volute). Fine pieces (window surrounds,
// balusters, rustication) go to the near band, which dissolves out with distance.
import { shade, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { CAP_LIFT, type Look } from './roofs';
import { clocks } from './clocks';
import { figures } from './adorn';
import { canopy } from './canopy';
import { balconies, bow } from './bow';
import { crown, knobs } from './crown';
import { pinnacles } from './pinnacles';
import { attic, gable, pediment } from './facade-crown';
import { paintTiers } from './tiers';
import { block, column, face, proudAt, pt, type Wall, outward } from './wall';

const SASH: Rgb = [0.5, 0.47, 0.4];
/** How far down the back of a standing front reaches (m): well under the edge of the roof behind it. */
const BACK_M = 14;

function risalits(g: Geom, p: LandmarkPart, w: Wall, y0: number, top: number, look: Look): void {
  const r = p.risalit;
  if (!r) return;
  const hw = (r.w ?? w.L / 4) / 2;
  const d = r.protrude ?? 0.8;
  const y1 = r.top !== undefined ? y0 - (p.base ?? 0) + r.top : top;
  const at = r.at ?? 'centre';
  const spans: [number, number][] = [];
  if (at === 'centre' || at === 'both') spans.push([w.L / 2 - hw, w.L / 2 + hw]);
  if (at === 'ends' || at === 'both') spans.push([0, 2 * hw], [w.L - 2 * hw, w.L]);
  for (const [s0, s1] of spans) block(g, w, Math.max(0, s0), Math.min(w.L, s1), d, y0, y1, look.wall);
}

function windows(
  G: LandmarkGeoms,
  p: LandmarkPart,
  w: Wall,
  y0: number,
  top: number,
  look: Look,
  gfH: number,
): void {
  const storeys = Math.max(1, p.storeys ?? Math.round((top - y0) / 4.2));
  const bays = Math.max(1, p.bays ?? Math.round(w.L / 3.6));
  const bay = w.L / bays;
  const shape = p.window ?? 'rect';
  const upperH = (top - y0 - gfH) / Math.max(storeys - 1, 1);
  for (let k = 0; k < storeys; k++) {
    if (k === 0 && p.ground !== 'plain' && storeys > 1) continue; // the ground floor has its own treatment
    const sy = k === 0 ? y0 : y0 + gfH + (k - 1) * upperH;
    const sh = k === 0 ? gfH : upperH;
    const ww = Math.min(0.42 * bay, 1.8);
    const wh = Math.min(0.58 * sh, 3.2);
    const arch =
      shape === 'arched' || shape === 'round'
        ? ww / 2
        : shape === 'segmental'
          ? ww * 0.2
          : shape === 'lancet'
            ? ww * 0.9
            : 0;
    const wy0 = sy + 0.25 * sh;
    const wy1 = wy0 + wh - arch;
    for (let i = 0; i < bays; i++) {
      const s = bay * (i + 0.5);
      const o = proudAt(p, w, s) + 0.04;
      face(G.main, w, s - ww / 2, s + ww / 2, o, wy0, wy1, look.dark, arch);
      // surround and sill (near band)
      face(
        G.near,
        w,
        s - ww / 2 - 0.15,
        s + ww / 2 + 0.15,
        o - 0.01,
        wy0 - 0.15,
        wy1 + 0.15,
        look.trim,
        arch,
      );
      face(G.near, w, s - ww / 2 - 0.25, s + ww / 2 + 0.25, o + 0.02, wy0 - 0.22, wy0 - 0.08, look.trim);
      // the sash: an upright and a transom
      face(G.near, w, s - 0.05, s + 0.05, o + 0.05, wy0, wy1 + arch * 0.95, SASH);
      face(
        G.near,
        w,
        s - ww / 2,
        s + ww / 2,
        o + 0.05,
        wy0 + 0.62 * (wy1 - wy0),
        wy0 + 0.62 * (wy1 - wy0) + 0.09,
        SASH,
      );
    }
  }
}

function groundFloor(G: LandmarkGeoms, p: LandmarkPart, w: Wall, y0: number, gfH: number, look: Look): void {
  const bays = Math.max(1, p.bays ?? Math.round(w.L / 3.6));
  const bay = w.L / bays;
  const g = G.main;
  switch (p.ground) {
    case 'rusticated':
      for (let y = y0 + 0.55; y < y0 + gfH - 0.2; y += 0.55)
        face(G.near, w, 0, w.L, 0.03, y - 0.05, y, shade(look.wall, 0.78));
      break;
    case 'arcade':
      for (let i = 0; i < bays; i++) {
        const s = bay * (i + 0.5);
        const half = 0.36 * bay;
        face(g, w, s - half, s + half, proudAt(p, w, s) + 0.04, y0, y0 + gfH - half - 0.4, look.dark, half);
      }
      return;
    case 'portal': {
      const s = w.L / 2;
      const half = Math.min(1.6, 0.4 * bay);
      face(g, w, s - half, s + half, proudAt(p, w, s) + 0.05, y0, y0 + 0.75 * gfH - half, look.dark, half);
      face(
        G.near,
        w,
        s - half - 0.4,
        s + half + 0.4,
        proudAt(p, w, s) + 0.03,
        y0,
        y0 + 0.75 * gfH + 0.4,
        look.trim,
      );
      break;
    }
    case 'shopfront':
      for (let i = 0; i < bays; i++) {
        const s = bay * (i + 0.5);
        face(
          g,
          w,
          s - 0.4 * bay,
          s + 0.4 * bay,
          proudAt(p, w, s) + 0.04,
          y0 + 0.3,
          y0 + 0.78 * gfH,
          [0.05, 0.07, 0.09],
        );
      }
      break;
    default:
      return;
  }
  // windows of a rusticated or portal ground floor, between the doors
  if (p.ground === 'rusticated' || p.ground === 'portal')
    for (let i = 0; i < bays; i++) {
      const s = bay * (i + 0.5);
      if (p.ground === 'portal' && Math.abs(s - w.L / 2) < bay * 0.6) continue;
      const ww = Math.min(0.4 * bay, 1.6);
      face(
        g,
        w,
        s - ww / 2,
        s + ww / 2,
        proudAt(p, w, s) + 0.05,
        y0 + 0.3 * gfH,
        y0 + 0.75 * gfH,
        look.dark,
        ww * 0.2,
      );
    }
}

function order(
  G: LandmarkGeoms,
  p: LandmarkPart,
  w: Wall,
  y0: number,
  top: number,
  gfH: number,
  look: Look,
): void {
  const o = p.order;
  if (!o || !o.count) return;
  const base = y0 - (p.base ?? 0);
  const from = o.from !== undefined ? base + o.from : p.ground === 'plain' ? y0 : y0 + gfH;
  const to = o.to !== undefined ? base + o.to : top - 0.6;
  const n = Math.max(1, Math.round(o.count));
  const span = p.risalit && n <= 8 ? (p.risalit.w ?? w.L / 4) : w.L; // a short row sits on the centre projection
  const s0 = (w.L - span) / 2 + 0.6;
  const s1 = (w.L + span) / 2 - 0.6;
  const r = o.kind === 'pilaster' ? 0.4 : Math.min(0.55, 0.045 * (to - from));
  for (let i = 0; i < n; i++) {
    const s = n === 1 ? w.L / 2 : s0 + ((s1 - s0) * i) / (n - 1);
    const d = proudAt(p, w, s);
    if (o.kind === 'column' || o.kind === 'half_column') {
      const ww: Wall = {
        ...w,
        ax: w.ax + w.nx * (d - (o.kind === 'half_column' ? r : 0)),
        az: w.az + w.nz * (d - (o.kind === 'half_column' ? r : 0)),
      };
      column(G.main, ww, s, r, from, to, look.trim);
    } else block(G.main, w, s - r, s + r, d + 0.25, from, to, look.trim);
    block(G.near, w, s - r * 1.35, s + r * 1.35, d + 0.4, to - 0.45, to, look.trim); // capital
    block(G.near, w, s - r * 1.3, s + r * 1.3, d + 0.35, from, from + 0.4, look.trim); // base
  }
}

export function facade(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  if (p.x0 === undefined || p.z0 === undefined || p.x1 === undefined || p.z1 === undefined) return;
  const L = Math.hypot(p.x1 - p.x0, p.z1 - p.z0);
  if (L < 1) return;
  const w: Wall = {
    ax: p.x0,
    az: p.z0,
    ux: (p.x1 - p.x0) / L,
    uz: (p.z1 - p.z0) / L,
    nx: p.nx ?? 0,
    nz: p.nz ?? 1,
    L,
  };
  outward(G, w, () => front(G, lm, p, w, look));
}

/** A front that stands above the roof behind it has a back and ends there too: a bare plane showed its
 * inside from the yard (Schwarzenberg Palace, St Ludmila, Loreta). Its sides stay just inside the walls beside. */
function backing(g: Geom, p: LandmarkPart, w: Wall, y0: number, top: number, look: Look): void {
  const c = p.cap ?? (p.gable ? 0.6 - proudAt(p, w, w.L / 2) : 0);
  if (c <= 0) return;
  const from = Math.max(y0, top - BACK_M);
  const [l, r] = [0.05, w.L - 0.05];
  g.quad(pt(w, r, -c, from), pt(w, l, -c, from), pt(w, l, -c, top), pt(w, r, -c, top), look.wall);
  if (p.cap) return; // its top and sides are drawn below
  g.quad(pt(w, l, 0, top), pt(w, r, 0, top), pt(w, r, -c, top), pt(w, l, -c, top), look.trim);
  g.quad(pt(w, l, -c, from), pt(w, l, 0, from), pt(w, l, 0, top), pt(w, l, -c, top), look.wall);
  g.quad(pt(w, r, 0, from), pt(w, r, -c, from), pt(w, r, -c, top), pt(w, r, 0, top), look.wall);
}

function front(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, w: Wall, look: Look): void {
  const L = w.L;
  const g = G.main;
  const y0 = p.y0;
  const top = y0 - (p.base ?? 0) + (p.eave ?? Math.max(8, (lm.height ?? 16) * 0.7));
  const storeys = Math.max(1, p.storeys ?? Math.round((top - y0) / 4.2));
  const gfH = storeys > 1 ? Math.min(5.5, 1.2 * ((top - y0) / storeys)) : top - y0;
  face(g, w, 0, L, 0, y0, top, look.wall); // the wall plane
  if (p.tiers) {
    // composed front: the tiers carry windows, orders and cornices themselves
    paintTiers(G, w, y0 - (p.base ?? 0), p.tiers, look);
    if (p.extra)
      clocks(
        g,
        { x: pt(w, L / 2, 0, 0).x, z: pt(w, L / 2, 0, 0).z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx },
        { ...p, d: 0 },
        lm,
      );
    const over = attic(G, p, w, top + 2 * CAP_LIFT, look);
    pediment(g, p, w, over, look);
    gable(G, p, w, over, look);
    bow(G, p, w, y0, look);
    balconies(G, p, w, y0, look);
    crown(G, p, w, top, look);
    knobs(G, p, w, top, look);
    pinnacles(G, p, w, y0, look);
    canopy(G, p, w, y0);
    figures(G, p, w, y0 - (p.base ?? 0), look);
    backing(g, p, w, y0, top, look);
    // a flat top reaching back from a front that stands above a sloping roof edge
    if (p.cap) {
      const c = p.cap;
      g.quad(pt(w, 0, 0, top), pt(w, L, 0, top), pt(w, L, -c, top), pt(w, 0, -c, top), look.roof);
      g.quad(pt(w, 0, -c, y0), pt(w, 0, 0, y0), pt(w, 0, 0, top), pt(w, 0, -c, top), look.wall);
      g.quad(pt(w, L, 0, y0), pt(w, L, -c, y0), pt(w, L, -c, top), pt(w, L, 0, top), look.wall);
    }
    return;
  }
  risalits(g, p, w, y0, top, look);
  groundFloor(G, p, w, y0, gfH, look);
  windows(G, p, w, y0, top, look, gfH);
  order(G, p, w, y0, top, gfH, look);
  if (storeys > 1) block(G.near, w, 0, L, 0.25, y0 + gfH - 0.3, y0 + gfH, look.trim); // string course
  block(g, w, 0, L, 0.7, top - 0.6, top + CAP_LIFT, look.trim); // main cornice (above risalit tops)
  const over = attic(G, p, w, top + 2 * CAP_LIFT, look);
  pediment(g, p, w, over, look);
  gable(G, p, w, over, look);
}
