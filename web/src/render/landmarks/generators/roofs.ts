// Shared shapes of the landmark generators: the plan polygons, roof profiles (spire, helmet, onion,
// pyramid, dome with lantern, hipped), prisms, and the colour set (Look) every generator paints with.
import { squareDome } from './square-dome';
import { lanternOnion, orb, squareLantern, tileCone } from './tops';
import { Geom, shade, shifted, type Frame, type Profile, type Rgb } from '../geom';
import { wedge } from './gate';

export interface Look {
  wall: Rgb;
  roof: Rgb;
  trim: Rgb;
  /** Seams and lantern of a dome (gilt on some); without it a darker tone of the roof. */
  ribs?: Rgb;
  dark: Rgb;
}

/** Caps and bands end this far above the surface they sit on, so no two top faces share a plane
 * (coplanar faces z-fight and flicker as the camera moves). */
export const CAP_LIFT = 0.06;

const SIDES: Record<string, number> = { square: 4, rect: 4, hexagon: 6, octagon: 8, circle: 20 };
export const sidesOf = (plan: string): number => SIDES[plan] ?? 4;

/** Flat [s0, t0, s1, t1, …] list to profile pairs. */
export function pairs(flat: number[]): Profile {
  const out: Profile = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
}

// roof profiles: (polygon scale, share of the roof height)
const SPIRE = pairs([1, 0, 0.82, 0.06, 0, 1]);
/** How wide a spire is, as a share of its foot, at share `t` of its height. */
export function spireScale(t: number): number {
  for (let i = 1; i < SPIRE.length; i++) {
    const [s0, t0] = SPIRE[i - 1]!;
    const [s1, t1] = SPIRE[i]!;
    if (t <= t1) return s0 + ((s1 - s0) * (Math.max(t, t0) - t0)) / (t1 - t0);
  }
  return 0;
}
const HELMET = pairs([
  1.02, 0, 0.98, 0.12, 0.55, 0.32, 0.62, 0.42, 0.3, 0.56, 0.2, 0.7, 0.25, 0.76, 0.08, 0.9, 0, 1,
]);
const ONION = pairs([1, 0, 1.12, 0.18, 1, 0.36, 0.4, 0.58, 0.14, 0.74, 0.04, 0.9, 0, 1]);
const PYRAMID = pairs([1.06, 0, 0, 1]);
const DOME = pairs([1, 0, 0.966, 0.259, 0.866, 0.5, 0.707, 0.707, 0.5, 0.866, 0.259, 0.966, 0, 1]);

/** A straight prism (scale s) from y0 to y1. */
export function prism(
  g: Geom,
  f: Frame,
  sides: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  col: Rgb,
  s = 1,
  cap = true,
): void {
  g.lathe(f, sides, w, d, pairs([s, y0, s, y1]), col, cap);
}

/** Hipped roof over a w × d rectangle: a ridge along the longer side, hips at both ends. */
export function hipped(g: Geom, f: Frame, w: number, d: number, y0: number, y1: number, col: Rgb): void {
  const along = d >= w; // ridge along the front axis when the plan is deeper than wide
  const L = (along ? d : w) * 1.06;
  const S = (along ? w : d) * 1.06;
  const r = Math.min(0.45 * L, Math.max(L - S, 0.3 * S) / 2);
  const p = (a: number, b: number, y: number) => {
    const u = along ? b : a;
    const v = along ? a : b;
    return { x: f.x + u * f.rx + v * f.fx, y, z: f.z + u * f.rz + v * f.fz };
  };
  const c = [p(-L / 2, -S / 2, y0), p(L / 2, -S / 2, y0), p(L / 2, S / 2, y0), p(-L / 2, S / 2, y0)];
  const r0 = p(-r, 0, y1);
  const r1 = p(r, 0, y1);
  g.quad(c[0]!, c[1]!, r1, r0, col);
  g.quad(c[2]!, c[3]!, r0, r1, col);
  g.tri(c[1]!, c[2]!, r1, col);
  g.tri(c[3]!, c[0]!, r0, col);
}

