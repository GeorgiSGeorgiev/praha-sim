// Tower generator (part type `tower`): body (optionally with a gate passage or a drum), cornice,
// plinth, gallery, staged upper body, roof, corner turrets, spirelets, finial, clock dials and dark
// openings. Sizes come from the curated record (landmarks.json); missing ones fall back to the
// proportions noted here, and the info panel says the model uses estimates.
import { frame, Geom, shade, shifted, type Frame } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { clocks } from './clocks';
import { cross, sideDormers } from './tops';
import { archedBody, battlements } from './gate';
import { GOLD as GILT, paintTiers, type Tier } from './tiers';
import type { Wall } from './wall';
import { CAP_LIFT, lucarnes, pairs, prism, roof, sidesOf, spireScale, type Look } from './roofs';

/** Kinds whose towers end in a cross. */
const CROSSED = new Set(['church', 'church-towers']);

/** Default share of the height taken by the masonry body when the record gives no body top. */
const BODY_SHARE: Record<string, number> = {
  spire: 0.55,
  pyramid: 0.7,
  hipped: 0.7,
  helmet: 0.7,
  onion: 0.7,
  dome: 0.62,
};

/** Absolute heights of a part: start, body top, roof top. */
export function heights(lm: Landmark, p: LandmarkPart): { y0: number; body: number; top: number } {
  const g = lm.ground;
  const top = g + (p.roofTop ?? lm.height ?? Math.max(20, p.w * 3));
  const body = p.bodyTop !== undefined ? g + p.bodyTop : g + (top - g) * (BODY_SHARE[p.roof] ?? 1);
  return { y0: p.y0, body: Math.max(body, p.y0 + 1), top: Math.max(top, body) };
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
  // a turret never starts above the body it stands on (pipeline tests/test_landmark_support.py)
  const bottom = Math.min(p.turretBottom !== undefined ? lm.ground + p.turretBottom : body - 2.5, body);
  // the same places as the pipeline (landmarks/turrets.py `signs`): a pair stands at the two ends
  const all: [number, number][] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  const ends: [number, number][] = [
    [1, 0],
    [-1, 0],
  ];
  const corners = n === 2 ? ends : all.slice(0, Math.min(n, 4));
  // a turret ending below the body's top (a pylon beside a slab) keeps its cap in its own height
  const shaft = tip > body ? Math.max(bottom + 1, body + 0.25 * (tip - body)) : bottom + 0.6 * (tip - bottom);
  for (const [su, sv] of corners) {
    const c = shifted(f, (su * gw) / 2, (sv * gd) / 2);
    if (p.turretCap === 'onion') {
      // a copper turret: a short drum, a bulb and a spike
      const u = tip - bottom;
      const prof = [
        0.8, 0, 0.8, 0.22, 1.1, 0.25, 0.75, 0.32, 0.62, 0.4, 1.12, 0.52, 1.1, 0.6, 0.5, 0.72, 0.16, 0.8, 0,
        0.98,
      ];
      g.lathe(
        c,
        8,
        2 * r,
        2 * r,
        pairs(prof).map(([s, t]): [number, number] => [s, bottom + t * u]),
        look.roof,
      );
      g.lathe(c, 6, 0.5 * r, 0.5 * r, pairs([0, tip - 0.5, 1, tip - 0.2, 0, tip + 0.1]), GILT);
      continue;
    }
    if (p.turretCap === 'obelisk') {
      // a pedestal, a gilt collar and a slim obelisk with a gilt ball
      const u = tip - bottom;
      prism(g, c, 4, 2 * r, 2 * r, bottom, bottom + 0.3 * u, look.wall);
      prism(g, c, 4, 2.2 * r, 2.2 * r, bottom + 0.3 * u, bottom + 0.35 * u, look.trim);
      g.lathe(c, 4, 1.7 * r, 1.7 * r, pairs([1, bottom + 0.35 * u, 0.8, bottom + 0.44 * u]), GILT);
      g.lathe(
        c,
        4,
        1.25 * r,
        1.25 * r,
        pairs([1, bottom + 0.44 * u, 0.6, bottom + 0.87 * u]),
        look.wall,
        true,
      );
      g.lathe(c, 6, 0.9 * r, 0.9 * r, pairs([0.3, bottom + 0.86 * u, 1, bottom + 0.92 * u, 0, tip]), GILT);
      continue;
    }
    prism(g, c, 8, 2 * r, 2 * r, bottom, shaft, look.wall);
    g.lathe(c, 8, 2 * r, 2 * r, pairs([1.12, shaft, 0, tip]), look.roof);
    g.lathe(c, 6, 0.4 * r, 0.4 * r, pairs([0, tip - 0.35, 1, tip, 0, tip + 0.35]), GILT);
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

/** Small turrets growing out of a spire half way up (Týn), on its diagonal faces: a corbel leads from the
 * spire to the shaft, which stands half in the spire's face as wide as the spire is at that height. (At one
 * distance from the axis they hung in the air round the narrower upper spire, user 2026-12-24.) */
function spirelets(
  g: Geom,
  f: Frame,
  p: LandmarkPart,
  lm: Landmark,
  spire: { w: number; from: number; to: number },
  look: Look,
): void {
  if (!p.spirelets) return;
  const [n, from, tip, dia] = p.spirelets;
  const y0 = lm.ground + (from ?? tip - 8);
  const y1 = lm.ground + tip;
  const eave = y0 + 0.3 * (y1 - y0);
  const half = (y: number): number => (spire.w / 2) * spireScale((y - spire.from) / (spire.to - spire.from));
  const r = half(eave) + 0.3 * dia;
  const drop = 0.9 * dia;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n + Math.PI / 4;
    const at = (q: number): Frame => shifted(f, q * Math.cos(a), q * Math.sin(a));
    const c = at(r);
    // the corbel: rings that widen from a point on the spire's face
    g.lathe(
      at(half(y0 - drop) + 0.1 * dia),
      8,
      dia,
      dia,
      pairs([0, y0 - drop, 0.45, y0 - 0.45 * drop]),
      look.trim,
    );
    g.lathe(
      c,
      8,
      dia,
      dia,
      pairs([0.35, y0 - 0.6 * drop, 0.8, y0 - 0.2 * drop, 1.12, y0, 1.12, y0 + 0.2]),
      look.trim,
    );
    prism(g, c, 8, dia, dia, y0, eave, look.wall);
    g.lathe(c, 8, dia, dia, pairs([1.12, eave, 0, y1]), look.roof);
    g.lathe(c, 6, 0.2 * dia, 0.2 * dia, pairs([0, y1 - 0.35, 1, y1, 0, y1 + 0.35]), GILT);
  }
}

/** The sides of a regular tower plan (as geom.lathe lays them) as wall frames, seen from outside. */
export function towerWalls(f: Frame, sides: number, w: number, d: number): Wall[] {
  const k = 1 / Math.cos(Math.PI / sides);
  const at = (i: number): { x: number; z: number } => {
    const a = (2 * Math.PI * i) / sides + Math.PI / sides;
    const u = Math.cos(a) * (w / 2) * k;
    const v = Math.sin(a) * (d / 2) * k;
    return { x: f.x + u * f.rx + v * f.fx, z: f.z + u * f.rz + v * f.fz };
  };
  return Array.from({ length: sides }, (_, i) => {
    const a = at(i);
    const b = at(i + 1);
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const mx = (a.x + b.x) / 2 - f.x;
    const mz = (a.z + b.z) / 2 - f.z;
    let nx = -(b.z - a.z) / L;
    let nz = (b.x - a.x) / L;
    if (nx * mx + nz * mz < 0) [nx, nz] = [-nx, -nz];
    return { ax: a.x, az: a.z, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L, nx, nz, L };
  });
}

/** What a church tower or a drum shows when its record says no more: stages between cornices with corner
 * strips, small windows below and a tall louvred opening to the bells on top; a drum has tall windows. */
export function churchTiers(lm: Landmark, p: LandmarkPart, y0: number, body: number, sides: number): Tier[] {
  const lo = y0 - lm.ground;
  const hi = body - 0.55 - lm.ground;
  const h = hi - lo;
  const w = sides === 4 ? Math.min(p.w, p.d) : (Math.PI * (p.drum?.[1] ?? p.w)) / sides;
  const gothic = lm.window === 'lancet';
  if (h < 3 || w < 1.2) return [];
  if (sides > 4) {
    // (one window a side; a many-sided drum stands for a round one)
    const ow = Math.min(0.5 * w, 2.4);
    const oh = Math.min(0.62 * h, 3.4 * ow);
    const shaft = Math.min(0.3, 0.09 * w);
    return [
      {
        from: lo,
        to: hi,
        kind: gothic ? 'lancet' : 'arch',
        w: ow,
        h: oh,
        sill: 0.55 * (h - oh),
        order: 'pilaster',
        shaft,
        cornice: 0.35,
      },
    ];
  }
  const n = Math.min(4, Math.max(1, Math.round(h / 10)));
  const out: Tier[] = [];
  for (let i = 0; i < n; i++) {
    const a = lo + (h * i) / n;
    const b = lo + (h * (i + 1)) / n;
    const top = i === n - 1;
    const sh = b - a;
    const ow = top ? Math.min(0.34 * w, 2.8) : Math.min(0.17 * w, 1.3);
    const oh = Math.min((top ? 0.66 : 0.34) * sh, (gothic ? 3.6 : 3) * ow);
    out.push({
      from: a,
      to: b,
      kind: gothic ? 'lancet' : top ? 'louvre' : 'arch',
      w: ow,
      h: oh,
      sill: 0.5 * (sh - oh),
      order: 'pilaster',
      shaft: Math.min(0.55, 0.075 * w),
      cornice: top ? undefined : 0.3,
    });
  }
  return out;
}

/** What side `i` of a tower shows of a tier that alternates (`every`). */
function onSide(t: Tier, i: number): Tier {
  if (!t.every) return t;
  return i % t.every === 0 ? { ...t, statues: undefined } : { ...t, kind: 'none' };
}

/** A gilt ball and cross on the very top. */
function finial(g: Geom, f: Frame, tip: number, k: number, cross: boolean): void {
  // it stands inside the published height: the ball sits a little below the tip of the roof
  const y = tip - (cross ? 2.3 : 0.85) * k;
  g.lathe(
    f,
    8,
    0.8 * k,
    0.8 * k,
    pairs([0.3, y - 0.5 * k, 0.35, y, 1, y + 0.25 * k, 1, y + 0.55 * k, 0.3, y + 0.8 * k, 0, y + 0.85 * k]),
    GILT,
  );
  if (!cross) return;
  g.beam({ x: f.x, y: y + 0.7 * k, z: f.z }, { x: f.x, y: tip, z: f.z }, 0.14 * k, GILT);
  g.beam(
    { x: f.x - 0.45 * k * f.rx, y: y + 1.75 * k, z: f.z - 0.45 * k * f.rz },
    { x: f.x + 0.45 * k * f.rx, y: y + 1.75 * k, z: f.z + 0.45 * k * f.rz },
    0.14 * k,
    GILT,
  );
}

/** A tower: body (with a gate passage), cornice, gallery, roof, turrets, finial, clocks, openings. */
export function tower(
  G: LandmarkGeoms,
  lm: Landmark,
  p: LandmarkPart,
  look: Look,
  style: string,
  tallest = false,
): void {
  const g = G.main;
  const f = frame(p.x, p.z, p.az);
  const sides = p.sides ?? sidesOf(p.plan);
  const h = heights(lm, p);
  const { y0, top } = h;
  if (p.roof === 'cross') return cross(g, f, y0, top, look.roof);
  // staged towers: the body ends where the first stage starts; the last stage carries the roof
  const st = p.stages ?? [];
  const body = st.length ? Math.max(y0 + 1, lm.ground + st[0]![2]) : h.body;
  if (p.drum) {
    prism(g, f, p.drum[0], p.drum[1], p.drum[1], y0, body, look.wall);
  } else if (p.passage && sides === 4) {
    const [pw, ph] = p.passage;
    const wide = Math.min(pw, p.w - 1);
    const crown = Math.min(lm.ground + ph, body - 1);
    archedBody(g, f, p.w, p.d, wide, y0, crown, body, look.wall, look.trim, p.passageRound);
  } else {
    prism(g, f, sides, p.w, p.d, y0, body, look.wall);
  }
  prism(g, f, sides, p.w, p.d, body - 0.5, body + CAP_LIFT, look.trim, 1.06); // cornice
  if (y0 <= lm.ground + 0.5 && !p.passage)
    prism(g, f, sides, p.w, p.d, y0, y0 + 1.2, shade(look.wall, 0.85), 1.04); // plinth
  if (p.battlements) {
    // a corbelled walk with merlons round the top
    const by = lm.ground + (p.gallery ?? body - lm.ground);
    const k = 1.08;
    prism(g, f, sides, p.w, p.d, by - 0.9, by - 0.45, shade(look.trim, 0.9), 1.04);
    prism(g, f, sides, p.w, p.d, by - 0.45, by, look.trim, k);
    if (by < body - 0.5) prism(g, f, sides, p.w, p.d, by, body, look.wall, k);
    battlements(g, towerWalls(f, sides, p.w * k, p.d * k), Math.max(by, body), p.battlements, look.wall);
  } else if (p.gallery !== undefined) {
    const gy = lm.ground + p.gallery;
    // the walk runs between the turrets where the gallery's size is known
    const gw = p.extra?.gallery_w_m;
    const gs = gw !== undefined ? Math.max(1.08, gw / p.w) : 1.2;
    prism(g, f, sides, p.w, p.d, gy - 0.35, gy, look.trim, gs);
    prism(g, f, sides, p.w, p.d, gy, gy + 1.1, shade(look.trim, 0.9), gs, false);
  }
  const lantern = p.lanternTop !== undefined ? lm.ground + p.lanternTop : undefined;
  if (st.length) {
    // the last stage carries the roof: a spire from its foot, or walls of its own when a tier is painted
    // on it (St Catherine's upper octagon was drawn as the spire, its windows hung in the air)
    const [, , la, lb] = st[st.length - 1]!;
    const walled = p.tiers?.some((t) => (t.from + t.to) / 2 >= la && (t.from + t.to) / 2 < lb) ?? false;
    for (let i = 0; i + (walled ? 0 : 1) < st.length; i++) {
      const [n, w, a, b] = st[i]!;
      prism(g, f, n, w, w, lm.ground + a, lm.ground + b, look.wall);
      prism(g, f, n, w, w, lm.ground + b - 0.4, lm.ground + b + CAP_LIFT, look.trim, 1.08);
    }
    const [n, w, a, b] = st[st.length - 1]!;
    roof(g, f, n, w, w, lm.ground + (walled ? b : a), top, p.roof, look.roof, lantern, look.ribs);
    spirelets(g, f, p, lm, { w, from: lm.ground + (walled ? b : a), to: top }, look);
  } else {
    // a dome narrower than its tower stands behind a walk
    const rw = p.extra?.roof_w_m ?? p.w;
    if (rw < p.w) prism(g, f, sides, p.w, p.d, body, body + 2 * CAP_LIFT, look.trim, 0.98);
    roof(g, f, sides, rw, (p.d * rw) / p.w, body, top, p.roof, look.roof, lantern, look.ribs);
    spirelets(g, f, p, lm, { w: Math.min(rw, p.d), from: body, to: top }, look);
  }
  if (p.roof === 'orb' && lantern !== undefined) cross(g, f, top - 0.15, lantern, shade(look.roof, 0.3));
  if (p.lucarnes && p.roof === 'flared') {
    const l = st[st.length - 1];
    sideDormers(g, f, l ? l[1] : p.w, l ? lm.ground + l[3] : body, top, look.roof);
  } else if (p.lucarnes) lucarnes(g, f, p.lucarnes, p.w, body, top, look.roof);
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
  const drum = p.drum ? { n: p.drum[0], w: p.drum[1], d: p.drum[1] } : { n: sides, w: p.w, d: p.d };
  const tiers =
    p.tiers ??
    (style === 'church' || CROSSED.has(lm.kind) || p.roof === 'dome'
      ? churchTiers(lm, p, y0, body, drum.n)
      : null);
  if (tiers) {
    // each tier on the wall that stands at its height: the body, or the stage above it
    const at = (t: Tier): [number, number, number] => {
      const mid = (t.from + t.to) / 2;
      const s = st.find(([, , a, b]) => mid >= a && mid < b) ?? st.filter(([, , a]) => mid >= a).pop();
      return s ? [s[0], s[1], s[1]] : [drum.n, drum.w, drum.d];
    };
    for (const t of tiers)
      towerWalls(f, ...at(t)).forEach((w, i) => paintTiers(G, w, lm.ground, [onSide(t, i)], look));
  }
  if (!tiers) openings(g, f, p.w, p.d, y0, body, sides === 4 || sides === 8 ? style : 'none', look);
  // a cross on churches, a gilt ball on other domes; only on a tip slender enough to carry it
  const kind = p.finial ?? (CROSSED.has(lm.kind) ? 'cross' : lm.kind === 'dome-building' ? 'ball' : 'none');
  const rise = lantern !== undefined ? lantern - top : top - body;
  const slender =
    lantern !== undefined || rise > 1.6 * Math.min(p.w, p.d) || p.roof === 'helmet' || p.roof === 'onion';
  if (kind !== 'none' && slender && p.roof !== 'flat' && !/^(square-dome|orb)$/.test(p.roof))
    finial(g, f, lantern ?? top, Math.min(1, Math.max(0.4, rise / 9)), kind === 'cross');
}
