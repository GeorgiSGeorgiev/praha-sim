// Draped figures and the pieces of composed memorials: robes with folds, a horse and rider, reclining and
// standing groups, slabs, drums, steps, pedestals, balustrades, columns. Our own plain shapes placed by
// the curated record (`pieces`); the masses and their places follow the monument, never its sculpture.
import { shade, shifted, type Frame, type Geom, type Rgb } from '../geom';
import type { MonumentPiece } from '../types';
import { prism, type Look } from './roofs';

/** One ring of a draped shell: half widths across and front to back, height, and its shift (u, v). */
export type Ring = readonly [ru: number, rv: number, y: number, du?: number, dv?: number];

export function turned(f: Frame, deg: number): Frame {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return {
    ...f,
    rx: f.rx * c + f.fx * s,
    rz: f.rz * c + f.fz * s,
    fx: f.fx * c - f.rx * s,
    fz: f.fz * c - f.rz * s,
  };
}

/** A closed shell through rings, with `folds` ridges of cloth of the given depth fading upwards. */
export function shell(
  g: Geom,
  f: Frame,
  rings: readonly Ring[],
  col: Rgb,
  folds = 0,
  depth = 0.1,
  n = 14,
): void {
  const p = (k: number, i: number) => {
    const [ru, rv, y, du = 0, dv = 0] = rings[k]!;
    const a = (2 * Math.PI * i) / n;
    const m = 1 + (folds > 0 ? depth * (1 - k / rings.length) * Math.cos(folds * a + 0.7 * k) : 0);
    const u = du + ru * m * Math.cos(a);
    const v = dv + rv * m * Math.sin(a);
    return { x: f.x + u * f.rx + v * f.fx, y, z: f.z + u * f.rz + v * f.fz };
  };
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < n; i++) {
      const lit = folds > 0 && Math.cos(folds * ((2 * Math.PI * (i + 0.5)) / n) + 0.7 * k) < 0 ? 0.82 : 1;
      g.quad(p(k, i + 1), p(k, i), p(k + 1, i), p(k + 1, i + 1), shade(col, lit));
    }
}

function ball(g: Geom, f: Frame, y: number, r: number, col: Rgb, n = 8, tall = 1): void {
  const rings: Ring[] = [];
  for (let k = 0; k <= 5; k++) {
    const t = (Math.PI * k) / 5;
    rings.push([
      Math.max(0.001, r * Math.sin(t)),
      Math.max(0.001, r * Math.sin(t)),
      y - r * tall * Math.cos(t),
    ]);
  }
  shell(g, f, rings, col, 0, 0, n);
}

/** A standing figure in a robe, feet at y, height h; `train` lets the cloak run out behind it. */
export function draped(g: Geom, f: Frame, y: number, h: number, col: Rgb, train = 0): void {
  const w = 0.15 * h;
  const t = train * h;
  shell(
    g,
    f,
    [
      [w * (1.15 + 0.5 * train), w * 0.95 + 0.5 * t, y, 0, -0.45 * t],
      [w * (1.02 + 0.2 * train), w * 0.82 + 0.26 * t, y + 0.12 * h, 0, -0.24 * t],
      [w * 0.92, w * 0.7 + 0.08 * t, y + 0.32 * h, 0, -0.08 * t],
      [w * 0.84, w * 0.6, y + 0.56 * h],
      [w * 0.95, w * 0.62, y + 0.72 * h],
      [w * 0.98, w * 0.56, y + 0.79 * h],
      [w * 0.5, w * 0.4, y + 0.835 * h],
      [w * 0.24, w * 0.24, y + 0.86 * h],
    ],
    col,
    5,
    0.14,
  );
  // arms under the cloak, bent to the front
  for (const s of [-1, 1]) {
    const a = shifted(f, s * w * 0.86, 0);
    const b = shifted(f, s * w * 0.92, w * 0.3);
    const c = shifted(f, s * w * 0.25, w * 0.86);
    g.beam({ ...a, y: y + 0.77 * h }, { ...b, y: y + 0.58 * h }, 0.4 * w, col);
    g.beam({ ...b, y: y + 0.59 * h }, { ...c, y: y + 0.63 * h }, 0.3 * w, shade(col, 0.92));
  }
  const head = shifted(f, 0, 0.1 * w);
  ball(g, { ...f, x: head.x, z: head.z }, y + 0.925 * h, 0.062 * h, shade(col, 1.06), 8, 1.2);
}

