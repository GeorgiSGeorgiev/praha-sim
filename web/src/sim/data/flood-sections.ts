// The mobile flood barriers in sections (M6b Part 5): barrier lines near each other form one section, and
// every cell, road and walkway the barriers protect belongs to the section nearest it (an approximation:
// the model only knows the water with no barrier or with all of them, pipeline flood/model.py). The
// section that protects the lowest ground is built first and taken down last. Pure functions of
// flood.bin, so the simulation and the drawing agree without sending more than which sections stand.
import { NEVER_Q, type FloodData } from './flood';

/** Lines whose ends are this near belong to one section (m); more if there would be too many. */
const JOIN_M = 80;
const MAX_SECTIONS = 24;
/** Barrier lines are sampled this often to find the nearest one (m). */
const SAMPLE_M = 10;
/** A section is reached when this share of the cells it protects would be wet (a stray low cell is not). */
const NEED_SHARE = 0.05;
/** The least share of the building time a section takes, whatever its length. */
const MIN_SHARE = 0.02;

export interface FloodSections {
  /** Number of sections, in building order. */
  n: number;
  /** Per barrier line: its section, or -1 (fixed walls: they always stand). */
  ofLine: Int8Array;
  /** Per wettable cell: the section that keeps it dry, or -1 (none does). */
  ofCell: Int8Array;
  /** Per section: the discharge at which water reaches what it protects; its middle; its length (m). */
  need: Float32Array;
  x: Float32Array;
  z: Float32Array;
  len: Float32Array;
  /** Per section: the building progress (0–1) at which work on it starts and at which it stands. */
  from: Float32Array;
  to: Float32Array;
  nearest(x: number, z: number): number;
}

export function floodSections(d: FloodData): FloodSections {
  const lines: number[] = [];
  for (let b = 0; b + 1 < d.barStart.length; b++) if (d.barMobile[b]) lines.push(b);
  // samples along the lines
  const sx: number[] = [];
  const sz: number[] = [];
  const sl: number[] = [];
  const length = new Map<number, number>();
  for (const b of lines) {
    let sum = 0;
    for (let v = d.barStart[b]!; v + 1 < d.barStart[b + 1]!; v++) {
      const dx = d.barX[v + 1]! - d.barX[v]!;
      const dz = d.barZ[v + 1]! - d.barZ[v]!;
      const m = Math.hypot(dx, dz);
      sum += m;
      const k = Math.max(1, Math.ceil(m / SAMPLE_M));
      for (let j = 0; j <= k; j++) {
        sx.push(d.barX[v]! + (dx * j) / k);
        sz.push(d.barZ[v]! + (dz * j) / k);
        sl.push(b);
      }
    }
    length.set(b, sum);
  }
  // lines joined into groups, with a longer reach until there are few enough
  let group = new Map<number, number>();
  let ids: number[] = [];
  for (let join = JOIN_M; ; join *= 1.5) {
    group = joined(lines, sx, sz, sl, join);
    ids = [...new Set(group.values())];
    if (ids.length <= MAX_SECTIONS) break;
  }
  const n = ids.length;
  const raw = (x: number, z: number): number => {
    let best = Infinity;
    let line = -1;
    for (let k = 0; k < sx.length; k++) {
      const q = (sx[k]! - x) ** 2 + (sz[k]! - z) ** 2;
      if (q < best) {
        best = q;
        line = sl[k]!;
      }
    }
    return line < 0 ? -1 : ids.indexOf(group.get(line)!);
  };
  // what each protects, and from which discharge
  const cellRaw = new Int8Array(d.index.length).fill(-1);
  const wets: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < d.index.length; i++) {
    if (d.wetQ[i] === d.wetQBar[i]) continue;
    const ix = d.index[i]! % d.nx;
    const iz = (d.index[i]! - ix) / d.nx;
    const s = raw(d.x0 + (ix + 0.5) * d.cell, d.z0 + (iz + 0.5) * d.cell);
    cellRaw[i] = s;
    if (s >= 0) wets[s]!.push(d.wetQ[i]!);
  }
  const need0 = wets.map((q) =>
    q.length ? q.sort((a, b) => a - b)[Math.floor(q.length * NEED_SHARE)]! : NEVER_Q,
  );
  // building order: the lowest ground first
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => need0[a]! - need0[b]! || a - b);
  const rank = new Int8Array(n);
  order.forEach((k, r) => (rank[k] = r));
  const ofLine = new Int8Array(Math.max(0, d.barStart.length - 1)).fill(-1);
  const out: FloodSections = {
    n,
    ofLine,
    ofCell: cellRaw.map((s) => (s < 0 ? -1 : rank[s]!)),
    need: Float32Array.from(order, (k) => need0[k]!),
    x: new Float32Array(n),
    z: new Float32Array(n),
    len: new Float32Array(n),
    from: new Float32Array(n),
    to: new Float32Array(n),
    nearest: (x, z) => {
      const s = raw(x, z);
      return s < 0 ? -1 : rank[s]!;
    },
  };
  const best = new Float32Array(n);
  for (const b of lines) {
    const s = rank[ids.indexOf(group.get(b)!)]!;
    const m = length.get(b)!;
    ofLine[b] = s;
    out.len[s] = out.len[s]! + m;
    if (m >= best[s]!) {
      // its place on the map: the middle of its longest line
      best[s] = m;
      const v = (d.barStart[b]! + d.barStart[b + 1]!) >> 1;
      out.x[s] = d.barX[v]!;
      out.z[s] = d.barZ[v]!;
    }
  }
  let total = 0;
  for (let s = 0; s < n; s++) total += out.len[s]!;
  const share = Array.from(out.len, (m) => Math.max(MIN_SHARE, m / (total || 1)));
  const sum = share.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  for (let s = 0; s < n; s++) {
    out.from[s] = at;
    at += share[s]! / sum;
    out.to[s] = s === n - 1 ? 1 : at;
  }
  return out;
}

