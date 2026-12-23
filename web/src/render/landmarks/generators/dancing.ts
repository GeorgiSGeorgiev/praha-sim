// The Dancing House: the concrete tower on its pillar with windows in projecting frames, the glass tower
// pinched at a waist with its skirt on slanted legs, the woven metal dome, and the waving windows of the
// office block (its walls and roofs are the record's `body`). Sizes come from the record, the shapes are
// our own, read off photos.
import { frame, Geom, rgb, shade, type Rgb } from '../geom';
import { body } from './body';
import type { LandmarkGeoms } from './index';
import type { Landmark, LandmarkPart } from '../types';
import { pairs, prism, type Look } from './roofs';
import { block, column, face, type Wall } from './wall';

const DARK: Rgb = [0.03, 0.04, 0.05];
const GLASS: Rgb = [0.05, 0.075, 0.085];
const FRAME: Rgb = [0.2, 0.22, 0.23];
const STEEL: Rgb = [0.4, 0.42, 0.43];
const OPEN_M = 4.5; // the open ground floor under the towers
const TAU = 2 * Math.PI;

const ring = (x: number, z: number, r: number, a: number, y: number) => ({
  x: x + r * Math.cos(a),
  y,
  z: z + r * Math.sin(a),
});

/** The wall frame of a window `w` wide on a round tower at angle `a`. */
function chord(p: { x: number; z: number }, r: number, a: number, w: number): Wall {
  const [nx, nz] = [Math.cos(a), Math.sin(a)];
  const [ux, uz] = [nz, -nx];
  return { ax: p.x + r * nx - (w / 2) * ux, az: p.z + r * nz - (w / 2) * uz, ux, uz, nx, nz, L: w };
}

/** A window in a frame standing out of the wall. */
function boxWindow(
  G: LandmarkGeoms,
  w: Wall,
  s: number,
  ww: number,
  y0: number,
  y1: number,
  d: number,
): void {
  block(G.main, w, s - ww / 2, s + ww / 2, d, y0, y1, FRAME);
  face(G.main, w, s - ww / 2 + 0.2, s + ww / 2 - 0.2, d + 0.03, y0 + 0.2, y1 - 0.2, GLASS);
  face(G.near, w, s - 0.05, s + 0.05, d + 0.06, y0 + 0.2, y1 - 0.2, STEEL);
}

function fred(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const f = frame(p.x, p.z, 0);
  const y = (h: number) => lm.ground + h;
  const top = p.bodyTop ?? 31;
  const n = 32;
  const prof = [0.86, OPEN_M, 0.95, OPEN_M + 0.9, 0.97, 12, 1, 22, 1, top];
  g.lathe(f, n, p.w, p.d, pairs(prof.map((v, i) => (i % 2 ? y(v) : v))), look.wall);
  // the underside, the glazed café set back under it, and the pillar by the kerb
  for (let i = 0; i < n; i++) {
    const [a, b] = [(TAU * i) / n, (TAU * (i + 1)) / n];
    const r = (p.w / 2) * 0.86;
    g.tri(
      { x: p.x, y: y(OPEN_M), z: p.z },
      ring(p.x, p.z, r, a, y(OPEN_M)),
      ring(p.x, p.z, r, b, y(OPEN_M)),
      shade(look.wall, 0.8),
    );
  }
  const back = { ...f, x: p.x + 1.9, z: p.z + 2.1 };
  prism(g, back, 16, 6.2, 6.2, p.y0, y(OPEN_M), GLASS);
  prism(g, { ...f, x: p.x - 1.2, z: p.z - 2.6 }, 16, 2, 2, p.y0, y(OPEN_M + 0.2), look.wall);
  // parapet, deck and railing of the terrace
  prism(g, f, n, p.w, p.d, y(top), y(top + 0.5), shade(look.wall, 1.04), 1.012);
  prism(g, f, n, p.w, p.d, y(top + 0.5), y(top + 0.52), shade(look.wall, 0.62), 0.96);
  for (let i = 0; i < n; i++) {
    const [a, b] = [(TAU * i) / n, (TAU * (i + 1)) / n];
    const r = (p.w / 2) * 0.99;
    G.near.beam(ring(p.x, p.z, r, a, y(top + 1.4)), ring(p.x, p.z, r, b, y(top + 1.4)), 0.07, STEEL);
    G.near.beam(ring(p.x, p.z, r, a, y(top + 0.4)), ring(p.x, p.z, r, a, y(top + 1.4)), 0.06, STEEL);
  }
  // seven rows of ten windows, each row a wave of its own; none towards the block and the glass tower
  const rows = 7;
  const step = (top - OPEN_M - 1.6) / rows;
  for (let row = 0; row < rows; row++)
    for (let i = 0; i < 12; i++) {
      const a = (TAU * (i + 0.5 * (row % 2) * 0.35)) / 12;
      const east = Math.cos(a);
      const south = Math.sin(a);
      if (east > 0.55 || south > 0.8) continue;
      const h = OPEN_M + 1.7 + row * step + 0.42 * Math.sin(3 * a + row * 1.3);
      const w = chord(p, (p.w / 2) * 0.955 + 0.012 * h - 0.15, a, 1.7);
      boxWindow(G, w, 0.85, 1.7, y(h), y(h + 2.15), 0.5);
    }
}