/** A low heap of cloth and bodies: half sizes a (across), b (front to back), height h. */
function mound(g: Geom, f: Frame, y: number, a: number, b: number, h: number, col: Rgb): void {
  shell(
    g,
    f,
    [
      [a, b, y],
      [0.93 * a, 0.92 * b, y + 0.3 * h, 0.03 * a],
      [0.72 * a, 0.7 * b, y + 0.68 * h, 0.08 * a],
      [0.42 * a, 0.4 * b, y + 0.93 * h, 0.12 * a],
      [0.01, 0.01, y + h, 0.14 * a],
    ],
    col,
    7,
    0.16,
    22,
  );
}

/** A figure leaning or lying: a body from the feet to the raised shoulders, and a head. */
function lying(g: Geom, f: Frame, y: number, h: number, col: Rgb): void {
  const seg: [number, number, number][] = [
    [-0.55, 0.08, 0.09],
    [-0.25, 0.14, 0.13],
    [0.05, 0.16, 0.15],
    [0.3, 0.3, 0.15],
    [0.42, 0.42, 0.1],
  ];
  for (let i = 0; i + 1 < seg.length; i++) {
    const [u0, y0, r0] = seg[i]!;
    const [u1, y1, r1] = seg[i + 1]!;
    const a = shifted(f, u0 * h, 0);
    const b = shifted(f, u1 * h, 0);
    g.beam({ ...a, y: y + y0 * h }, { ...b, y: y + y1 * h }, (r0 + r1) * h, i % 2 ? shade(col, 0.9) : col);
  }
  const n = shifted(f, 0.4 * h, 0);
  const c = shifted(f, 0.5 * h, 0);
  g.beam({ ...n, y: y + 0.42 * h }, { ...c, y: y + 0.52 * h }, 0.08 * h, col); // neck
  ball(g, { ...f, x: c.x, z: c.z }, y + 0.52 * h, 0.07 * h, shade(col, 1.06));
}

/** A seated or crouching figure: a broad lap, the trunk and a bowed head. */
function seated(g: Geom, f: Frame, y: number, h: number, col: Rgb): void {
  shell(
    g,
    f,
    [
      [0.33 * h, 0.36 * h, y, 0, 0.06 * h],
      [0.3 * h, 0.34 * h, y + 0.3 * h, 0, 0.06 * h],
      [0.24 * h, 0.2 * h, y + 0.46 * h, 0, -0.02 * h],
      [0.23 * h, 0.16 * h, y + 0.7 * h],
      [0.1 * h, 0.09 * h, y + 0.8 * h, 0, 0.03 * h],
    ],
    col,
    5,
    0.13,
  );
  const c = shifted(f, 0, 0.07 * h);
  ball(g, { ...f, x: c.x, z: c.z }, y + 0.89 * h, 0.1 * h, shade(col, 1.06), 8, 1.15);
}

