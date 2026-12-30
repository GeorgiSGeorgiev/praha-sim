// The barriers of the enclosures, laid on the ground that is drawn: posts go down into it, rails and boards
// follow it from post to post, nets and panes hang between.
import { MAT, hash, SHEET, type Sheets, type Solid, type V3 } from './build';
import type { BarrierLine, Spot } from './data';

export type GroundAt = (x: number, z: number) => number;

const LARCH = 0x8a6a48;
const LOG = 0x7b6148;
const GREY_WOOD = 0x8d8375;
const GREEN_STEEL = 0x2f4a3c;
const DARK_STEEL = 0x34393a;
const SANDSTONE = 0xa08c6c;

/** Metres between two posts. */
const EVERY: Record<string, number> = {
  rail: 2.4, wood: 2.2, logfence: 2.8, ropefence: 2.0, mesh: 3.0, wall: 3.0, glass: 1.9, bars: 2.6, steel: 3.6, net: 3.4, electric: 4.0, rocks: 1.5, hoarding: 2.5,
}; // prettier-ignore

/** A line cut into bays of about `every` metres; every corner stays a post. */
export function bays(line: readonly number[], every: number): number[] {
  const out = [line[0]!, line[1]!];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / every));
    for (let k = 1; k <= n; k++) out.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
  }
  return out;
}

/** Corners much closer than the bays are dropped, so that no two posts stand in each other. */
export function thinned(line: readonly number[], least: number): number[] {
  const out = [line[0]!, line[1]!];
  for (let i = 2; i < line.length; i += 2) {
    const last = i === line.length - 2;
    const d = Math.hypot(line[i]! - out[out.length - 2]!, line[i + 1]! - out[out.length - 1]!);
    if (d >= least) out.push(line[i]!, line[i + 1]!);
    else if (last && out.length > 2) out.splice(-2, 2, line[i]!, line[i + 1]!);
    else if (last) out.push(line[i]!, line[i + 1]!);
  }
  return out;
}

const up = (p: V3, h: number): V3 => [p[0], p[1] + h, p[2]];

