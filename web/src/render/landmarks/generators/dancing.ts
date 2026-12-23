// The Dancing House: the round concrete tower on its pillar, the woven metal dome on it, and the office
// block with its waving rows of framed windows (outline and eaves of the IPR model, curated `outline`).
// The glass tower is in dancing-glass.ts. Shapes are our own, read off photos.
import { frame, shade } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import { balcony, ginger, gingerAt } from './dancing-glass';
import {
  boxWindow, cap, chord, edge, GLASS, groove, HEM_M, inset, OPEN_M, ring, ROW0_M, STEEL, STEP_M, TAU, wound,
  type Dance, type Pt,
} from './dancing-kit'; // prettier-ignore
import type { LandmarkGeoms } from './index';
import { pairs, prism, type Look } from './roofs';
import { face, outward, type Wall } from './wall';

const EAVE_M = 27.3;
const TOP_M = 32.6; // the glazed top floor behind the terrace
const SPACING_M = 2.95; // between the windows along the wall
const wave = (s: number, row: number) => 0.5 * Math.sin(s * 0.42 + row * 1.15);

function fred(G: LandmarkGeoms, d: Dance, look: Look): void {
  const g = G.main;
  const p = d.fred;
  const f = frame(p.x, p.z, 0);
  const y = (h: number) => d.lm.ground + h;
  const top = p.bodyTop ?? 31;
  const n = 40;
  const width = (h: number) => 0.95 + 0.05 * Math.min(1, Math.max(0, (h - HEM_M) / 16));
  const prof = [HEM_M, 10, 14, 22, top].flatMap((h) => [width(h), y(h)]);
  g.lathe(f, n, p.w, p.d, pairs(prof), look.wall);
  // the underside, the glazed café set back under it, and the thick pillar by the kerb
  for (let i = 0; i < n; i++) {
    const r = ((p.w / 2) * width(HEM_M)) / Math.cos(Math.PI / n);
    const a = (k: number) => (TAU * (k + 0.5)) / n;
    g.tri(
      { x: p.x, y: y(HEM_M), z: p.z },
      ring(p.x, p.z, r, a(i), y(HEM_M)),
      ring(p.x, p.z, r, a(i + 1), y(HEM_M)),
      shade(look.wall, 0.7),
    );
  }
  prism(g, frame(p.x + 2.2, p.z + 2.6, 0), 16, 6.4, 6.4, p.y0 - 0.3, y(HEM_M), GLASS);
  prism(g, frame(p.x - 1.4, p.z - 2.8, 0), 20, 2.5, 2.5, p.y0 - 0.3, y(HEM_M + 0.2), look.wall);
  // parapet, deck and railing of the terrace
  prism(g, f, n, p.w, p.d, y(top), y(top + 0.5), look.wall, 1.004);
  prism(g, f, n, p.w, p.d, y(top + 0.5), y(top + 0.52), shade(look.wall, 0.62), 0.96);
  for (let i = 0; i < n; i++) {
    const [a, b] = [(TAU * i) / n, (TAU * (i + 1)) / n];
    const r = (p.w / 2) * 0.97;
    G.near.beam(ring(p.x, p.z, r, a, y(top + 1.4)), ring(p.x, p.z, r, b, y(top + 1.4)), 0.07, STEEL);
    G.near.beam(ring(p.x, p.z, r, a, y(top + 0.4)), ring(p.x, p.z, r, a, y(top + 1.4)), 0.06, STEEL);
  }
  // six rows of windows, each a wave; none towards the block and the glass tower
  const free = (a: number, h: number, room: number): boolean => {
    const q = ring(p.x, p.z, p.w / 2 + 0.4, a, 0);
    const c = gingerAt(d, (h - HEM_M) / ((d.ginger.bodyTop ?? 34) - HEM_M));
    if (Math.hypot(q.x - c.x, q.z - c.z) < c.r + room) return false;
    // the balcony between the towers
    if (Math.abs(h - 18) < 3 && q.x > p.x + 2.6 && q.z < p.z) return false;
    return h > EAVE_M + 6 || !inside(d.outline, q.x, q.z, room);
  };
  const arc = p.w / 2;
  for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 13; i++) {
      const a = (TAU * (i + 0.18 * (row % 2))) / 13;
      const h = ROW0_M + (row + 1) * STEP_M + wave(a * arc, row);
      if (!free(a, h, 1.05)) continue;
      boxWindow(G, chord(p, arc * width(h) - 0.1, a, 1.7), 0.85, y(h), 0.42);
    }
    for (let i = 0; i < 2 * n; i++) {
      const [a, b] = [(TAU * i) / (2 * n), (TAU * (i + 1)) / (2 * n)];
      const h = (v: number) => ROW0_M + (row + 1) * STEP_M - 0.65 + wave(v * arc, row);
      if (i === 2 * n - 1 || !free((a + b) / 2, h(a), 0)) continue;
      const w = chord(p, arc * width(h(a)) + 0.03, (a + b) / 2, (TAU * arc) / (2 * n));
      groove(G.near, w, y(h(b)), y(h(a)), look.wall);
    }
  }
}