/** Radius share of the glass tower at a height share (0 the skirt's hem, 1 the top). */
const GINGER = pairs([1.42, 0, 1.2, 0.1, 0.98, 0.24, 0.8, 0.4, 0.74, 0.52, 0.8, 0.68, 0.92, 0.85, 1.02, 1]);
function gingerAt(t: number): number {
  for (let i = 1; i < GINGER.length; i++) {
    const [s0, t0] = GINGER[i - 1]!;
    const [s1, t1] = GINGER[i]!;
    if (t <= t1) return s0 + ((s1 - s0) * (t - t0)) / (t1 - t0);
  }
  return 1;
}

function ginger(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const top = p.bodyTop ?? 34;
  const y = (h: number) => lm.ground + h;
  const at = (t: number) => y(OPEN_M + t * (top - OPEN_M));
  const n = 24;
  const pane = shade(look.trim, 0.34);
  // the skirt leans out over the crossing: its hem stands north-east of the top
  const cx = (t: number) => p.x + 1.3 * Math.max(0, 1 - t / 0.5) ** 2;
  const cz = (t: number) => p.z - 1.7 * Math.max(0, 1 - t / 0.5) ** 2;
  const q = (i: number, t: number, k = 1) =>
    ring(cx(t), cz(t), (p.w / 2) * gingerAt(t) * k, (TAU * i) / n + t * 0.5, at(t));
  const m = 16;
  for (let j = 0; j < m; j++) {
    const [t0, t1] = [j / m, (j + 1) / m];
    const floor = j % 2 === 0;
    for (let i = 0; i < n; i++) {
      // panes catch the sky differently; every second band is a pale floor slab behind the glass
      const k = 0.82 + 0.42 * (((i * 7 + j * 5) % 11) / 10);
      g.quad(q(i + 1, t0), q(i, t0), q(i, t1), q(i + 1, t1), shade(pane, k));
      if (floor) {
        const e = 0.18 / m;
        g.quad(
          q(i + 1, t0, 1.006),
          q(i, t0, 1.006),
          q(i, t0 + e, 1.006),
          q(i + 1, t0 + e, 1.006),
          shade(look.wall, 0.8),
        );
      }
      if (i % 2 === 0) G.near.beam(q(i, t0, 1.02), q(i, t1, 1.02), 0.1, STEEL);
    }
  }
  // the glass sheets run a little past the roof; the roof lies inside them
  for (let i = 0; i < n; i++) {
    const up = (v: { x: number; y: number; z: number }) => ({ ...v, y: v.y + 0.8 });
    g.quad(q(i + 1, 1), q(i, 1), up(q(i, 1)), up(q(i + 1, 1)), shade(pane, 1.25));
    g.quad(q(i, 1, 0.98), q(i + 1, 1, 0.98), up(q(i + 1, 1)), up(q(i, 1)), shade(pane, 1.05));
    g.tri({ x: cx(1), y: at(1), z: cz(1) }, q(i + 1, 1), q(i, 1), look.roof);
    g.tri({ x: cx(0), y: at(0), z: cz(0) }, q(i, 0), q(i + 1, 0), shade(look.wall, 0.6));
  }
  // the dark glazed core and the slanted concrete legs in pairs
  prism(g, frame(cx(0) + 0.6, cz(0) + 1.4, 0), 16, 7, 7, p.y0, at(0), GLASS);
  for (let i = 0; i < 9; i++) {
    const a = -2.75 + (i * 3.1) / 8;
    const lean = (i % 2 ? 1 : -1) * 0.22;
    const foot = ring(cx(0), cz(0), 4.9 + 0.4 * (i % 2), a + lean, p.y0 - 0.3);
    g.beam(foot, ring(cx(0.06), cz(0.06), (p.w / 2) * 1.12, a, at(0.05)), 0.62, shade(look.wall, 0.95));
  }
}