export function barrier(S: Solid, T: Sheets, l: BarrierLine, ground: GroundAt, basalt = false): void {
  const [type, h, side] = l;
  const line = bays(thinned(l[3], 0.35), EVERY[type]!);
  const n = line.length / 2;
  const p: V3[] = [];
  for (let i = 0; i < n; i++)
    p.push([line[2 * i]!, ground(line[2 * i]!, line[2 * i + 1]!), line[2 * i + 1]!]);
  const closed = Math.hypot(p[0]![0] - p[n - 1]![0], p[0]![2] - p[n - 1]![2]) < 0.05;
  const posts = closed ? n - 1 : n;
  const each = (f: (a: V3, b: V3, u: number, i: number) => void): void => {
    let u = 0;
    for (let i = 0; i + 1 < n; i++) {
      f(p[i]!, p[i + 1]!, u, i);
      u += Math.hypot(p[i + 1]![0] - p[i]![0], p[i + 1]![2] - p[i]![2]);
    }
  };
  const poles = (r: number, high: number, sides = 6): void => {
    for (let i = 0; i < posts; i++) S.pole(up(p[i]!, -0.4), up(p[i]!, high), r, r, sides, 'top');
  };
  switch (type) {
    case 'rail':
      S.paint(LOG, MAT.wood);
      poles(0.065, h + 0.04);
      each((a, b, _, i) => {
        S.paint(LOG, MAT.wood, 0.92 + 0.16 * hash(i, a[0]));
        S.pole(up(a, h - 0.06), up(b, h - 0.06), 0.055, 0.05, 6, false);
        S.pole(up(a, h * 0.5), up(b, h * 0.5), 0.045, 0.045, 5, false);
      });
      break;
    case 'wood':
      S.paint(LARCH, MAT.wood, 0.85);
      poles(0.07, h + 0.05, 4);
      each((a, b, _, i) => {
        const boards = Math.max(3, Math.round(h / 0.27));
        for (let k = 0; k < boards; k++) {
          S.paint(side === 'f' ? LARCH : GREY_WOOD, MAT.wood, 0.84 + 0.3 * hash(i * 7 + k, a[2]));
          const y = 0.08 + ((h - 0.1) * k) / boards;
          S.board(a, b, y, y + (h - 0.1) / boards - 0.045, 0.035);
        }
        if (side !== 'f') return;
        S.paint(LARCH, MAT.wood, 1.05); // the handrail
        S.board(a, b, h - 0.02, h + 0.04, 0.16);
      });
      break;
    case 'logfence':
      for (let i = 0; i < posts; i++) {
        S.paint(LOG, MAT.wood, 0.85 + 0.2 * hash(i, 5));
        S.pole(up(p[i]!, -0.4), up(p[i]!, h + 0.12), 0.12, 0.105, 7, 'top');
      }
      each((a, b, _, i) => {
        const rows = Math.max(3, Math.round(h / 0.38));
        for (let k = 0; k < rows; k++) {
          S.paint(LOG, MAT.wood, 0.85 + 0.3 * hash(i * 5 + k, a[0]));
          const y = 0.25 + ((h - 0.3) * k) / (rows - 1);
          const [s, e] = hash(i + k, 2) > 0.5 ? [0.085, 0.065] : [0.065, 0.085];
          S.pole(up(a, y), up(b, y), s, e, 6, false);
        }
      });
      break;
    case 'ropefence':
      for (let i = 0; i < posts; i++) {
        S.paint(LOG, MAT.wood, 0.85 + 0.25 * hash(i, 8));
        const q = p[i]!;
        const high = h + 0.15 + 0.25 * hash(i, 1);
        S.pole(up(q, -0.4), [q[0] + 0.1 * (hash(i, 2) - 0.5), q[1] + high, q[2] + 0.1 * (hash(i, 3) - 0.5)], 0.1, 0.08, 7, 'top'); // prettier-ignore
      }
      S.paint(0x8f7750, MAT.plain);
      each((a, b, u) => {
        const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.07, (a[2] + b[2]) / 2];
        S.pole(up(a, h), up(m, h), 0.022, 0.022, 4, false);
        S.pole(up(m, h), up(b, h), 0.022, 0.022, 4, false);
        T.upright(a, b, 0.12, h, SHEET.rope, u);
      });
      break;
    case 'mesh':
    case 'net':
    case 'steel': {
      const [colour, r] =
        type === 'mesh' ? [DARK_STEEL, 0.032] : [GREEN_STEEL, type === 'steel' ? 0.075 : 0.05];
      S.paint(colour, MAT.steel);
      poles(r, h, type === 'mesh' ? 5 : 6);
      each((a, b, u) => {
        S.paint(colour, MAT.steel);
        S.pole(up(a, h), up(b, h), r * 0.8, r * 0.8, 4, false);
        if (type !== 'mesh')
          for (let y = 2.4; y < h - 1; y += 2.4) S.pole(up(a, y), up(b, y), r * 0.7, r * 0.7, 4, false);
        if (type === 'net') {
          S.paint(SANDSTONE, MAT.stone, 0.9); // a low kerb keeps them from digging out
          S.board(a, b, -0.3, 0.22, 0.2);
        }
        T.upright(a, b, 0.02, h, type === 'net' ? SHEET.fine : SHEET.mesh, u);
      });
      break;
    }
    case 'bars':
      S.paint(DARK_STEEL, MAT.steel);
      poles(0.05, h);
      each((a, b, u) => {
        for (const y of [0.12, h / 2, h]) S.pole(up(a, y), up(b, y), 0.03, 0.03, 4, false);
        T.upright(a, b, 0.1, h, SHEET.bars, u);
      });
      break;
    case 'wall':
      each((a, b, _, i) => {
        S.paint(SANDSTONE, MAT.stone, 0.95 + 0.1 * hash(i, a[0]));
        S.board(a, b, -0.6, h - 0.08, 0.38);
        S.paint(0xb3a48a, MAT.concrete);
        S.board(a, b, h - 0.08, h, 0.48);
      });
      for (let i = 0; i < posts; i++) {
        S.paint(SANDSTONE, MAT.stone); // the corners are filled
        S.pole(up(p[i]!, -0.6), up(p[i]!, h - 0.02), 0.2, 0.2, 7, 'top');
      }
      break;
    case 'glass':
      S.paint(LARCH, MAT.wood, 0.8);
      poles(h > 2.4 ? 0.075 : 0.055, h + 0.06, 4);
      each((a, b, u) => {
        S.paint(LARCH, MAT.wood, 0.95);
        S.board(a, b, h - 0.02, h + 0.06, 0.12);
        S.paint(0x8f8878, MAT.concrete);
        S.board(a, b, -0.4, 0.16, 0.16);
        T.upright(a, b, 0.16, h, SHEET.glass, u);
      });
      break;
    case 'electric':
      S.paint(0xd8d4c4, MAT.plain);
      poles(0.02, h, 4);
      each((a, b, u) => T.upright(a, b, 0.1, h, SHEET.wires, u));
      break;
    case 'hoarding':
      each((a, b, _, i) => {
        S.paint(i % 5 === 2 ? 0x4e7c94 : 0xb9a887, MAT.wood, 0.95 + 0.1 * hash(i));
        S.board(a, b, 0.05, h, 0.05);
      });
      S.paint(0x6b655a, MAT.wood);
      poles(0.05, h - 0.1, 4);
      break;
    case 'rocks':
      if (basalt) columns(S, p, h);
      else
        each((a, b, _, i) => {
          for (let k = 0; k * 0.62 < h; k++) {
            const t = (k % 2) * 0.5 + 0.15 + 0.2 * hash(i, k);
            const r = 1.05 - (0.35 * k * 0.62) / h + 0.25 * hash(k, i);
            S.paint(0x9a8b73, MAT.rock, 0.8 + 0.35 * hash(i, k + 4));
            S.boulder(a[0] + (b[0] - a[0]) * t, a[1] - 0.25 + k * 0.62, a[2] + (b[2] - a[2]) * t, r, i * 13 + k, 0.62); // prettier-ignore
          }
        });
  }
}

