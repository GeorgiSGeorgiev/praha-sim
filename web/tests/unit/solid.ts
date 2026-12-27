// Looks at a model from 16 sides and four heights and says where one sees the back of a face (a hole) or two faces of
// different colours a hair's breadth apart (they flicker from afar). For shape-solid and set-solid.
/** Rays that may hit the very edge of a panel. */
const STRAY = 16;

export type V = [number, number, number];
export interface Mesh {
  p: Float64Array;
  n: Float64Array;
  col: string[];
  count: number;
}
export interface Size {
  length: number;
  width: number;
  height: number;
}
interface Attr {
  count: number;
  getX(i: number): number;
  getY(i: number): number;
  getZ(i: number): number;
  getW(i: number): number;
}

/** The triangles of shapes in metres, only those parts `mask` shows. */
export function meshFrom(shapes: { getAttribute(n: string): unknown }[], l: Size, mask: number): Mesh {
  const p: number[] = [];
  const n: number[] = [];
  const col: string[] = [];
  for (const q of shapes) {
    const [P, O, F, C] = ['position', 'aOpt', 'aFixed', 'color'].map((a) => q.getAttribute(a) as Attr);
    for (let t = 0; t + 2 < P!.count; t += 3) {
      const o = O ? O.getX(t) : 0;
      if (o && !(mask & o)) continue;
      const v = [0, 1, 2].map((i): V => [P!.getX(t + i) * l.length, P!.getY(t + i) * l.height, P!.getZ(t + i) * l.width]); // prettier-ignore
      const [a, b] = [1, 2].map((i) => v[i]!.map((c, j) => c - v[0]![j]!)) as [number[], number[]];
      const c = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
      const m = Math.hypot(...c);
      if (m < 1e-7) continue;
      p.push(...v.flat());
      n.push(...c.map((q) => q / m));
      col.push(F!.getW(t) > 0 ? [F!.getX(t), F!.getY(t), F!.getZ(t)].map((q) => q.toFixed(2)).join() : `own ${C!.getX(t).toFixed(2)}`); // prettier-ignore
    }
  }
  return { p: Float64Array.from(p), n: Float64Array.from(n), col, count: col.length };
}

/** Hits of the ray from o along d: [distance, triangle], nearest first (at most four). */
export function hits(M: Mesh, o: V, d: V, among?: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  const { p } = M;
  for (let q = 0, m = among ? among.length : M.count; q < m; q++) {
    const t = among ? among[q]! : q;
    const i = 9 * t;
    const e1 = [p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!, p[i + 5]! - p[i + 2]!] as V;
    const e2 = [p[i + 6]! - p[i]!, p[i + 7]! - p[i + 1]!, p[i + 8]! - p[i + 2]!] as V;
    const h: V = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(a) < 1e-9) continue;
    const s: V = [o[0] - p[i]!, o[1] - p[i + 1]!, o[2] - p[i + 2]!];
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / a;
    if (u < 0 || u > 1) continue;
    const w: V = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * w[0] + d[1] * w[1] + d[2] * w[2]) / a;
    if (v < 0 || u + v > 1) continue;
    out.push([(e2[0] * w[0] + e2[1] * w[1] + e2[2] * w[2]) / a, t]);
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, 4);
}

const GRID = 48;
function binned(M: Mesh, r: V, u: V, mid: number, R: number): (number[] | undefined)[] {
  const out: (number[] | undefined)[] = new Array(GRID * GRID);
  const cell = (v: number): number => Math.min(GRID - 1, Math.max(0, Math.floor(((v + R) / (2 * R)) * GRID)));
  for (let t = 0; t < M.count; t++) {
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < 9; k += 3) {
      const [x, y, z] = [M.p[9 * t + k]!, M.p[9 * t + k + 1]! - mid, M.p[9 * t + k + 2]!];
      const a = x * r[0] + y * r[1] + z * r[2];
      const b = x * u[0] + y * u[1] + z * u[2];
      [a0, a1, b0, b1] = [Math.min(a0, a), Math.max(a1, a), Math.min(b0, b), Math.max(b1, b)];
    }
    for (let i = cell(a0 - 1e-6); i <= cell(a1 + 1e-6); i++)
      for (let j = cell(b0 - 1e-6); j <= cell(b1 + 1e-6); j++) (out[i * GRID + j] ??= []).push(t);
  }
  return out;
}