/** A walking horse with its rider, facing the frame's front; total height h. */
export function horseRider(g: Geom, f: Frame, y: number, h: number, col: Rgb): void {
  const L = 0.66 * h;
  const at = (u: number, v: number, t: number) => ({ ...shifted(f, u * h, v * L), y: y + t * h });
  // trunk: rings along the horse, as beams of growing and falling girth
  const spine: [number, number, number][] = [
    [-0.44, 0.44, 0.15],
    [-0.3, 0.45, 0.2],
    [-0.05, 0.43, 0.19],
    [0.2, 0.44, 0.2],
    [0.33, 0.48, 0.17],
    [0.46, 0.6, 0.13],
    [0.54, 0.7, 0.1],
  ];
  for (let i = 0; i + 1 < spine.length; i++) {
    const [v0, t0, r0] = spine[i]!;
    const [v1, t1, r1] = spine[i + 1]!;
    g.beam(at(0, v0, t0), at(0, v1, t1), ((r0 + r1) / 2) * h, i % 2 ? shade(col, 0.95) : col);
  }
  g.beam(at(0, 0.51, 0.7), at(0, 0.7, 0.6), 0.085 * h, col); // head
  g.beam(at(0, -0.38, 0.47), at(0, -0.56, 0.2), 0.05 * h, shade(col, 0.85)); // tail
  for (const [u, v, k] of [
    [-0.06, 0.3, 0.1],
    [0.06, 0.28, -0.03],
    [-0.06, -0.33, -0.06],
    [0.06, -0.31, 0.05],
  ] as const) {
    g.beam(at(u, v, 0.38), at(u, v + 0.35 * k, 0.2), 0.075 * h, col);
    g.beam(at(u, v + 0.35 * k, 0.21), at(u, v + k, 0), 0.05 * h, shade(col, 0.9));
  }
  const seat = shifted(f, 0, -0.02 * L);
  const q = { ...f, x: seat.x, z: seat.z };
  for (const s of [-1, 1]) {
    g.beam(at(s * 0.06, 0, 0.55), at(s * 0.12, 0.12, 0.42), 0.075 * h, col);
    g.beam(at(s * 0.12, 0.12, 0.43), at(s * 0.12, 0.08, 0.24), 0.05 * h, col);
  }
  shell(
    g,
    q,
    [
      [0.1 * h, 0.13 * h, 0.5 * h + y, 0, -0.03 * h],
      [0.085 * h, 0.08 * h, 0.64 * h + y],
      [0.11 * h, 0.075 * h, 0.78 * h + y],
      [0.04 * h, 0.04 * h, 0.83 * h + y],
    ],
    col,
    4,
    0.1,
  );
  ball(g, q, y + 0.885 * h, 0.048 * h, shade(col, 1.06), 8, 1.2);
  // a lance with its pennant in the right hand
  g.beam(at(0.15, 0.1, 0.4), at(0.15, 0.1, 1.1), 0.018 * h, col);
  g.beam(at(0.1, 0, 0.76), at(0.15, 0.1, 0.66), 0.05 * h, col);
  g.quad(
    at(0.15, 0.1, 1.1),
    at(0.15, -0.12, 1.07),
    at(0.15, -0.12, 0.98),
    at(0.15, 0.1, 0.97),
    shade(col, 0.95),
  );
  g.quad(
    at(0.15, -0.12, 1.07),
    at(0.15, 0.1, 1.1),
    at(0.15, 0.1, 0.97),
    at(0.15, -0.12, 0.98),
    shade(col, 0.95),
  );
}

/** A block with a base, sunk panels on its four sides and a cornice. */
function pedestal(g: Geom, f: Frame, w: number, d: number, y0: number, y1: number, col: Rgb): void {
  const h = y1 - y0;
  const c = Math.min(0.16 * h, 0.32);
  g.box(f, w * 1.12, d * 1.12, y0, y0 + 0.7 * c, shade(col, 0.97));
  g.box(f, w, d, y0 + 0.7 * c, y1 - c, col);
  g.box(f, w * 1.12, d * 1.12, y1 - c, y1 - 0.5 * c, shade(col, 0.96));
  g.box(f, w * 1.24, d * 1.24, y1 - 0.5 * c, y1, shade(col, 1.03));
  for (const [nu, nv, off, len] of [
    [0, 1, d / 2, w],
    [0, -1, d / 2, w],
    [1, 0, w / 2, d],
    [-1, 0, w / 2, d],
  ] as const) {
    const [a, b] = [y0 + 0.2 * h, y1 - 0.24 * h];
    g.panel(f, nu * (off + 0.015), nv * (off + 0.015), nu, nv, 0.7 * len, a, b, shade(col, 0.7));
    g.panel(
      f,
      nu * (off + 0.03),
      nv * (off + 0.03),
      nu,
      nv,
      0.62 * len,
      a + 0.04 * len,
      b - 0.04 * len,
      shade(col, 0.95),
    );
  }
}