/** Six-sided columns of basalt, packed close, each cut off at its own height. */
function columns(S: Solid, p: readonly V3[], h: number): void {
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b] = [p[i]!, p[i + 1]!];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const [ux, uz] = [(b[0] - a[0]) / l, (b[2] - a[2]) / l];
    const n = Math.max(1, Math.round(l / 0.42));
    for (let k = 0; k < n; k++)
      for (let row = 0; row < 2; row++) {
        const s = ((k + 0.5 + row * 0.5) / n) * l;
        const seed = i * 31 + k * 7 + row;
        const high = h * (0.55 + 0.5 * hash(seed, a[0])) * (row ? 0.75 : 1);
        const [x, z] = [a[0] + ux * s - uz * (row * 0.36 - 0.18), a[2] + uz * s + ux * (row * 0.36 - 0.18)];
        S.paint(0x55534f, MAT.basalt, 0.75 + 0.5 * hash(seed, 3));
        S.pole([x, a[1] - 0.5, z], [x, a[1] + high, z], 0.25, 0.24, 6, 'top');
      }
  }
}

/** Half the width of a keepers' gate with its posts (m), and the barriers one cannot look through: they end at it. */
const GATE_M = 1.6;
const SOLID = new Set(['wall', 'wood', 'logfence', 'rocks']);

/** The barrier without the pieces where its gates stand. */
export function withoutGates(l: BarrierLine, gates: readonly Spot[]): BarrierLine[] {
  if (!SOLID.has(l[0])) return [l];
  let parts: number[][] = [[...l[3]]];
  for (const [x, z] of gates)
    parts = parts.flatMap((q) => {
      let s = 0;
      let [best, at] = [0.7, -1];
      for (let i = 0; i + 3 < q.length; i += 2) {
        const [ax, az, dx, dz] = [q[i]!, q[i + 1]!, q[i + 2]! - q[i]!, q[i + 3]! - q[i + 1]!];
        const len = Math.hypot(dx, dz);
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (len * len || 1)));
        const d = Math.hypot(x - ax - t * dx, z - az - t * dz);
        if (d < best) [best, at] = [d, s + t * len];
        s += len;
      }
      return at < 0
        ? [q]
        : [stretch(q, 0, at - GATE_M), stretch(q, at + GATE_M, s)].filter((r) => r.length >= 4);
    });
  return parts.map((q) => [l[0], l[1], l[2], q]);
}

