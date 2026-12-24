// Crown of a facade: the attic (a balustrade with statues), the pediment and the gable (triangle,
// stepped, curved, volute), above the main cornice.
import { rgb, shade, type Geom, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { statueFigure } from './statue';
import { raking } from './friezes';
import { block, face, proudAt, pt, type Wall } from './wall';

const SASH: Rgb = [0.5, 0.47, 0.4];

export function attic(G: LandmarkGeoms, p: LandmarkPart, w: Wall, top: number, look: Look): number {
  const a = p.attic;
  if (!a) return top;
  const h = a.h ?? 1.6;
  if (a.balustrade) {
    block(G.main, w, 0, w.L, 0.35, top, top + 0.25, look.trim); // plinth rail
    block(G.main, w, 0, w.L, 0.35, top + h - 0.22, top + h, look.trim); // hand rail
    for (let s = 0.4; s < w.L - 0.2; s += 0.45)
      block(G.near, w, s - 0.09, s + 0.09, 0.3, top + 0.25, top + h - 0.22, look.trim);
  } else block(G.main, w, 0, w.L, 0.1, top, top + h, look.wall);
  const k = Math.round(a.pedestals ?? 0);
  for (let i = 0; i <= k && k > 0; i++) {
    const s = 0.45 + ((w.L - 0.9) * i) / k;
    block(G.main, w, s - 0.45, s + 0.45, 0.5, top, top + h + 0.12, look.trim);
  }
  const n = Math.round(a.statues ?? 0);
  for (let i = 0; i < n; i++) {
    const s = (w.L * (i + 0.5)) / n;
    const at = pt(w, s, 0.2, top + h);
    const f = { x: at.x, z: at.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
    statueFigure(G.near, f, 'standing', top + h, 2.2, look);
  }
  return top + h;
}

/** Outline points (s offset from the centre, height above the base) of a gable of width gw, height gh. */
export function gableOutline(shape: string, gw: number, gh: number, steps: number): [number, number][] {
  const h = gw / 2;
  if (shape === 'stepped') {
    const n = Math.max(2, steps || 4);
    const out: [number, number][] = [[-h, 0]];
    for (let i = 0; i < n; i++) {
      const s = -h + (h * i) / n;
      const y = (gh * (i + 1)) / (n + 0.5);
      out.push([s, y], [s + h / n, y]);
    }
    out.push([0, gh]);
    for (let i = n - 1; i >= 0; i--) {
      const s = h - (h * i) / n;
      const y = (gh * (i + 1)) / (n + 0.5);
      out.push([s - h / n, y], [s, y]);
    }
    out.push([h, 0]);
    return out;
  }
  if (shape === 'arch')
    return Array.from({ length: 25 }, (_, i) => {
      const a = Math.PI * (1 - i / 24);
      return [h * Math.cos(a), gh * Math.sin(a)] as [number, number];
    });
  if (shape === 'stepped-bay') {
    // slopes up to a stepped middle bay that rises over them, a small gabled head on top
    const side: [number, number][] = [[-1, 0], [-0.36, 0.44], [-0.36, 0.6], [-0.26, 0.6], [-0.26, 0.72], [-0.16, 0.72], [-0.16, 0.84], [-0.08, 0.84], [-0.08, 0.94]]; // prettier-ignore
    const back = side.map(([s, y]): [number, number] => [-s, y]).reverse();
    return [...side, [0, 1] as [number, number], ...back].map(([s, y]) => [s * h, y * gh]);
  }
  if (shape === 'baroque') {
    // hollow flanks up to a narrower head with straight sides under a rounded top
    const side: [number, number][] = [[-1, 0], [-0.97, 0.08], [-0.8, 0.16], [-0.66, 0.28], [-0.58, 0.44], [-0.56, 0.5], [-0.5, 0.52], [-0.5, 0.78]]; // prettier-ignore
    const head = Array.from({ length: 13 }, (_, i): [number, number] => {
      const a = Math.PI * (1 - i / 12);
      return [0.42 * Math.cos(a), 0.78 + 0.22 * Math.sin(a)];
    });
    const all = [...side, ...head, ...side.map(([s, y]): [number, number] => [-s, y]).reverse()];
    return all.map(([s, y]) => [s * h, y * gh]);
  }
  if (shape === 'renaissance') {
    // three storeys, each narrower than the one below, hollow scrolls between them, a small gabled head
    const side: [number, number][] = [[-1, 0], [-1, 0.03], [-0.9, 0.06], [-0.78, 0.14], [-0.71, 0.26], [-0.69, 0.36], [-0.72, 0.37], [-0.72, 0.4], [-0.62, 0.42], [-0.5, 0.49], [-0.43, 0.6], [-0.41, 0.68], [-0.44, 0.69], [-0.44, 0.72], [-0.34, 0.74], [-0.24, 0.8], [-0.2, 0.88]]; // prettier-ignore
    const back = side.map(([s, y]): [number, number] => [-s, y]).reverse();
    return [...side, [0, 1] as [number, number], ...back].map(([s, y]) => [s * h, y * gh]);
  }
  if (shape === 'curved' || shape === 'volute') {
    const out: [number, number][] = [];
    const k = 10;
    for (let i = 0; i <= k; i++) {
      const t = i / k; // 0 at the eave, 1 at the crown
      const bulge = shape === 'volute' ? 0.18 * Math.sin(2 * Math.PI * t) : 0.1 * Math.sin(Math.PI * t);
      out.push([-h * (1 - t) - bulge * h, gh * Math.pow(t, 0.8)]);
    }
    for (let i = k - 1; i >= 0; i--) {
      const [s, y] = out[i]!;
      out.push([-s, y]);
    }
    return out;
  }
  return [
    [-h, 0],
    [0, gh],
    [h, 0],
  ];
}

/** Upright strips up to the outline, with a sunk dark panel between each two. */
function ribs(
  g: Geom,
  w: Wall,
  m: number,
  d: number,
  top: number,
  pts: [number, number][],
  n: number,
  col: Rgb,
): void {
  const half = Math.abs(pts[0]![0]);
  const high = (s: number) => {
    let y = 0;
    for (let i = 0; i + 1 < pts.length; i++)
      if (pts[i]![0] <= s && s <= pts[i + 1]![0] && pts[i + 1]![0] > pts[i]![0])
        y = Math.max(y, Math.min(pts[i]![1], pts[i + 1]![1]));
    return y;
  };
  const step = (2 * half) / n;
  for (let i = 0; i <= n; i++) {
    const s = Math.max(-half + 0.2, Math.min(half - 0.2, -half + i * step));
    const y = high(s);
    if (y > 0.5) block(g, w, m + s - 0.17, m + s + 0.17, d + 0.22, top, top + y - 0.05, shade(col, 1.12));
    const y1 = Math.min(high(s + 0.3 * step), high(s + 0.7 * step));
    if (i < n && y1 > 1.6)
      face(
        g,
        w,
        m + s + 0.27 * step,
        m + s + 0.73 * step,
        d + 0.03,
        top + 0.5,
        top + y1 - 0.6,
        shade(col, 0.62),
      );
  }
}

/** Rows of small blind arches over the whole gable field (`row` metres high), as on Renaissance gables. */
function niches(
  g: Geom,
  w: Wall,
  m: number,
  d: number,
  top: number,
  pts: [number, number][],
  row: number,
  col: Rgb,
): void {
  const high = Math.max(...pts.map((q) => q[1]));
  for (let y = 0.25; y + row < high; y += row) {
    // the half width the outline leaves at the top of this row
    let half = 0;
    for (const [s, h] of pts) if (h >= y + row - 0.05) half = Math.max(half, Math.abs(s));
    const n = Math.floor((2 * half - 0.3) / (0.72 * row));
    if (n < 1) continue;
    const step = (2 * half - 0.3) / n;
    block(g, w, m - half + 0.05, m + half - 0.05, d + 0.12, top + y - 0.12, top + y, shade(col, 1.06));
    for (let i = 0; i < n; i++) {
      const s = m - half + 0.15 + step * (i + 0.5);
      const r = 0.38 * step;
      face(g, w, s - r, s + r, d + 0.03, top + y + 0.12, top + y + row - 0.3 - r, shade(col, 0.8), r);
    }
  }
}

export function gable(G: LandmarkGeoms, p: LandmarkPart, w: Wall, top: number, look: Look): void {
  for (const at of p.gable?.at ?? [0.5]) oneGable(G, p, w, top, look, at * w.L);
}

function oneGable(G: LandmarkGeoms, p: LandmarkPart, w: Wall, top: number, look: Look, m: number): void {
  const g = G.main;
  const gb = p.gable;
  if (!gb) return;
  const gw = Math.min(gb.w ?? w.L, w.L);
  const gh = gb.h ?? gw * 0.6;
  const pts = gableOutline(gb.shape ?? 'triangle', gw, gh, gb.steps ?? 4);
  const d = proudAt(p, w, m);
  const c = pt(w, m, d, top);
  const col = gb.wall ? rgb(gb.wall, '#8a5a44') : look.wall;
  const back = pt(w, m, d - 0.6, top);
  if (gb.panel) {
    // a field inside the outline, plain tones only (no picture is copied)
    const field = rgb(gb.panel, '#b9a77e');
    const inner = (k: number, o: number, tone: Rgb): void => {
      for (let i = 0; i + 1 < pts.length; i++)
        g.tri(
          pt(w, m, d + o, top + 0.25),
          pt(w, m + pts[i + 1]![0] * k, d + o, top + 0.25 + pts[i + 1]![1] * k),
          pt(w, m + pts[i]![0] * k, d + o, top + 0.25 + pts[i]![1] * k),
          tone,
        );
    };
    inner(0.86, 0.06, look.trim);
    inner(0.8, 0.1, field);
    inner(0.5, 0.13, shade(field, 0.78));
  }
  if (gb.window) {
    // an arched window under a small triangular pediment, pilasters up the straight head
    const [ow, y] = [gb.window, top + 0.16 * gh];
    const head = 0.5 * gh;
    face(g, w, m - ow / 2 - 0.2, m + ow / 2 + 0.2, d + 0.06, y - 0.15, y + 1.5 * ow, look.trim, ow / 2 + 0.2);
    face(g, w, m - ow / 2, m + ow / 2, d + 0.1, y, y + 1.5 * ow, look.dark, ow / 2);
    face(G.near, w, m - 0.05, m + 0.05, d + 0.13, y, y + 1.9 * ow, SASH);
    face(G.near, w, m - ow / 2, m + ow / 2, d + 0.13, y + 1.2 * ow, y + 1.2 * ow + 0.08, SASH);
    for (const s of [-1, 1]) {
      block(g, w, m + s * 0.225 * gw - 0.3, m + s * 0.225 * gw + 0.3, d + 0.2, top, top + head, look.trim);
      block(
        g,
        w,
        m + s * 0.36 * gw - 0.25,
        m + s * 0.36 * gw + 0.25,
        d + 0.2,
        top,
        top + 0.24 * gh,
        look.trim,
      );
    }
    block(g, w, m - 0.29 * gw, m + 0.29 * gw, d + 0.4, top + head, top + head + 0.35, look.trim);
    const p3 = (s: number, h: number, o = 0.3) => pt(w, m + s, d + o, top + head + 0.35 + h);
    g.tri(p3(-0.29 * gw, 0), p3(0.29 * gw, 0), p3(0, 0.15 * gh), look.trim);
    g.tri(
      p3(-0.2 * gw, 0.02 * gh, 0.34),
      p3(0.2 * gw, 0.02 * gh, 0.34),
      p3(0, 0.12 * gh, 0.34),
      shade(col, 0.85),
    );
  }
  if (gb.shape === 'renaissance') {
    // cornices at its storeys, pilasters, obelisks on the shoulders
    for (const [half, y] of [
      [0.72, 0.37],
      [0.44, 0.69],
    ] as const)
      // prettier-ignore
      block(g, w, m - (half * gw) / 2, m + (half * gw) / 2, d + 0.3, top + y * gh, top + (y + 0.03) * gh, look.trim);
    for (const [at, y0, y1] of [[0.62, 0.03, 0.37], [0.22, 0.03, 0.37], [0.36, 0.4, 0.69], [0.12, 0.4, 0.69]] as const) // prettier-ignore
      for (const e of [-1, 1])
        block(g, w, m + (e * at * gw) / 2 - 0.22, m + (e * at * gw) / 2 + 0.22, d + 0.16, top + y0 * gh, top + y1 * gh, look.trim); // prettier-ignore
    for (const [at, y] of [
      [0.94, 0.04],
      [0.66, 0.4],
      [0.38, 0.72],
    ] as const)
      // prettier-ignore
      for (const e of [-1, 1]) {
        const q = pt(w, m + (e * at * gw) / 2, d - 0.3, 0);
        const o = { x: q.x, z: q.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
        const hh = 0.17 * gh;
        g.lathe(o, 4, 0.6, 0.6, [[1, top + y * gh], [1, top + y * gh + 0.2 * hh], [0.45, top + y * gh + 0.26 * hh], [0, top + y * gh + hh]], look.trim); // prettier-ignore
      }
  }
  if (gb.rake) raking(G, w, m, d, top, pts, gb.rake, look.trim);
  if (gb.tracery) niches(G.near, w, m, d, top, pts, gb.tracery, col);
  if (gb.ribs) ribs(g, w, m, d, top, pts, gb.ribs, col);
  for (let i = 0; i + 1 < pts.length; i++) {
    g.tri(
      c,
      pt(w, m + pts[i + 1]![0], d, top + pts[i + 1]![1]),
      pt(w, m + pts[i]![0], d, top + pts[i]![1]),
      col,
    );
    // its back: a gable stands above the roof behind it
    g.tri(
      back,
      pt(w, m + pts[i]![0], d - 0.6, top + pts[i]![1]),
      pt(w, m + pts[i + 1]![0], d - 0.6, top + pts[i + 1]![1]),
      col,
    );
    // a thin coping on the outline
    g.quad(
      pt(w, m + pts[i]![0], d, top + pts[i]![1]),
      pt(w, m + pts[i + 1]![0], d, top + pts[i + 1]![1]),
      pt(w, m + pts[i + 1]![0], d - 0.6, top + pts[i + 1]![1]),
      pt(w, m + pts[i]![0], d - 0.6, top + pts[i]![1]),
      look.trim,
    );
  }
}

export function pediment(g: Geom, p: LandmarkPart, w: Wall, top: number, look: Look): void {
  const pd = p.pediment;
  if (!pd) return;
  const pw = Math.min(pd.w ?? p.risalit?.w ?? w.L / 3, w.L);
  const ph = pd.h ?? pw * 0.22;
  const m = w.L / 2;
  const d = proudAt(p, w, m) + 0.3;
  const y = top;
  const l = pt(w, m - pw / 2, d, y);
  const r = pt(w, m + pw / 2, d, y);
  const apex = pt(w, m, d, y + ph);
  if (pd.shape === 'segment') {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI * (i / n);
      const a1 = Math.PI * ((i + 1) / n);
      g.tri(
        pt(w, m, d, y),
        pt(w, m + (pw / 2) * Math.cos(a0), d, y + ph * Math.sin(a0)),
        pt(w, m + (pw / 2) * Math.cos(a1), d, y + ph * Math.sin(a1)),
        look.trim,
      );
    }
  } else g.tri(l, r, apex, look.trim);
  // roofed back to the wall
  g.quad(l, apex, pt(w, m, -1.5, y + ph), pt(w, m - pw / 2, -1.5, y), look.roof);
  g.quad(apex, r, pt(w, m + pw / 2, -1.5, y), pt(w, m, -1.5, y + ph), look.roof);
}