/** Whether (x, z) lies in the outline or within `room` of it. */
function inside(o: readonly Pt[], x: number, z: number, room: number): boolean {
  let hit = false;
  for (let i = 0; i < o.length; i++) {
    const [a, b] = [o[i]!, o[(i + 1) % o.length]!];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    const w = edge(a, b);
    const s = Math.min(w.L, Math.max(0, (x - w.ax) * w.ux + (z - w.az) * w.uz));
    if (Math.hypot(w.ax + s * w.ux - x, w.az + s * w.uz - z) < room) return true;
  }
  return hit;
}

/** Gentle bends of the outline drawn as curves. */
function smooth(p: Pt[]): Pt[] {
  const n = p.length;
  const dir = (i: number): Pt => {
    const w = edge(p[(i + n) % n]!, p[(i + 1) % n]!);
    return [w.ux, w.uz];
  };
  const tangent = (i: number, own: Pt): Pt => {
    const [a, b] = [dir(i - 1), dir(i)];
    if (a[0] * b[0] + a[1] * b[1] < 0.8) return own;
    const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  return p.flatMap((a, i) => {
    const b = p[(i + 1) % n]!;
    const own = dir(i);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ta, tb] = [tangent(i, own), tangent((i + 1) % n, own)];
    if (L < 2.5 || (ta === own && tb === own)) return [a];
    return Array.from({ length: 4 }, (_, k): Pt => {
      const t = k / 4;
      const [h0, h1] = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t];
      const [h2, h3] = [-2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2];
      return [0, 1].map((c) => h0 * a[c]! + h1 * L * ta[c]! + h2 * b[c]! + h3 * L * tb[c]!) as Pt;
    });
  });
}

function office(G: LandmarkGeoms, d: Dance, look: Look): void {
  const g = G.main;
  const y = (h: number) => d.lm.ground + h;
  const o = d.outline;
  const n = o.length;
  const walls = o.map((a, i) => edge(a, o[(i + 1) % n]!));
  const mid = (w: Wall): Pt => [w.ax + (w.ux * w.L) / 2, w.az + (w.uz * w.L) / 2];
  const hidden = walls.map((w) => Math.hypot(mid(w)[0] - d.fred.x, mid(w)[1] - d.fred.z) < d.fred.w / 2);
  const street = walls.map((w, i) => !hidden[i] && (w.nx < -0.7 || w.nz < -0.9));
  const low = inset(o, street.map((s) => (s ? 1.3 : 0))); // prettier-ignore
  const high = inset(o, street.map((s, i) => (s ? 1.9 : hidden[i] ? 1.1 : 0))); // prettier-ignore
  const lean = inset(o, street.map((s, i) => (s ? 2.7 : hidden[i] ? 1.1 : 0))); // prettier-ignore
  for (let i = 0; i < n; i++) {
    const w = walls[i]!;
    outward(G, w, () => {
      face(g, w, 0, w.L, 0, y(street[i] ? OPEN_M : -1), y(EAVE_M + 0.5), look.wall);
      face(g, { ...w, nx: -w.nx, nz: -w.nz }, 0, w.L, 0.25, y(EAVE_M), y(EAVE_M + 0.5), look.wall);
    });
    const lo = edge(low[i]!, low[(i + 1) % n]!);
    if (street[i])
      outward(G, lo, () => {
        face(g, lo, 0, lo.L, 0, y(-1), y(OPEN_M), GLASS);
        for (let s = 0; s < lo.L; s += 1.4) face(G.near, lo, s, s + 0.09, 0.03, y(0), y(OPEN_M), STEEL);
      });
    // the top floor: glass leaning in under a metal roof
    const [a, b] = [high[i]!, high[(i + 1) % n]!];
    const [c, e] = [lean[(i + 1) % n]!, lean[i]!];
    const v = (q: Pt, h: number) => ({ x: q[0], y: y(h), z: q[1] });
    g.quad(v(a, EAVE_M), v(b, EAVE_M), v(c, TOP_M), v(e, TOP_M), street[i] ? shade(GLASS, 1.6) : shade(look.wall, 0.8)); // prettier-ignore
    if (street[i]) {
      const m = Math.max(1, Math.round(w.L / 1.5));
      for (let k = 0; k <= m; k++) {
        const t = k / m;
        const mix = (p: Pt, q: Pt): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        G.near.beam(v(mix(a, b), EAVE_M), v(mix(e, c), TOP_M), 0.09, STEEL);
      }
    }
  }
  cap(g, o, y(EAVE_M), shade(look.roof, 0.8));
  cap(g, o, y(OPEN_M), shade(look.wall, 0.7), true);
  cap(g, wound([...lean]), y(TOP_M), look.roof);
  // the waving rows of windows and the grooves between them, counted along each street front
  for (let i = 0; i < n; i++) {
    if (!street[i] || street[(i + n - 1) % n]) continue;
    const run: { w: Wall; at: number }[] = [];
    let L = 0;
    for (let k = i; street[k % n] && k < i + n; k++) {
      run.push({ w: walls[k % n]!, at: L });
      L += walls[k % n]!.L;
    }
    windowsAlong(G, d, look, run, L);
  }
}

