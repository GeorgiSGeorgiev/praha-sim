// Crown of a facade: the attic (a balustrade with statues), the pediment and the gable (triangle,
// stepped, curved, volute), above the main cornice.
import type { Geom } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { statueFigure } from './statue';
import { block, proudAt, pt, type Wall } from './wall';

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

export function gable(g: Geom, p: LandmarkPart, w: Wall, top: number, look: Look): void {
  const gb = p.gable;
  if (!gb) return;
  const gw = Math.min(gb.w ?? w.L, w.L);
  const gh = gb.h ?? gw * 0.6;
  const pts = gableOutline(gb.shape ?? 'triangle', gw, gh, gb.steps ?? 4);
  const m = w.L / 2;
  const d = proudAt(p, w, m);
  const c = pt(w, m, d, top);
  for (let i = 0; i + 1 < pts.length; i++) {
    g.tri(
      c,
      pt(w, m + pts[i]![0], d, top + pts[i]![1]),
      pt(w, m + pts[i + 1]![0], d, top + pts[i + 1]![1]),
      look.wall,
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
