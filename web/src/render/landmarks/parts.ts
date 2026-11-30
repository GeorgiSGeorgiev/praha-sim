// Generic landmark parts: a tower body (optionally with a gate passage), cornice, gallery, roof
// (pyramid, hipped, spire, helmet, onion, dome with lantern), corner turrets, a finial, clock dials
// and a few dark openings. Sizes come from the curated record (landmarks.json); missing ones fall
// back to the proportions noted here, and the info panel says the model uses estimates.
import { frame, Geom, shade, shifted, type Frame, type Profile, type Rgb } from './geom';
import type { Landmark, LandmarkPart } from './types';

export interface Look {
  wall: Rgb;
  roof: Rgb;
  trim: Rgb;
  dark: Rgb;
}

const SIDES: Record<string, number> = { square: 4, rect: 4, octagon: 8, circle: 20 };
export const sidesOf = (plan: string): number => SIDES[plan] ?? 4;

/** Default share of the height taken by the masonry body when the record gives no body top. */
const BODY_SHARE: Record<string, number> = {
  spire: 0.55,
  pyramid: 0.7,
  hipped: 0.7,
  helmet: 0.7,
  onion: 0.7,
  dome: 0.62,
};

/** Flat [s0, t0, s1, t1, …] list to profile pairs. */
export function pairs(flat: number[]): Profile {
  const out: Profile = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
}

// roof profiles: (polygon scale, share of the roof height)
const SPIRE = pairs([1, 0, 0.82, 0.06, 0, 1]);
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

/** Absolute heights of a part: start, body top, roof top. */
export function heights(lm: Landmark, p: LandmarkPart): { y0: number; body: number; top: number } {
  const g = lm.ground;
  const top = g + (p.roofTop ?? lm.height ?? Math.max(20, p.w * 3));
  const body = p.bodyTop !== undefined ? g + p.bodyTop : g + (top - g) * (BODY_SHARE[p.roof] ?? 1);
  return { y0: p.y0, body: Math.max(body, p.y0 + 1), top: Math.max(top, body) };
}

/** Hipped roof over a w × d rectangle: a ridge along the longer side, hips at both ends. */
function hipped(g: Geom, f: Frame, w: number, d: number, y0: number, y1: number, col: Rgb): void {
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
): void {
  const h = y1 - y0;
  const at = (prof: Profile): Profile => prof.map(([s, t]) => [s, y0 + t * h]);
  switch (form) {
    case 'flat':
    case 'cap':
      return;
    case 'hipped':
      if (sides === 4) return hipped(g, f, w, d, y0, y1, col);
      return g.lathe(f, sides, w, d, at(PYRAMID), col);
    case 'spire':
      return g.lathe(f, 8, w, d, at(SPIRE), col); // slim octagonal spire, flared at its foot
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
      prism(g, f, 8, w * 0.16, d * 0.16, y1 - 0.2, y1 + 0.55 * lh, shade(col, 1.1));
      g.lathe(f, 8, w * 0.16, d * 0.16, pairs([1.15, y1 + 0.55 * lh, 0.6, y1 + 0.7 * lh, 0, lantern]), col);
      return;
    }
    default:
      return g.lathe(f, sides, w, d, at(PYRAMID), col); // pyramid, tented
  }
}

/** Corner turrets: small octagonal shafts with pointed caps at the gallery (or body) corners. */
function turrets(
  g: Geom,
  f: Frame,
  p: LandmarkPart,
  lm: Landmark,
  body: number,
  tip: number,
  look: Look,
): void {
  const n = p.turrets ?? 0;
  if (n <= 0) return;
  const gw = p.extra?.gallery_w_m ?? p.w;
  const gd = p.extra?.gallery_d_m ?? p.d;
  const r = p.turretD ? p.turretD / 2 : Math.max(1.0, 0.12 * Math.min(p.w, p.d));
  const bottom = p.turretBottom !== undefined ? lm.ground + p.turretBottom : body - 2.5;
  const corners: [number, number][] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].slice(0, n >= 4 ? 4 : n) as [number, number][];
  const shaft = Math.max(bottom + 1, body + 0.25 * (tip - body));
  for (const [su, sv] of corners) {
    const c = shifted(f, (su * gw) / 2, (sv * gd) / 2);
    prism(g, c, 8, 2 * r, 2 * r, bottom, shaft, look.wall);
    g.lathe(c, 8, 2 * r, 2 * r, pairs([1.12, shaft, 0, tip]), look.roof);
  }
}

/** Dark openings on the four cardinal faces: belfry lancets and slits, or small gate windows. */
function openings(
  g: Geom,
  f: Frame,
  w: number,
  d: number,
  y0: number,
  body: number,
  style: string,
  look: Look,
): void {
  if (style === 'none') return;
  const h = body - y0;
  if (h < 6) return;
  const faces: [number, number, number][] = [
    [0, 1, d / 2],
    [0, -1, d / 2],
    [1, 0, w / 2],
    [-1, 0, w / 2],
  ];
  for (const [nu, nv, off] of faces) {
    const len = nu !== 0 ? d : w;
    const u = nu * (off + 0.06);
    const v = nv * (off + 0.06);
    const ww = Math.min(0.24 * len, 2.6);
    if (style === 'gate') {
      for (const s of [-0.22, 0.22]) {
        const uu = u + (nv !== 0 ? s * len : 0);
        const vv = v + (nu !== 0 ? s * len : 0);
        g.panel(f, uu, vv, nu, nv, ww * 0.45, y0 + 0.62 * h, y0 + 0.72 * h, look.dark, 0.16 * ww);
      }
      continue;
    }
    g.panel(f, u, v, nu, nv, ww, body - 0.2 * h, body - 0.06 * h, look.dark, 0.45 * ww);
    for (const t of [0.38, 0.6])
      g.panel(f, u, v, nu, nv, ww * 0.35, y0 + t * h, y0 + (t + 0.05) * h, look.dark, 0.2 * ww);
  }
}