function windowsAlong(
  G: LandmarkGeoms,
  d: Dance,
  look: Look,
  run: readonly { w: Wall; at: number }[],
  L: number,
): void {
  const y = (h: number) => d.lm.ground + h;
  const at = (s: number) => run[run.filter((r) => r.at <= s).length - 1] ?? run[0]!;
  const top = d.ginger.bodyTop ?? 34;
  const clear = (w: Wall, s: number, h: number, room: number): boolean => {
    const [x, z] = [w.ax + w.ux * s + w.nx * 0.3, w.az + w.uz * s + w.nz * 0.3];
    if (Math.hypot(x - d.fred.x, z - d.fred.z) < d.fred.w / 2 + room) return false;
    const c = gingerAt(d, Math.max(0, (h - HEM_M) / (top - HEM_M)));
    return Math.hypot(x - c.x, z - c.z) > c.r + room;
  };
  const cols = Math.max(1, Math.round((L - 0.6) / SPACING_M));
  for (let i = 0; i < cols; i++) {
    const s = 0.3 + ((L - 0.6) * (i + 0.5)) / cols;
    const { w, at: s0 } = at(s);
    for (let row = 0; row < 6; row++) {
      const h = ROW0_M + row * STEP_M + (row ? wave(s, row) : 0);
      if (clear(w, s - s0, h, 1) && clear(w, s - s0, h + 2.3, 1)) boxWindow(G, w, s - s0, y(h), 0.3);
    }
    // round pillars in the open ground floor
    if (i % 3 === 1 && clear(w, s - s0, HEM_M, 1.2)) {
      const f = frame(w.ax + w.ux * (s - s0) - w.nx * 0.75, w.az + w.uz * (s - s0) - w.nz * 0.75, 0);
      prism(G.main, f, 16, 1.15, 1.15, y(-0.5), y(OPEN_M + 0.1), look.wall);
    }
  }
  for (const { w, at: s0 } of run)
    for (let row = 0; row < 7; row++) {
      const m = Math.max(1, Math.round(w.L / 0.7));
      for (let k = 0; k < m; k++) {
        const [a, b] = [(w.L * k) / m, (w.L * (k + 1)) / m];
        const h = (s: number) => ROW0_M + row * STEP_M - 0.65 + (row ? wave(s0 + s, row) : 0);
        if (h(a) > EAVE_M - 0.2 || !clear(w, (a + b) / 2, h(a), 0)) continue;
        groove(
          G.near,
          { ...w, ax: w.ax + w.ux * a, az: w.az + w.uz * a, L: b - a },
          y(h(a)),
          y(h(b)),
          look.wall,
        );
      }
    }
}

/** The dome woven of twisted metal bands, open to the sky, with loose ends. */
function medusa(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const y0 = p.y0 + 0.4;
  const H = lm.ground + (p.roofTop ?? 36) - y0;
  const R = p.w / 2;
  const n = 14;
  const at = (t: number, a: number, k = 1) => ring(p.x, p.z, R * k * Math.cos(t * 1.45) * (1 + 0.16 * Math.sin(3 * t)), a, y0 + k * H * Math.sin(t * 1.5)); // prettier-ignore
  for (const turn of [0.9, -1.1])
    for (let i = 0; i < n; i++) {
      const a = (TAU * i) / n;
      for (let j = 0; j < 5; j++) {
        const [t0, t1] = [j / 5, (j + 1) / 5];
        const c = shade(look.roof, 0.55 + 0.35 * ((i * 5) % 3));
        (j % 2 ? G.near : G.main).beam(at(t0, a + turn * t0), at(t1, a + turn * t1), 0.2, c);
      }
    }
  for (let i = 0; i < 13; i++) {
    const a = (TAU * i) / 13 + 0.3 * (i % 2);
    const t = 0.35 + 0.07 * (i % 5);
    G.near.beam(at(t, a), at(t + 0.2, a + 0.45, 1.25 + 0.05 * (i % 3)), 0.16, shade(look.roof, 0.8));
  }
}

export function dancingHouse(G: LandmarkGeoms, lm: Landmark, look: Look): void {
  const by = (role: string) => lm.parts.find((p) => p.role === role);
  const [f, g, m] = [by('fred'), by('ginger'), by('medusa')];
  const outline = lm.parts.find((p) => p.outline)?.outline;
  if (!f || !g) return;
  const d: Dance = { lm, fred: f, ginger: g, outline: outline ? smooth(wound(outline)) : [] };
  if (outline) office(G, d, look);
  fred(G, d, look);
  ginger(G, d, look);
  if (m) medusa(G, lm, m, look);
  balcony(G, d, look);
}