/** The dome woven of twisted metal bands, open to the sky, with a few loose ends. */
function medusa(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const y0 = p.y0 + 0.4;
  const H = lm.ground + (p.roofTop ?? 36) - y0;
  const R = p.w / 2;
  const n = 14;
  const at = (t: number, a: number, k = 1) =>
    ring(
      p.x,
      p.z,
      R * k * Math.cos(t * 1.45) * (1 + 0.16 * Math.sin(3 * t)),
      a,
      y0 + k * H * Math.sin(t * 1.5),
    );
  for (const turn of [0.9, -1.1])
    for (let i = 0; i < n; i++) {
      const a = (TAU * i) / n;
      for (let j = 0; j < 5; j++) {
        const [t0, t1] = [j / 5, (j + 1) / 5];
        (j % 2 ? G.near : G.main).beam(
          at(t0, a + turn * t0),
          at(t1, a + turn * t1),
          0.2,
          shade(look.roof, 0.55 + 0.35 * ((i * 5) % 3)),
        );
      }
    }
  for (let i = 0; i < 9; i++) {
    const a = (TAU * i) / 9 + 0.3 * (i % 2);
    G.near.beam(at(0.55, a), at(0.75, a + 0.35, 1.3), 0.14, shade(look.roof, 0.8));
  }
}

/** Waving rows of framed windows and dark ground-floor glass between columns on the block's street walls. */
function blockWindows(
  G: LandmarkGeoms,
  lm: Landmark,
  p: LandmarkPart,
  look: Look,
  towers: LandmarkPart[],
): void {
  let run = 0;
  for (const [x0, z0, t0, x1, z1, t1, b0] of (p.walls ?? []) as number[][]) {
    if (b0! > lm.ground + 1 || Math.min(t0!, t1!) < lm.ground + 20) continue;
    const L = Math.hypot(x1! - x0!, z1! - z0!);
    // the pipeline's walls run so that (dz, -dx) points outwards
    const [ux, uz] = [(x1! - x0!) / L, (z1! - z0!) / L];
    const w: Wall = { ax: x1!, az: z1!, ux: -ux, uz: -uz, nx: uz, nz: -ux, L };
    if (L < 1.6 || !(w.nx < -0.7 || w.nz < -0.9)) continue;
    const clear = (s: number) =>
      towers.every((q) => Math.hypot(w.ax + s * w.ux - q.x, w.az + s * w.uz - q.z) > q.w / 2 + 1);
    const y = (h: number) => lm.ground + h;
    const top = Math.min(t0!, t1!) - lm.ground;
    face(G.main, w, 0, L, 0.05, y(0.2), y(3.9), GLASS);
    block(G.main, w, 0, L, 0.22, y(3.9), y(4.5), look.wall);
    const cols = Math.max(1, Math.round(L / 3.1));
    for (let i = 0; i < cols; i++) {
      const s = (L * (i + 0.5)) / cols;
      if (!clear(s)) continue;
      if (i % 2 === 0) column(G.main, w, s, 0.5, y(0), y(3.95), look.wall);
      for (let row = 0; row < 6; row++) {
        const h = 5.4 + row * ((top - 6) / 6) + 0.42 * Math.sin((run + s) * 0.55 + row * 1.2);
        boxWindow(G, w, s, 1.6, y(h), y(h + 2), 0.28);
        // the grooves of the waving plaster
        const [a, b] = [s - L / cols / 2, s + L / cols / 2];
        face(G.near, w, a, b, 0.02, y(h - 0.55), y(h - 0.47), shade(look.wall, 0.72));
      }
    }
    run += L;
  }
}