/** A stone balustrade on a rectangle, with corner posts under stone balls. */
function balustrade(g: Geom, f: Frame, w: number, d: number, y: number, h: number, col: Rgb): void {
  for (const [su, sv] of [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ] as const) {
    const c = { ...f, ...shifted(f, (su * w) / 2, (sv * d) / 2) };
    pedestal(g, c, 0.3 * h + 0.28, 0.3 * h + 0.28, y, y + 1.06 * h, col);
    ball(g, c, y + 1.33 * h, 0.25 * h, shade(col, 1.04), 12);
  }
  for (const s of [-1, 1])
    for (const across of [true, false]) {
      const L = across ? w : d;
      const c = { ...f, ...(across ? shifted(f, 0, (s * d) / 2) : shifted(f, (s * w) / 2, 0)) };
      const bw = across ? L : 0.34;
      const bd = across ? 0.34 : L;
      g.box(c, bw, bd, y, y + 0.16 * h, col);
      g.box(c, bw, bd, y + 0.84 * h, y + h, shade(col, 1.03));
      const n = Math.max(3, Math.round(L / 0.42));
      for (let i = 1; i < n; i++) {
        const t = -L / 2 + (L * i) / n;
        const q = { ...c, ...(across ? shifted(c, t, 0) : shifted(c, 0, t)) };
        g.lathe(
          q,
          6,
          0.24,
          0.24,
          [
            [0.6, y + 0.16 * h],
            [1, y + 0.38 * h],
            [0.45, y + 0.66 * h],
            [0.7, y + 0.84 * h],
          ],
          col,
        );
      }
    }
}

/** A round column with its base, a slight swelling and a leafed capital. */
function column(g: Geom, f: Frame, r: number, y0: number, y1: number, col: Rgb): void {
  const cap = 2.3 * r;
  g.box(f, 2.7 * r, 2.7 * r, y0, y0 + 0.3 * r, col);
  g.lathe(
    f,
    20,
    2 * r,
    2 * r,
    [
      [1.28, y0 + 0.3 * r],
      [1.32, y0 + 0.5 * r],
      [1.1, y0 + 0.62 * r],
      [1.18, y0 + 0.78 * r],
      [1, y0 + 0.95 * r],
    ],
    col,
  );
  g.lathe(
    f,
    20,
    2 * r,
    2 * r,
    [
      [1, y0 + 0.95 * r],
      [1.01, y0 + 0.35 * (y1 - y0)],
      [0.86, y1 - cap],
    ],
    col,
  );
  g.lathe(
    f,
    20,
    2 * r,
    2 * r,
    [
      [0.95, y1 - cap],
      [0.95, y1 - 0.94 * cap],
      [0.84, y1 - 0.9 * cap],
      [0.9, y1 - 0.45 * cap],
      [1.2, y1 - 0.14 * cap],
    ],
    shade(col, 0.94),
  );
  // two rows of leaves bending outwards, volutes at the corners
  for (const [m, t0, t1, out] of [
    [8, 0.9, 0.55, 1.12],
    [8, 0.6, 0.22, 1.28],
  ] as const)
    for (let i = 0; i < m; i++) {
      const a = (2 * Math.PI * (i + (t0 < 0.8 ? 0.5 : 0))) / m;
      const p = (k: number, y: number) => ({ ...shifted(f, Math.cos(a) * r * k, Math.sin(a) * r * k), y });
      g.beam(p(0.88, y1 - t0 * cap), p(out, y1 - t1 * cap), 0.34 * r, shade(col, i % 2 ? 1.04 : 0.98));
    }
  g.box(f, 2.5 * r, 2.5 * r, y1 - 0.14 * cap, y1, shade(col, 1.04));
}