/** Roof over a w × d plan from `y0` to `y1`, of the given form. */
export function roof(
  g: Geom,
  f: Frame,
  sides: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  form: string,
  col: Rgb,
  lantern?: number,
  ribCol?: Rgb,
): void {
  const h = y1 - y0;
  const at = (prof: Profile): Profile => prof.map(([s, t]) => [s, y0 + t * h]);
  // a roof deck in the roof colour a hair above the cornice band (which stays as a rim): the whole
  // roof when flat, and the corners a round roof leaves open on a square plan
  const round =
    form === 'spire' || form === 'helmet' || form === 'onion' || form === 'dome' || form.endsWith('-lantern');
  if (form === 'flat' || (round && sides < 8)) prism(g, f, sides, w, d, y0, y0 + 2 * CAP_LIFT, col, 0.94);
  switch (form) {
    case 'flat':
      return;
    case 'cap':
      return;
    case 'gabled':
    case 'barrel':
    case 'mansard':
    case 'skillion':
      return ridgeRoof(g, f, w, d, y0, y1, form, col);
    case 'hipped':
      if (sides === 4) return hipped(g, f, w, d, y0, y1, col);
      return g.lathe(f, sides, w, d, at(PYRAMID), col);
    case 'spire':
      return g.lathe(f, 8, w, d, at(SPIRE), col); // slim octagonal spire, flared at its foot
    case 'wedge':
    case 'flared-wedge':
      return wedge(g, f, w, d, y0, y1, col, form === 'flared-wedge');
    case 'flared': // a hollow-sided steep cap with a small neck
      return g.lathe(
        f,
        sides,
        w,
        d,
        at(pairs([1.1, 0, 0.84, 0.1, 0.62, 0.3, 0.42, 0.6, 0.3, 0.7, 0.34, 0.72, 0.14, 0.86, 0, 1])),
        col,
      );
    case 'bulb-lantern':
      return bulbLantern(g, f, w, d, y0, h, col);
    case 'bell-lantern':
      return bellLantern(g, f, w, d, y0, h, col);
    case 'double-lantern':
      return doubleLantern(g, f, w, d, y0, h, col);
    case 'lantern-onion':
      return lanternOnion(g, f, w, y0, y1, col);
    case 'square-lantern':
      return squareLantern(g, f, w, y0, y1, col);
    case 'tile-cone':
      return tileCone(g, f, w, y0, y1, col);
    case 'orb':
      return orb(g, f, w, y0, y1, col);
    case 'square-dome':
      return squareDome(g, f, w, d, y0, y1, col, lantern, ribCol ?? shade(col, 0.78));
    case 'helmet':
      return g.lathe(f, Math.max(sides, 8), w, d, at(HELMET), col);
    case 'onion':
      return g.lathe(f, Math.max(sides, 12), w, d, at(ONION), col);
    case 'dome': {
      const n = Math.max(sides, 16);
      if (lantern === undefined || lantern <= y1) return g.lathe(f, n, w, d, at(DOME), col);
      const open = DOME.slice(0, -1);
      open.push([0.16, 0.985]);
      g.lathe(f, n, w, d, at(open), col);
      const lh = lantern - y1;
      ribs(g, f, w, d, y0, h, ribCol ?? shade(col, 0.78));
      // the lantern: a glazed core behind eight posts, a cornice, a small cupola and a point
      const lw = 0.17 * w;
      const ld = 0.17 * d;
      prism(g, f, 8, lw * 1.25, ld * 1.25, y1 - 0.35, y1 + 0.06 * lh, shade(col, 1.12));
      prism(g, f, 8, lw * 0.8, ld * 0.8, y1, y1 + 0.5 * lh, [0.06, 0.08, 0.1]);
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * i) / 4;
        prism(
          g,
          shifted(f, (Math.cos(a) * lw) / 2, (Math.sin(a) * ld) / 2),
          4,
          0.1 * lw,
          0.1 * ld,
          y1,
          y1 + 0.5 * lh,
          shade(col, 1.2),
        );
      }
      prism(g, f, 8, lw * 1.2, ld * 1.2, y1 + 0.5 * lh, y1 + 0.55 * lh, shade(col, 1.2));
      g.lathe(
        f,
        12,
        lw,
        ld,
        pairs([
          1.1,
          y1 + 0.55 * lh,
          1.02,
          y1 + 0.64 * lh,
          0.7,
          y1 + 0.74 * lh,
          0.22,
          y1 + 0.81 * lh,
          0.16,
          y1 + 0.9 * lh,
          0,
          lantern,
        ]),
        col,
      );
      return;
    }
    default:
      return g.lathe(f, sides, w, d, at(PYRAMID), col); // pyramid, tented
  }
}

/** Raised seams of a metal dome, from its foot to the lantern. */
function ribs(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
  const n = 12;
  const t = Math.max(0.12, 0.016 * w);
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    let last: { x: number; y: number; z: number } | null = null;
    for (const [s, k] of DOME) {
      if (s < 0.2) break;
      const q = shifted(f, Math.cos(a) * (w / 2) * s * 1.005, Math.sin(a) * (d / 2) * s * 1.005);
      const p = { x: q.x, y: y0 + k * h, z: q.z };
      if (last) g.beam(last, p, t, col);
      last = p;
    }
  }
}

/** A Renaissance copper helmet: a bell-shaped foot, an open lantern of eight posts, a second bell with a
 * smaller lantern, and a slim spike (the great tower of St Vitus; proportions read off photos). */
