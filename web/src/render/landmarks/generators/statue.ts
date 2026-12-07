// Statue generator (part type `statue`): a plinth with a stylised figure on it. The shapes are our
// own simple forms (a standing figure, a horse and rider, a group, a column with a figure, an
// obelisk), never a reproduction of the artwork; sizes come from the curated record.
import { frame, shade, shifted, type Frame, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { CAP_LIFT, pairs, prism, type Look } from './roofs';

/** A standing figure of height h with its feet at y: a tapered robe, shoulders and a head. */
export function figure(g: Geom, f: Frame, y: number, h: number, col: Rgb): void {
  const w = 0.28 * h;
  g.lathe(
    f,
    6,
    w,
    w * 0.7,
    pairs([1, y, 0.8, y + 0.62 * h, 1.05, y + 0.74 * h, 0.5, y + 0.8 * h]),
    col,
    true,
  );
  g.lathe(f, 6, w * 0.42, w * 0.42, pairs([0.7, y + 0.8 * h, 1, y + 0.88 * h, 0.6, y + h]), col);
}

/** A horse and rider of total height h, facing the frame's front, standing at y. */
function equestrian(g: Geom, f: Frame, y: number, h: number, col: Rgb): void {
  const len = 0.62 * h; // nose to tail
  const legH = 0.3 * h;
  const bodyH = 0.24 * h;
  const bw = 0.2 * h;
  g.box(f, bw, len * 0.72, y + legH, y + legH + bodyH, col); // barrel
  for (const [u, v] of [
    [-0.32, 0.26],
    [0.32, 0.26],
    [-0.32, -0.26],
    [0.32, -0.26],
  ] as const) {
    const leg = shifted(f, u * bw, v * len);
    g.box(leg, 0.08 * h, 0.08 * h, y, y + legH + 0.05 * h, col);
  }
  // neck and head, raised towards the front
  const neck = shifted(f, 0, 0.36 * len);
  g.beam(
    { x: neck.x, y: y + legH + 0.75 * bodyH, z: neck.z },
    { x: neck.x + f.fx * 0.18 * len, y: y + legH + bodyH + 0.22 * h, z: neck.z + f.fz * 0.18 * len },
    0.1 * h,
    col,
  );
  const head = shifted(f, 0, 0.58 * len);
  g.box(head, 0.08 * h, 0.2 * h, y + legH + bodyH + 0.12 * h, y + legH + bodyH + 0.24 * h, col);
  // tail
  const tail = shifted(f, 0, -0.38 * len);
  g.beam(
    { x: tail.x, y: y + legH + bodyH, z: tail.z },
    { x: tail.x - f.fx * 0.08 * len, y: y + legH, z: tail.z - f.fz * 0.08 * len },
    0.05 * h,
    col,
  );
  figure(g, shifted(f, 0, 0.04 * len), y + legH + 0.6 * bodyH, 0.5 * h, col); // rider
}

/** The figure part of a statue on top of its plinth at y. */
/**
 * `spread` (m) caps how far the side figures of a group stand from its centre: on a bridge pedestal
 * they must stay on the pedestal, not hang in the air beside it (Charles Bridge, user 2026-12-02).
 */
export function statueFigure(
  g: Geom,
  f: Frame,
  form: string,
  y: number,
  h: number,
  look: Look,
  spread = Infinity,
): void {
  const bronze = look.roof;
  switch (form) {
    case 'equestrian':
      return equestrian(g, f, y, h, bronze);
    case 'group': {
      figure(g, f, y, h, bronze);
      const s = Math.min(h, spread / 0.45); // the widest offset below is 0.45 x s
      for (const [u, v, k] of [
        [-0.45, -0.2, 0.72],
        [0.45, -0.15, 0.78],
        [-0.25, 0.35, 0.66],
        [0.3, 0.35, 0.7],
      ] as const)
        figure(g, shifted(f, u * s, v * s), y, k * h * Math.min(1, 0.75 + (0.25 * s) / h), bronze);
      return;
    }
    case 'column': {
      const d = Math.max(0.6, 0.07 * h);
      prism(g, f, 8, d * 1.5, d * 1.5, y, y + 0.06 * h, look.wall); // base
      prism(g, f, 8, d, d, y + 0.06 * h, y + 0.78 * h, look.wall); // shaft
      prism(g, f, 4, d * 1.6, d * 1.6, y + 0.78 * h, y + 0.84 * h, look.wall); // capital
      return figure(g, f, y + 0.84 * h, 0.16 * h, look.trim); // a (gilded) figure on top
    }
    case 'obelisk': {
      const w = Math.max(0.8, 0.1 * h);
      g.lathe(f, 4, w, w, pairs([1, y, 0.68, y + 0.92 * h, 0, y + h]), look.wall);
      return;
    }
    default:
      return figure(g, f, y, h, bronze);
  }
}

/**
 * A metronome (Letná): a pyramid housing on the plinth and one long arm tapering to its tip, standing
 * tilted half way through its swing in the frame's right-hand plane, with a sliding weight on it.
 * Sizes from the curated record (armLen, armW0/armW1, bobAt, bobSize, housingW/H, swing in degrees).
 */
function metronome(g: Geom, f: Frame, y: number, p: LandmarkPart, look: Look): void {
  const len = p.armLen ?? p.figure ?? 20;
  const hw = p.housingW ?? Math.max(1.5, 0.12 * len);
  const hh = p.housingH ?? 0.6 * hw;
  // the drive sits in a three-sided pyramid; the arm pivots near its top
  g.lathe(f, 3, hw, hw, pairs([1, y, 0.22, y + hh]), shade(look.wall, 0.8));
  const tilt = (((p.swing ?? 60) / 4) * Math.PI) / 180; // half of the half-swing: mid-way to one end
  const sx = Math.sin(tilt) * f.rx;
  const sz = Math.sin(tilt) * f.rz;
  const cy = Math.cos(tilt);
  const pivot = { x: f.x, y: y + 0.85 * hh, z: f.z };
  const at = (t: number) => ({ x: pivot.x + sx * t, y: pivot.y + cy * t, z: pivot.z + sz * t });
  const w0 = p.armW0 ?? Math.max(0.5, 0.04 * len);
  const w1 = p.armW1 ?? 0.35 * w0;
  const n = 6; // the taper in steps
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * len;
    const t1 = ((i + 1) / n) * len;
    g.beam(at(t0), at(t1), w0 + (w1 - w0) * ((i + 0.5) / n), look.wall);
  }
  const bob = p.bobSize ?? 2.5 * w0;
  const b = p.bobAt ?? 0.6 * len;
  g.beam(at(b - bob / 2), at(b + bob / 2), bob, shade(look.trim, 0.9));
}

export function statue(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const f = frame(p.x, p.z, p.az);
  const ph = p.plinthH ?? 2;
  const top = p.y0 + ph;
  const fig = p.figure ?? 4;
  if (p.form === 'metronome') {
    g.box(f, p.w, p.d, p.y0, top, look.trim); // the stone terrace of the former monument, not the red steel
    metronome(g, f, top + CAP_LIFT, p, look);
    void lm;
    return;
  }
  if (p.form === 'obelisk' || p.form === 'column') {
    // a stepped pedestal sized to the plinth outline
    g.box(f, p.w, p.d, p.y0, p.y0 + 0.4 * ph, look.wall);
    g.box(f, p.w * 0.7, p.d * 0.7, p.y0 + 0.4 * ph, top, shade(look.wall, 0.95));
  } else {
    g.box(f, p.w, p.d, p.y0, top, look.wall);
    g.box(f, p.w * 1.04, p.d * 1.04, top - 0.3, top + CAP_LIFT, look.trim); // cornice, a hair above the top
  }
  // the figure fits the plinth: an equestrian group along its long side
  statueFigure(g, f, p.form ?? 'standing', top + CAP_LIFT, fig, look);
  void lm;
}