const GOLD = shade([0.62, 0.45, 0.12], 1);
const DIAL = [0.03, 0.06, 0.16] as Rgb;
const STONE = [0.45, 0.4, 0.32] as Rgb;

/** Clock dials on the front face (astronomical clock, calendar plate): our own simple discs. */
function clocks(g: Geom, f: Frame, p: LandmarkPart, lm: Landmark): void {
  const e = p.extra;
  if (!e) return;
  const v = p.d / 2 + 0.3; // a little in front of the wall, which the mapped body may place slightly off
  for (const [dk, yk, face] of [
    ['clock_d_m', 'clock_y_m', DIAL],
    ['calendar_d_m', 'calendar_y_m', GOLD],
  ] as const) {
    const dm = e[dk];
    const ym = e[yk];
    if (dm === undefined || ym === undefined) continue;
    const y = lm.ground + ym;
    g.panel(f, 0, v - 0.05, 0, 1, dm * 1.15, y - dm * 0.58, y + dm * 0.58, STONE);
    g.disc(f, 0, v, 0, 1, y, dm / 2, GOLD);
    g.disc(f, 0, v + 0.03, 0, 1, y, dm * 0.4, face as Rgb);
  }
}

/** Small spires standing round the foot of a spire (Týn): on the diagonals of the roof base. */
function spirelets(g: Geom, f: Frame, p: LandmarkPart, lm: Landmark, base: number, look: Look): void {
  if (!p.spirelets) return;
  const [n, from, tip, dia] = p.spirelets;
  const y0 = lm.ground + (from ?? tip - 8);
  const y1 = lm.ground + tip;
  const r = 0.42 * base;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n + Math.PI / 4;
    const c = shifted(f, r * Math.cos(a), r * Math.sin(a));
    prism(g, c, 8, dia, dia, y0, y0 + 0.3 * (y1 - y0), look.wall);
    g.lathe(c, 8, dia, dia, pairs([1.1, y0 + 0.3 * (y1 - y0), 0, y1]), look.roof);
  }
}

/** A tower: body (with a gate passage), cornice, gallery, roof, turrets, finial, clocks, openings. */
export function tower(
  g: Geom,
  lm: Landmark,
  p: LandmarkPart,
  look: Look,
  style: string,
  tallest = false,
): void {
  const f = frame(p.x, p.z, p.az);
  const sides = sidesOf(p.plan);
  const h = heights(lm, p);
  const { y0, top } = h;
  // staged towers: the body ends where the first stage starts; the last stage carries the roof
  const st = p.stages ?? [];
  const body = st.length ? Math.max(y0 + 1, lm.ground + st[0]![2]) : h.body;
  if (p.drum) {
    prism(g, f, p.drum[0], p.drum[1], p.drum[1], y0, body, look.wall);
  } else if (p.passage && sides === 4) {
    const [pw, ph] = p.passage;
    const pier = Math.max(0.5, (p.w - pw) / 2);
    const pt = Math.min(lm.ground + ph, body - 1);
    for (const s of [-1, 1]) g.box(shifted(f, s * (pw / 2 + pier / 2), 0), pier, p.d, y0, body, look.wall);
    g.box(f, pw + 0.02, p.d, pt, body, look.wall);
  } else {
    prism(g, f, sides, p.w, p.d, y0, body, look.wall);
  }
  prism(g, f, sides, p.w, p.d, body - 0.5, body, look.trim, 1.06); // cornice
  if (y0 <= lm.ground + 0.5) prism(g, f, sides, p.w, p.d, y0, y0 + 1.2, shade(look.wall, 0.85), 1.04); // plinth
  if (p.gallery !== undefined) {
    const gy = lm.ground + p.gallery;
    const gs = Math.max(1.2, (p.extra?.gallery_w_m ?? 0) / p.w);
    prism(g, f, sides, p.w, p.d, gy - 0.35, gy, look.trim, gs);
    prism(g, f, sides, p.w, p.d, gy, gy + 1.1, shade(look.trim, 0.9), gs, false);
  }
  const lantern = p.lanternTop !== undefined ? lm.ground + p.lanternTop : undefined;
  if (st.length) {
    for (let i = 0; i + 1 < st.length; i++) {
      const [n, w, a, b] = st[i]!;
      prism(g, f, n, w, w, lm.ground + a, lm.ground + b, look.wall);
      prism(g, f, n, w, w, lm.ground + b - 0.4, lm.ground + b, look.trim, 1.08);
    }
    const [n, w, a] = st[st.length - 1]!;
    roof(g, f, n, w, w, lm.ground + a, top, p.roof, look.roof, lantern);
    spirelets(g, f, p, lm, w, look);
  } else {
    roof(g, f, sides, p.w, p.d, body, top, p.roof, look.roof, lantern);
    spirelets(g, f, p, lm, Math.min(p.w, p.d), look);
  }
  if (p.turrets)
    turrets(
      g,
      f,
      p,
      lm,
      body,
      p.turretTop !== undefined ? lm.ground + p.turretTop : body + 0.45 * (top - body),
      look,
    );
  // a finial or lantern spike up to the published total height, when the mapped roof stops short
  const total = lm.height !== null ? lm.ground + lm.height : top;
  if (tallest && p.roof !== 'flat' && total > top + 1.5)
    g.beam({ x: f.x, y: top - 0.5, z: f.z }, { x: f.x, y: total, z: f.z }, 0.35, look.roof);
  clocks(g, f, p, lm);
  openings(g, f, p.w, p.d, y0, body, sides === 4 || sides === 8 ? style : 'none', look);
}