/** Lines whose samples come within `join` m of each other, as groups (line → a line that names it). */
function joined(
  lines: number[],
  sx: number[],
  sz: number[],
  sl: number[],
  join: number,
): Map<number, number> {
  const up = new Map(lines.map((b) => [b, b]));
  const root = (b: number): number => {
    let r = b;
    while (up.get(r) !== r) r = up.get(r)!;
    return r;
  };
  for (let i = 0; i < sx.length; i++)
    for (let j = i + 1; j < sx.length; j++) {
      if (sl[i] === sl[j] || Math.abs(sx[i]! - sx[j]!) > join || Math.abs(sz[i]! - sz[j]!) > join) continue;
      if (Math.hypot(sx[i]! - sx[j]!, sz[i]! - sz[j]!) <= join) up.set(root(sl[i]!), root(sl[j]!));
    }
  return new Map(lines.map((b) => [b, root(b)]));
}

/** Bits of the sections that stand at building progress p; `lost` ones do not (the water came first). */
export function standing(s: FloodSections, p: number, lost: number): number {
  let m = 0;
  for (let k = 0; k < s.n; k++) if (p >= s.to[k]! - 1e-6 && !(lost & (1 << k))) m |= 1 << k;
  return m;
}

/** How much of section k is built at progress p (0–1). */
export function builtShare(s: FloodSections, k: number, p: number): number {
  const w = s.to[k]! - s.from[k]!;
  return w <= 0 ? (p >= s.to[k]! ? 1 : 0) : Math.min(1, Math.max(0, (p - s.from[k]!) / w));
}

/** Section per edge of a network (by its middle vertex), for the edges the barriers protect; else -1. */
export function edgeSections(
  s: FloodSections,
  net: { vertStart: ArrayLike<number>; vx: ArrayLike<number>; vz: ArrayLike<number> },
  free: Uint16Array,
  bar: Uint16Array,
): Int8Array {
  const out = new Int8Array(free.length).fill(-1);
  for (let e = 0; e < free.length && e + 1 < net.vertStart.length; e++) {
    if (free[e] === bar[e]) continue;
    const v = (net.vertStart[e]! + net.vertStart[e + 1]! - 1) >> 1;
    out[e] = s.nearest(net.vx[v]!, net.vz[v]!);
  }
  return out;
}