/** The piece of a line from `from` to `to` (m along it). */
function stretch(l: readonly number[], from: number, to: number): number[] {
  const out: number[] = [];
  let s = 0;
  if (to - from < 0.05) return out;
  for (let i = 0; i + 3 < l.length; i += 2) {
    const [ax, az, bx, bz] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
    const len = Math.hypot(bx - ax, bz - az);
    const [a, b] = [Math.max(from, s), Math.min(to, s + len)];
    if (b > a) {
      const p = (m: number): [number, number] => [
        ax + ((bx - ax) * (m - s)) / len,
        az + ((bz - az) * (m - s)) / len,
      ];
      if (!out.length) out.push(...p(a));
      out.push(...p(b));
    }
    s += len;
  }
  return out;
}

/** A gate in the fence at `at`: two leaves between strong posts; `h`: of the fence. */
export function gate(S: Solid, T: Sheets, at: Spot, h: number, ground: GroundAt): void {
  const [x, z, a] = at;
  const [c, s] = [-Math.sin(a), Math.cos(a)]; // along the fence
  const y = ground(x, z);
  const high = Math.min(3.2, Math.max(1.4, h));
  const p = (t: number): V3 => [x + c * t, y, z + s * t];
  S.paint(DARK_STEEL, MAT.steel, 0.8);
  for (const t of [-GATE_M, GATE_M]) S.pole(up(p(t), -0.4), up(p(t), high + 0.15), 0.07, 0.07, 6);
  for (const [t0, t1] of [
    [-1.52, -0.03],
    [0.03, 1.52],
  ] as const) {
    for (const v of [0.12, high / 2, high]) S.pole(up(p(t0), v), up(p(t1), v), 0.028, 0.028, 4, false);
    S.pole(up(p(t0), 0.12), up(p(t0), high), 0.028, 0.028, 4, false);
    S.pole(up(p(t1), 0.12), up(p(t1), high), 0.028, 0.028, 4, false);
    S.pole(up(p(t0), 0.12), up(p(t1), high), 0.018, 0.018, 4, false);
    T.upright(p(t0), p(t1), 0.12, high, SHEET.bars, t0);
  }
}

/** The porch with two doors of a walk-through exhibit: one closes before the next opens. */
export function porch(S: Solid, T: Sheets, at: Spot, h: number, ground: GroundAt): void {
  const [x, z, a] = at;
  const [fx, fz] = [Math.cos(a), Math.sin(a)];
  const y = ground(x, z);
  const high = Math.min(2.5, Math.max(1.6, h));
  const p = (along: number, side: number): V3 => [x + fx * along - fz * side, y, z + fz * along + fx * side];
  const frame: [V3, V3][] = [
    [p(-1.7, -0.8), p(1.5, -0.8)],
    [p(-1.7, 0.8), p(1.5, 0.8)],
  ];
  S.paint(LARCH, MAT.wood, 0.9);
  for (const [i, j] of frame) {
    for (const q of [i, j]) S.pole(up(q, -0.3), up(q, high), 0.06, 0.06, 4);
    S.pole(up(i, high), up(j, high), 0.05, 0.05, 4, false);
    T.upright(i, j, 0.05, high, SHEET.fine);
  }
  for (const along of [-1.7, 1.5]) {
    S.paint(LARCH, MAT.wood, 0.9);
    S.pole(up(p(along, -0.8), high), up(p(along, 0.8), high), 0.05, 0.05, 4, false);
    // the door stands ajar
    const turn = along < 0 ? -1.15 : 1.15;
    const hinge = p(along, 0.78);
    const d = a + Math.PI / 2 + turn;
    const tip: V3 = [hinge[0] - Math.cos(d) * 1.1, y, hinge[2] - Math.sin(d) * 1.1];
    for (const v of [0.08, high / 2, high - 0.1]) S.pole(up(hinge, v), up(tip, v), 0.035, 0.035, 4, false);
    S.pole(up(tip, 0.08), up(tip, high - 0.1), 0.035, 0.035, 4, false);
    T.upright(hinge, tip, 0.08, high - 0.1, SHEET.fine);
  }
}