/** What is wrong with the model seen from 16 sides and four heights: shares of the rays that met it, with places. */
export function lookAt(
  M: Mesh,
  l: Size,
  [front, rear]: readonly [boolean, boolean] = [false, false],
): { holes: string[]; close: string[] } {
  const R = Math.hypot(l.length, l.width, l.height) / 2 + 0.5;
  const step = Math.max(0.045, l.length / 160);
  const holes = new Map<string, number>();
  const close = new Map<string, number>();
  for (let a = 0; a < 16; a++) {
    const az = ((a + 0.37) / 16) * 2 * Math.PI;
    for (const el of [0.03, 0.3, 0.7, 1.2]) {
      // (looking at a coupled end from ahead)
      if (Math.abs(Math.cos(az)) * Math.cos(el) > 0.35 && (Math.cos(az) > 0 ? front : rear)) continue;
      const d: V = [-Math.cos(az) * Math.cos(el), -Math.sin(el), -Math.sin(az) * Math.cos(el)];
      const r: V = [Math.sin(az), 0, -Math.cos(az)];
      const u: V = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
      // (which triangles lie where in this picture: each ray asks only those of its cell)
      const cells = binned(M, r, u, l.height / 2, R);
      for (let i = -R; i < R; i += step * 2.3)
        for (let j = -R; j < R; j += step * 1.7) {
          const o = [0, 1, 2].map(
            (q) => (q === 1 ? l.height / 2 : 0) - d[q]! * 2 * R + r[q]! * i + u[q]! * j,
          ) as V;
          const c =
            cells[Math.floor(((i + R) / (2 * R)) * GRID) * GRID + Math.floor(((j + R) / (2 * R)) * GRID)];
          if (!c) continue;
          const H = hits(M, o, d, c);
          if (!H.length) continue;
          const [dist, t] = H[0]!;
          const at = [0, 1, 2].map((q) => (o[q]! + d[q]! * dist).toFixed(1)).join();
          const facing = -(d[0] * M.n[3 * t]! + d[1] * M.n[3 * t + 1]! + d[2] * M.n[3 * t + 2]!);
          if (Number(at.split(',')[1]) < 0.2 && el < 0.1) continue; // (under it)
          // (edge-on, less than six degrees, it is thinner than a hair;
          // a thin part seen from behind with the body right after it, a pillar on its window, hides nothing)
          const behind = H.slice(1).find(
            ([, s]) => d[0] * M.n[3 * s]! + d[1] * M.n[3 * s + 1]! + d[2] * M.n[3 * s + 2]! < 0,
          );
          if (facing < -0.1 && !(behind && (behind[0] - dist) * Math.min(1, -2 * facing) < 0.06))
            holes.set(`${M.col[t]} at ${at}`, (holes.get(`${M.col[t]} at ${at}`) ?? 0) + 1);
          const next = H[1];
          if (facing > 0.25 && next && M.col[next[1]] !== M.col[t]) {
            const s = next[1];
            const same =
              M.n[3 * s]! * M.n[3 * t]! +
              M.n[3 * s + 1]! * M.n[3 * t + 1]! +
              M.n[3 * s + 2]! * M.n[3 * t + 2]!;
            const gap = (next[0] - dist) * facing;
            if (same > 0.9995 && gap < 0.0095) {
              const key = `${M.col[t]} ${(1000 * gap).toFixed(0)} mm over ${M.col[s]} at ${at}`;
              close.set(key, (close.get(key) ?? 0) + 1);
            }
          }
        }
    }
  }
  // (up to STRAY of the many thousand rays hit the very edge of a panel)
  const list = (m: Map<string, number>): string[] => {
    const all = [...m].sort((a, b) => b[1] - a[1]);
    const sum = all.reduce((q, [, n]) => q + n, 0);
    return sum > STRAY ? all.slice(0, 12).map(([w, n]) => `${n}x ${w}`) : [];
  };
  return { holes: list(holes), close: list(close) };
}
