// Walls by the river (part types `embankment`, `stairs`; pipeline landmarks/riverside.py). The embankment: an ashlar
// wall at the foot of what the terrain only knows as a slope, with a coping, an iron railing, a paved top back to
// the street and the round windows of the vaults in rings of dressed stone. The stairs: from Kampa up to Charles
// Bridge, two flights that part at the foot, turn at the sides and meet at the parapet.
import { frame, shade, shifted, type Frame, type Geom, type Rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';

const IRON: Rgb = [0.02, 0.022, 0.024];
const GLASS: Rgb = [0.05, 0.075, 0.085];
const SINK = 0.7;
const VOUSSOIRS = 26;

const P = (f: Frame, u: number, v: number, y: number) => ({
  x: f.x + u * f.rx + v * f.fx,
  y,
  z: f.z + u * f.rz + v * f.fz,
});

export function embankment(G: LandmarkGeoms, _lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const cope = shade(look.trim, 1.02);
  for (const run of p.runs ?? []) {
    const backs = run.map((q, i) => {
      const [s, e] = [run[Math.max(0, i - 1)]!, run[Math.min(run.length - 1, i + 1)]!];
      const l = Math.hypot(e[0]! - s[0]!, e[1]! - s[1]!) || 1;
      const [x, z] = [q[0]! + ((e[1]! - s[1]!) / l) * q[4]!, q[1]! - ((e[0]! - s[0]!) / l) * q[4]!];
      return { x, y: q[3]! + 0.02, z };
    });
    for (let i = 1; i < run.length; i++) {
      const [a, b] = [run[i - 1]!, run[i]!];
      const [dx, dz] = [b[0]! - a[0]!, b[1]! - a[1]!];
      const l = Math.hypot(dx, dz) || 1;
      // out: to the river, the right hand of the way
      const [nx, nz] = [-dz / l, dx / l];
      const at = (q: number[], y: number, v = 0) => ({ x: q[0]! + nx * v, y, z: q[1]! + nz * v });
      const [ya, yb] = [a[3]! + 0.12, b[3]! + 0.12];
      g.quad(at(a, a[2]! - SINK), at(b, b[2]! - SINK), at(b, yb), at(a, ya), look.wall);
      // a foot course and the coping stand out of the wall
      for (const [lo, hi, out, c] of [
        [a[2]! - SINK, a[2]! + 0.7, 0.14, shade(look.wall, 0.86)],
        [ya - 0.42, ya + 0.02, 0.22, cope],
      ] as const) {
        const db = c === cope ? yb - ya : b[2]! - a[2]!;
        g.quad(at(a, lo, out), at(b, lo + db, out), at(b, hi + db, out), at(a, hi, out), c);
        g.quad(at(a, hi, out), at(b, hi + db, out), at(b, hi + db, -0.5), at(a, hi, -0.5), c);
        g.quad(at(a, lo, 0), at(b, lo + db, 0), at(b, lo + db, out), at(a, lo, out), shade(c, 0.7));
      }
      // the top back to the street, a hair over the slope it covers
      g.quad(at(a, ya), at(b, yb), backs[i]!, backs[i - 1]!, look.roof);
      // the railing: two rails, thin bars
      for (const y of [0.45, 1.02])
        G.near.beam(at(a, ya + y, -0.12), at(b, yb + y, -0.12), y > 1 ? 0.07 : 0.045, IRON);
      for (let s = 0; s < l; s += 1.0) {
        const t = s / l;
        const y = ya + (yb - ya) * t;
        const q = [a[0]! + dx * t, a[1]! + dz * t];
        G.near.beam(at(q, y, -0.12), at(q, y + 1.02, -0.12), 0.05, IRON);
      }
    }
    for (const [e, i] of [[run[0]!, 1], [run.at(-1)!, run.length - 2]] as const) end(g, e, run[i]!, i === 1, look); // prettier-ignore
  }
  for (const [x, z, nx, nz, foot, w, h] of p.vaults ?? []) {
    const f: Frame = { x: x!, z: z!, fx: nx!, fz: nz!, rx: -nz!, rz: nx! };
    vault(g, f, foot!, w!, h!, look);
  }
}

/** The end of a stretch: the wall turns back into the slope. */
function end(g: Geom, e: number[], q: number[], first: boolean, look: Look): void {
  const l = Math.hypot(q[0]! - e[0]!, q[1]! - e[1]!) || 1;
  const s = first ? 1 : -1;
  const [nx, nz] = [(-s * (q[1]! - e[1]!)) / l, (s * (q[0]! - e[0]!)) / l];
  const at = (y: number, v: number) => ({ x: e[0]! + nx * v, y, z: e[1]! + nz * v });
  const [lo, hi, d] = [e[2]! - SINK, e[3]! + 0.12, -e[4]!];
  if (first) g.quad(at(lo, d), at(lo, 0), at(hi, 0), at(hi, d), look.wall);
  else g.quad(at(lo, 0), at(lo, d), at(hi, d), at(hi, 0), look.wall);
}

/** A round window of a vault: a ring of dressed blocks, the pane that turns on a slanting axis, steps under it. */
function vault(g: Geom, f: Frame, foot: number, w: number, h: number, look: Look): void {
  const y = foot + h / 2 + 0.12;
  const stone = g.mat;
  g.mat = 0;
  const at = (k: number, r: number, v: number) => {
    const a = (k / VOUSSOIRS) * 2 * Math.PI;
    // (seen from the river the frame's u runs to the left)
    return P(f, -Math.cos(a) * (w / 2 + r), v, Math.max(y + Math.sin(a) * (h / 2 + r), foot - 0.3));
  };
  for (let k = 0; k < VOUSSOIRS; k++) {
    const [a, b] = [k + 0.06, k + 0.94];
    const long = k % 2 ? 0.95 : 0.7;
    const c = shade(look.trim, 0.94 + 0.05 * ((k * 7) % 3));
    g.quad(at(b, 0, 0.24), at(a, 0, 0.24), at(a, long, 0.2), at(b, long, 0.2), c);
    g.quad(at(b, long, 0.2), at(a, long, 0.2), at(a, long, 0), at(b, long, 0), shade(c, 0.85));
    g.quad(at(k + 1, 0, 0.02), at(k, 0, 0.02), at(k, 0, 0.24), at(k + 1, 0, 0.24), shade(c, 0.6));
    // the pane, a steel rim round it
    g.quad(at(k + 1, -0.16, 0.08), at(k, -0.16, 0.08), at(k, 0, 0.08), at(k + 1, 0, 0.08), IRON);
    g.tri(P(f, 0, 0.06, y), at(k, -0.16, 0.06), at(k + 1, -0.16, 0.06), GLASS);
  }
  g.beam(P(f, -0.3 * w, 0.1, y - 0.36 * h), P(f, 0.3 * w, 0.1, y + 0.36 * h), 0.07, IRON);
  for (const [k, d] of [
    [0, 1.1],
    [1, 0.65],
  ] as const)
    g.box(
      shifted(f, 0, d / 2),
      w * (0.62 - 0.12 * k),
      d,
      foot - 0.3,
      foot + 0.13 * (k + 1),
      shade(look.trim, 0.9),
    );
  g.mat = stone;
}

export function stairs(G: LandmarkGeoms, _lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const f = frame(p.x, p.z, p.az);
  const H = p.bodyTop ?? 7;
  const half = p.w / 2;
  const lane = p.d / 2; // the upper flight at the wall, the lower one before it
  const n = Math.round((p.steps ?? 50) / 2);
  const [y0, mid, top] = [p.y0, p.y0 + H / 2, p.y0 + H];
  const land = 1.9; // the landings at the sides and the one at the top
  const run = half - land - 0.9;
  const c = look.wall;
  const tread = shade(look.trim, 1.02);
  for (const s of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const w = run / n;
      // from the middle out, then back
      const u = s * (0.9 + (i + 0.5) * w);
      const y = y0 + ((i + 1) * (mid - y0)) / n;
      g.box(shifted(f, u, 1.5 * lane), w, lane, y0 - SINK, y - 0.05, c);
      g.box(shifted(f, u, 1.5 * lane), w + 0.04, lane + 0.06, y - 0.05, y, tread);
      const v = s * (half - land - (i + 0.5) * w);
      const q = mid + ((i + 1) * (top - mid)) / n;
      g.box(shifted(f, v, 0.5 * lane), w, lane, y0 - SINK, q - 0.05, c);
      g.box(shifted(f, v, 0.5 * lane), w + 0.04, lane + 0.06, q - 0.05, q, tread);
    }
    const l = shifted(f, s * (half - land / 2), lane);
    g.box(l, land, 2 * lane, y0 - SINK, mid - 0.08, c);
    g.box(l, land + 0.1, 2 * lane + 0.1, mid - 0.08, mid, tread);
    // a door with a pointed arch under the landing
    g.panel(l, 0, lane + 0.03, 0, 1, 1.25, y0, y0 + 1.75, [0.07, 0.035, 0.016], 0.6);
    // railings: along the lower flight, round the landing, along the upper one
    rail(G.near, P(f, s * 0.95, 2 * lane - 0.1, y0), P(f, s * (half - land), 2 * lane - 0.1, mid), look);
    rail(
      G.near,
      P(f, s * (half - land), 2 * lane - 0.1, mid),
      P(f, s * (half - 0.1), 2 * lane - 0.1, mid),
      look,
    );
    rail(G.near, P(f, s * (half - 0.1), 2 * lane - 0.1, mid), P(f, s * (half - 0.1), 0.1, mid), look);
    rail(G.near, P(f, s * (half - land), lane, mid), P(f, s * 0.95, lane, top), look);
  }
  const m = shifted(f, 0, lane / 2);
  g.box(m, 1.84, lane, y0 - SINK, top - 0.08, c);
  g.box(m, 1.9, lane + 0.1, top - 0.08, top, tread);
  rail(G.near, P(f, -0.95, lane, top), P(f, 0.95, lane, top), look);
  // the rosette in the wall between the flights, two lanterns at the foot
  const at = shifted(f, 0, lane);
  g.disc(at, 0, 0.04, 0, 1, y0 + 0.5 * H, 0.78, shade(look.trim, 1.08), 20);
  g.disc(at, 0, 0.07, 0, 1, y0 + 0.5 * H, 0.6, shade(c, 0.62), 20);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * 2 * Math.PI;
    g.disc(
      at,
      Math.cos(a) * 0.36,
      0.1,
      0,
      1,
      y0 + 0.5 * H + Math.sin(a) * 0.36,
      0.17,
      shade(look.trim, 1.08),
      8,
    );
  }
  for (const s of [-1, 1]) {
    const q = shifted(f, s * 1.15, 2 * lane + 0.25);
    g.box(q, 0.42, 0.42, y0 - SINK, y0 + 1.1, look.trim);
    g.beam(P(q, 0, 0, y0 + 1.1), P(q, 0, 0, y0 + 3.0), 0.09, IRON);
    g.lathe(q, 6, 0.42, 0.42, [[0.6, y0 + 3.0], [1, y0 + 3.45], [0.2, y0 + 3.7]], [0.75, 0.66, 0.45]); // prettier-ignore
  }
}

/** An iron railing between stone posts; its bars end in pointed arches. */
function rail(g: Geom, a: Pt, b: Pt, look: Look): void {
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  const at = (t: number, h: number): Pt => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t + h,
    z: a.z + (b.z - a.z) * t,
  });
  for (const t of [0, 1]) g.beam(at(t, 0), at(t, 1.12), 0.26, look.trim);
  g.beam(at(0, 1.0), at(1, 1.0), 0.07, IRON);
  g.beam(at(0, 0.16), at(1, 0.16), 0.045, IRON);
  const n = Math.max(2, Math.round(l / 0.42));
  for (let i = 0; i < n; i++) {
    const [t, u] = [i / n, (i + 1) / n];
    if (i) g.beam(at(t, 0.16), at(t, 0.72), 0.032, IRON);
    g.beam(at(t, 0.72), at((t + u) / 2, 0.98), 0.03, IRON);
    g.beam(at((t + u) / 2, 0.98), at(u, 0.72), 0.03, IRON);
  }
}

type Pt = { x: number; y: number; z: number };
