// Copper tower tops with open lanterns: Renaissance helmets, Baroque bells and onions.
import { shade, shifted, type Frame, type Geom, type Profile, type Rgb } from '../geom';
import { pairs, prism } from './roofs';

/** A Renaissance copper helmet: a bell-shaped foot, an open lantern of eight posts, a second bell with a
 * smaller lantern, and a slim spike (the great tower of St Vitus; proportions read off photos). */
export function doubleLantern(
  g: Geom,
  f: Frame,
  w: number,
  d: number,
  y0: number,
  h: number,
  col: Rgb,
): void {
  const at = (flat: number[]): Profile => pairs(flat).map(([s, t]) => [s, y0 + t * h]);
  const light = shade(col, 1.15);
  g.lathe(
    f,
    8,
    w,
    d,
    at([1.02, 0, 0.98, 0.02, 0.8, 0.05, 0.7, 0.12, 0.66, 0.18, 0.52, 0.235, 0.33, 0.265, 0.33, 0.29]),
    col,
  );
  const open = (s: number, t0: number, t1: number): void => {
    prism(g, f, 8, w * s * 0.72, d * s * 0.72, y0 + t0 * h, y0 + t1 * h, [0.05, 0.07, 0.07]);
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * (i + 0.5)) / 4;
      const q = shifted(f, (Math.cos(a) * w * s) / 2, (Math.sin(a) * d * s) / 2);
      prism(g, q, 4, 0.2 * w * s, 0.2 * d * s, y0 + t0 * h, y0 + t1 * h, light);
    }
    prism(g, f, 8, w * s * 1.18, d * s * 1.18, y0 + t0 * h, y0 + (t0 + 0.02) * h, light);
  };
  open(0.27, 0.29, 0.42);
  g.lathe(f, 8, w, d, at([0.36, 0.42, 0.37, 0.435, 0.31, 0.46, 0.27, 0.52, 0.17, 0.555, 0.17, 0.58]), col);
  open(0.15, 0.58, 0.67);
  g.lathe(
    f,
    8,
    w,
    d,
    at([0.21, 0.67, 0.22, 0.68, 0.17, 0.71, 0.11, 0.75, 0.075, 0.8, 0.025, 0.955, 0, 1]),
    col,
  );
}

/** A Baroque tower roof: a hollow copper skirt, a dark open lantern of eight posts, an onion and a spike
 * with a gilt ball (St Nicholas in the Old Town; proportions read off photos). */
export function bellLantern(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
  const at = (flat: number[]): Profile => pairs(flat).map(([s, t]) => [s, y0 + t * h]);
  const dark = shade(col, 0.32);
  g.lathe(f, 8, w, d, at([1.04, 0, 1, 0.02, 0.8, 0.06, 0.66, 0.12, 0.6, 0.2]), col);
  prism(g, f, 8, w * 0.34, d * 0.34, y0 + 0.2 * h, y0 + 0.52 * h, [0.03, 0.04, 0.04]);
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * (i + 0.5)) / 4;
    const q = shifted(f, Math.cos(a) * w * 0.26, Math.sin(a) * d * 0.26);
    prism(g, q, 4, 0.1 * w, 0.1 * d, y0 + 0.2 * h, y0 + 0.52 * h, dark);
  }
  prism(g, f, 8, w * 0.64, d * 0.64, y0 + 0.2 * h, y0 + 0.25 * h, dark);
  prism(g, f, 8, w * 0.68, d * 0.68, y0 + 0.51 * h, y0 + 0.55 * h, dark);
  g.lathe(
    f,
    12,
    w,
    d,
    at([0.5, 0.55, 0.56, 0.6, 0.55, 0.65, 0.42, 0.72, 0.2, 0.77, 0.15, 0.81, 0.06, 0.88, 0, 1]),
    col,
  );
}

/** A Baroque bulb, an open lantern of eight posts, a small onion and a spike (St James's clock tower). */
export function bulbLantern(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
  const at = (flat: number[]): Profile => pairs(flat).map(([s, t]) => [s, y0 + t * h]);
  const dark = shade(col, 0.6);
  g.lathe(
    f,
    12,
    w,
    d,
    at([1.04, 0, 0.9, 0.03, 0.98, 0.09, 1.0, 0.15, 0.86, 0.22, 0.58, 0.28, 0.4, 0.33, 0.36, 0.38]),
    col,
  );
  prism(g, f, 8, w * 0.18, d * 0.18, y0 + 0.38 * h, y0 + 0.57 * h, [0.03, 0.04, 0.04]);
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * (i + 0.5)) / 4;
    const q = shifted(f, Math.cos(a) * w * 0.155, Math.sin(a) * d * 0.155);
    prism(g, q, 4, 0.06 * w, 0.06 * d, y0 + 0.38 * h, y0 + 0.57 * h, dark);
  }
  prism(g, f, 8, w * 0.44, d * 0.44, y0 + 0.56 * h, y0 + 0.59 * h, col);
  g.lathe(f, 12, w, d, at([0.3, 0.59, 0.4, 0.64, 0.38, 0.69, 0.2, 0.74, 0.08, 0.78, 0.05, 0.88, 0, 1]), col);
}

/** A Baroque onion with an open lantern under a copper bell and a slim spire (Loreta's carillon tower and
 * the towers of its church; proportions read off photos). */
export function onionLantern(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
  const at = (flat: number[]): Profile => pairs(flat).map(([s, t]) => [s, y0 + t * h]);
  const dark = shade(col, 0.7);
  g.lathe(
    f,
    12,
    w,
    d,
    at([1.1, 0, 1.08, 0.015, 0.94, 0.04, 0.98, 0.09, 1.04, 0.14, 0.98, 0.19, 0.8, 0.235, 0.56, 0.265, 0.5, 0.29, 0.5, 0.33, 0.58, 0.335, 0.58, 0.35]), // prettier-ignore
    col,
  );
  prism(g, f, 8, w * 0.2, d * 0.2, y0 + 0.35 * h, y0 + 0.47 * h, [0.03, 0.04, 0.04]);
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * (i + 0.5)) / 4;
    const q = shifted(f, Math.cos(a) * w * 0.21, Math.sin(a) * d * 0.21);
    prism(g, q, 4, 0.08 * w, 0.08 * d, y0 + 0.35 * h, y0 + 0.47 * h, dark);
  }
  g.lathe(
    f,
    12,
    w,
    d,
    at([
      0.6, 0.465, 0.6, 0.485, 0.5, 0.5, 0.48, 0.545, 0.32, 0.585, 0.22, 0.61, 0.19, 0.65, 0.05, 0.97, 0, 1,
    ]),
    col,
  );
}