/** The balcony between the towers, on two slanted struts. */
function balcony(g: Geom, lm: Landmark, a: LandmarkPart, b: LandmarkPart, look: Look): void {
  const y = lm.ground + 17.4;
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const l = Math.hypot(dx, dz) || 1;
  const [ux, uz] = [dx / l, dz / l];
  const out = uz * dx - ux * dz >= 0 && ux > 0 ? [uz, -ux] : [-uz, ux];
  const mid = {
    x: a.x + ux * (a.w / 2 + 1.4) + out[0]! * 2.6,
    z: a.z + uz * (a.w / 2 + 1.4) + out[1]! * 2.6,
  };
  const f = { x: mid.x, z: mid.z, fx: out[0]!, fz: out[1]!, rx: ux, rz: uz };
  g.box(f, 5.4, 4.4, y, y + 0.7, look.wall);
  g.box(f, 5.5, 4.5, y + 1.6, y + 1.7, STEEL);
  for (const k of [-1.6, 1.6])
    g.beam(
      { x: mid.x + ux * k, y, z: mid.z + uz * k },
      { x: mid.x + ux * k * 0.5 - out[0]! * 3, y: y - 4.4, z: mid.z + uz * k * 0.5 - out[1]! * 3 },
      0.4,
      look.wall,
    );
}

export function dancingHouse(G: LandmarkGeoms, lm: Landmark, look: Look): void {
  const by = (role: string) => lm.parts.find((p) => p.role === role);
  const [f, g] = [by('fred'), by('ginger')];
  for (const p of lm.parts) {
    if (p.type === 'body') {
      body(G, lm, p, { ...look, roof: rgb('#A9B0AE', '#A9B0AE') });
      blockWindows(
        G,
        lm,
        p,
        look,
        [f, g].filter((q) => q !== undefined),
      );
      for (const a of p.areas ?? []) mullions(G.near, a.walls);
    } else if (p.role === 'fred') fred(G, lm, p, look);
    else if (p.role === 'ginger') ginger(G, lm, p, look);
    else if (p.role === 'medusa') medusa(G, lm, p, look);
  }
  if (f && g) balcony(G.main, lm, f, g, look);
}

/** Glazing bars of the top floor. */
function mullions(g: Geom, walls: number[][]): void {
  for (const [x0, z0, t0, x1, z1, t1, b0, b1] of walls as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ][]) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (Math.min(t0 - b0, t1 - b1) < 2) continue;
    const n = Math.max(1, Math.round(L / 1.3));
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      const [x, z] = [x0 + (x1 - x0) * k, z0 + (z1 - z0) * k];
      g.beam({ x, y: b0 + (b1 - b0) * k, z }, { x, y: t0 + (t1 - t0) * k, z }, 0.1, DARK);
    }
  }
}