/** One piece of a composed memorial; heights above `y`. */
export function piece(g: Geom, f0: Frame, y: number, q: MonumentPiece, look: Look): void {
  const at = shifted(f0, q.u ?? 0, q.v ?? 0);
  const f = turned({ ...f0, x: at.x, z: at.z }, q.turn ?? 0);
  const col = q.of === 'bronze' ? look.roof : q.of === 'trim' ? look.trim : look.wall;
  const y0 = y + (q.y ?? 0);
  const w = q.w ?? 1;
  const d = q.d ?? w;
  const h = q.h ?? 1;
  switch (q.kind) {
    case 'steps': {
      const n = Math.max(1, Math.round(q.n ?? 3));
      for (let i = 0; i < n; i++) {
        const k = i * (q.tread ?? 0.4) * 2;
        const [a, b] = [y0 + (h * i) / n, y0 + (h * (i + 1)) / n];
        const c = shade(col, 1 - 0.03 * (i % 2));
        if (q.round) prism(g, f, 36, w - k, d - k, i ? a : a - 0.5, b, c);
        else g.box(f, w - k, d - k, i ? a : a - 0.5, b, c);
      }
      return;
    }
    case 'drum':
      // a rounded plinth with a joint course and a slightly wider foot
      prism(g, f, 32, w * 1.03, d * 1.03, y0, y0 + 0.14 * h, shade(col, 0.94));
      prism(g, f, 32, w, d, y0 + 0.14 * h, y0 + 0.5 * h, col);
      prism(g, f, 32, w * 0.992, d * 0.99, y0 + 0.5 * h, y0 + 0.52 * h, shade(col, 0.6));
      prism(g, f, 32, w, d, y0 + 0.52 * h, y0 + h, shade(col, 1.03));
      return;
    case 'block':
      return g.box(f, w, d, y0, y0 + h, col);
    case 'pedestal':
      return pedestal(g, f, w, d, y0, y0 + h, col);
    case 'balustrade':
      return balustrade(g, f, w, d, y0, h, col);
    case 'column':
      return column(g, f, w / 2, y0, y0 + h, col);
    case 'grille':
      for (const [nu, nv] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        const o = d / 2;
        g.panel(f, nu * (o + 0.02), nv * (o + 0.02), nu, nv, w, y0, y0 + h, [0.03, 0.03, 0.03]);
        for (let i = 0; i <= 5; i++) {
          const t = -w / 2 + (w * i) / 5;
          g.panel(f, nu * (o + 0.05) + nv * t, nv * (o + 0.05) + nu * t, nu, nv, 0.05, y0, y0 + h, look.trim);
          const v = y0 + (h * i) / 5;
          g.panel(f, nu * (o + 0.05), nv * (o + 0.05), nu, nv, w, v - 0.025, v + 0.025, look.trim);
        }
      }
      return;
    case 'figure':
      return draped(g, f, y0, h, col, q.train ?? 0);
    case 'seated':
      return seated(g, f, y0, h, col);
    case 'lying':
      return lying(g, f, y0, h, col);
    case 'mound':
      return mound(g, f, y0, w / 2, d / 2, h, col);
    case 'horse':
      return horseRider(g, f, y0, h, col);
    case 'slab': {
      // a thick slab leaning back by `lean` (m at its top)
      const [t, k] = [d / 2, q.lean ?? 0.6];
      const p = (u: number, v: number, up: number) => ({
        ...shifted(f, (u * w) / 2, v - (up ? k : 0)),
        y: y0 + up * h,
      });
      g.quad(p(-1, t, 0), p(1, t, 0), p(1, t, 1), p(-1, t, 1), col);
      g.quad(p(1, -t, 0), p(-1, -t, 0), p(-1, -t, 1), p(1, -t, 1), shade(col, 0.85));
      g.quad(p(1, t, 0), p(1, -t, 0), p(1, -t, 1), p(1, t, 1), shade(col, 0.9));
      g.quad(p(-1, -t, 0), p(-1, t, 0), p(-1, t, 1), p(-1, -t, 1), shade(col, 0.9));
      g.quad(p(-1, t, 1), p(1, t, 1), p(1, -t, 1), p(-1, -t, 1), shade(col, 1.1));
      return;
    }
    case 'halo': {
      const n = 12;
      const p = (i: number) => {
        const a = (2 * Math.PI * i) / n;
        return { ...shifted(f, (Math.cos(a) * w) / 2, 0), y: y0 + (Math.sin(a) * w) / 2 };
      };
      for (let i = 0; i < n; i++) g.beam(p(i), p(i + 1), 0.06, [0.74, 0.47, 0.09]);
      return;
    }
  }
}