function doubleLantern(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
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
function bellLantern(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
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
function bulbLantern(g: Geom, f: Frame, w: number, d: number, y0: number, h: number, col: Rgb): void {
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

/** Oval windows in gilt frames round a dome, one third up its curve. */
export function lucarnes(g: Geom, f: Frame, n: number, w: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * (i + 0.5)) / n;
    const [u, v] = [Math.cos(a), Math.sin(a)];
    const o = { x: f.x, z: f.z, fx: u * f.rx + v * f.fx, fz: u * f.rz + v * f.fz };
    const q: Frame = { ...o, rx: -o.fz, rz: o.fx };
    const y = y0 + 0.4 * h;
    const r = 0.05 * w;
    // a short hood from the shell out to the window, its frame and its dark glass
    g.box(shifted(q, 0, 0.43 * w), r * 1.5, 0.09 * w, y - r, y + r * 0.7, shade(col, 0.95));
    g.disc(q, 0, 0.476 * w, 0, 1, y, r * 1.12, shade(col, 1.12), 12);
    g.disc(q, 0, 0.479 * w, 0, 1, y, r * 0.82, [0.6, 0.42, 0.12], 12);
    g.disc(q, 0, 0.482 * w, 0, 1, y, r * 0.62, [0.05, 0.06, 0.07], 12);
  }
}

/** Half cross-sections of ridge roofs from the eave (s = 1, t = 0) to the ridge (s = 0, t = 1). */
const SECTIONS: Record<string, Profile> = {
  gabled: pairs([1, 0, 0, 1]),
  barrel: pairs([1, 0, 0.97, 0.26, 0.87, 0.5, 0.71, 0.71, 0.5, 0.87, 0.26, 0.97, 0, 1]),
  mansard: pairs([1, 0, 0.82, 0.7, 0, 1]),
};

/** A point at (a across, b along) of a frame, at height y. */
function at(f: Frame, a: number, b: number, y: number) {
  return { x: f.x + a * f.rx + b * f.fx, y, z: f.z + a * f.rz + b * f.fz };
}

/**
 * A ridge roof (gabled, barrel, mansard) over a w × d rectangle, its ridge along the longer side,
 * with closed end faces; `skillion` is one slope rising towards the front.
 */
export function ridgeRoof(
  g: Geom,
  f: Frame,
  w: number,
  d: number,
  y0: number,
  y1: number,
  form: string,
  col: Rgb,
  end: Rgb = col,
): void {
  if (form === 'skillion') {
    const hw = (w / 2) * 1.03;
    const hd = (d / 2) * 1.03;
    const a = at(f, -hw, -hd, y0);
    const b = at(f, hw, -hd, y0);
    const c = at(f, hw, hd, y1);
    const e = at(f, -hw, hd, y1);
    g.quad(a, b, c, e, col);
    g.quad(at(f, -hw, hd, y0), e, c, at(f, hw, hd, y0), end);
    g.tri(a, e, at(f, -hw, hd, y0), end);
    g.tri(b, at(f, hw, hd, y0), c, end);
    return;
  }
  const sect = SECTIONS[form] ?? SECTIONS.gabled!;
  const along = d >= w;
  const L = ((along ? d : w) / 2) * 1.02;
  const S = ((along ? w : d) / 2) * 1.04;
  const P = (a: number, b: number, y: number) => (along ? at(f, a, b, y) : at(f, b, a, y));
  const h = y1 - y0;
  const pts: [number, number][] = [
    ...sect.map(([s, t]) => [-S * s, y0 + t * h] as [number, number]),
    ...sect
      .slice(0, -1)
      .reverse()
      .map(([s, t]) => [S * s, y0 + t * h] as [number, number]),
  ];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a0, h0] = pts[i]!;
    const [a1, h1] = pts[i + 1]!;
    g.quad(P(a0, -L, h0), P(a1, -L, h1), P(a1, L, h1), P(a0, L, h0), col);
  }
  for (const b of [-L, L]) {
    const c = P(0, b, y0);
    for (let i = 0; i + 1 < pts.length; i++)
      g.tri(c, P(pts[i]![0], b, pts[i]![1]), P(pts[i + 1]![0], b, pts[i + 1]![1]), end);
  }
}

/** Any roof form over a w × d plan: ridge roofs, hipped, or the tower roofs (pyramid, dome …). */
export function anyRoof(
  g: Geom,
  f: Frame,
  sides: number,
  w: number,
  d: number,
  y0: number,
  y1: number,
  form: string,
  col: Rgb,
  wall: Rgb,
): void {
  if (form in SECTIONS || form === 'skillion')
    return ridgeRoof(g, f, w, d, y0, y1, form, col, shade(wall, 0.95));
  return roof(g, f, sides, w, d, y0, y1, form, col);
}
