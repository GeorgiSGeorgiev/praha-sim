// Road and rail edits of the world editor (user request 2026-12-03, "rails and roads"): move a vertex,
// cut a road or track between its junctions, draw a new road, tram track or railway. Applied to the
// drawn lines of every tile here (mesh workers) and to the car network in sim/edit-network.ts, so a
// moved or new road is driven where it is drawn. Pure functions (workers import this).
import { LINE_KIND, QMARGIN, QSCALE, TILE, type TileLines } from '../data/tile';

export type LineKind = 'road' | 'rail' | 'tram';

export type LineEdit =
  /** Move every line vertex within SNAP_M of (x, z) to (nx, nz). */
  | { op: 'move'; x: number; z: number; nx: number; nz: number }
  /**
   * Remove the road or track nearest (x, z) (within CUT_M) between its junctions. pts: the cut road's
   * polyline in the car network (set by the editor), so every tile drops the same stretch; on: only
   * roads or only tracks along it (a street with tram tracks keeps the other).
   */
  | { op: 'cut'; x: number; z: number; pts?: number[]; on?: 'road' | 'rail' }
  /** A new line through pts (scene x, z pairs) of class cls (pack/lines.py classes) and width w (m). */
  | { op: 'add'; kind: LineKind; cls: number; w: number; pts: number[] };

export const SNAP_M = 1.0;
export const CUT_M = 4.0;
/** A drawn segment lies on a cut polyline when its ends and middle are this close to it. */
const ON_CUT_M = 2.5;
/** Rail classes (pack/lines.py RAIL_CLASS): 1 rail, 2 tram. */
export const RAIL_CLS = { rail: 1, tram: 2 } as const;

/** Tiles (tx, tz) an edit can change: those within 60 m of its points. */
export function lineTiles(e: LineEdit, size: number): [number, number][] {
  const flat =
    e.op === 'move' ? [e.x, e.z, e.nx, e.nz] : e.op === 'cut' ? [e.x, e.z, ...(e.pts ?? [])] : e.pts;
  const xs = flat.filter((_, k) => k % 2 === 0);
  const zs = flat.filter((_, k) => k % 2 === 1);
  const pad = 60;
  const out: [number, number][] = [];
  const x0 = Math.floor((Math.min(...xs) - pad) / size);
  const x1 = Math.floor((Math.max(...xs) + pad) / size);
  const z0 = Math.floor((Math.min(...zs) - pad) / size);
  const z1 = Math.floor((Math.max(...zs) + pad) / size);
  for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) out.push([tx, tz]);
  return out;
}

export function sanitizeLines(raw: unknown): LineEdit[] {
  const out: LineEdit[] = [];
  if (!Array.isArray(raw)) return out;
  const fin = (...v: unknown[]) => v.every((x) => typeof x === 'number' && Number.isFinite(x));
  for (const e of raw as Record<string, unknown>[]) {
    if (!e || typeof e !== 'object') continue;
    if (e.op === 'move' && fin(e.x, e.z, e.nx, e.nz)) out.push(e as LineEdit);
    else if (e.op === 'cut' && fin(e.x, e.z))
      out.push(
        Array.isArray(e.pts) && e.pts.length >= 4 && fin(...(e.pts as unknown[]))
          ? {
              op: 'cut',
              x: e.x as number,
              z: e.z as number,
              pts: e.pts as number[],
              on: e.on === 'rail' ? 'rail' : 'road',
            }
          : { op: 'cut', x: e.x as number, z: e.z as number },
      );
    else if (
      e.op === 'add' &&
      (e.kind === 'road' || e.kind === 'rail' || e.kind === 'tram') &&
      fin(e.cls, e.w) &&
      Array.isArray(e.pts) &&
      e.pts.length >= 4 &&
      e.pts.length % 2 === 0 &&
      fin(...(e.pts as unknown[]))
    )
      out.push(e as LineEdit);
  }
  return out;
}

/** A tile line in scene metres while it is edited. */
interface Work {
  kind: number;
  cls: number;
  flags: number;
  width: number;
  x: number[];
  z: number[];
  h: number[] | null;
}

const HEIGHTS = 2; // LFLAG.heights

/** Distance from (px, pz) to segment a–b and the parameter of the nearest point. */
export function segDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): [number, number] {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const u = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l2));
  return [Math.hypot(ax + u * dx - px, az + u * dz - pz), u];
}

/** Clip polyline (scene metres) to the box [x0, x1] × [z0, z1]: the runs inside. */
export function clipPolyline(
  xs: number[],
  zs: number[],
  x0: number,
  z0: number,
  x1: number,
  z1: number,
): [number[], number[]][] {
  const runs: [number[], number[]][] = [];
  let cx: number[] = [];
  let cz: number[] = [];
  const flush = () => {
    if (cx.length >= 2) runs.push([cx, cz]);
    cx = [];
    cz = [];
  };
  for (let k = 0; k + 1 < xs.length; k++) {
    // Liang–Barsky
    const ax = xs[k]!;
    const az = zs[k]!;
    const dx = xs[k + 1]! - ax;
    const dz = zs[k + 1]! - az;
    let t0 = 0;
    let t1 = 1;
    let ok = true;
    for (const [p, q] of [
      [-dx, ax - x0],
      [dx, x1 - ax],
      [-dz, az - z0],
      [dz, z1 - az],
    ] as const) {
      if (p === 0) {
        if (q < 0) ok = false;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!ok || t0 > t1) {
      flush();
      continue;
    }
    const sx = ax + t0 * dx;
    const sz = az + t0 * dz;
    if (!cx.length || Math.hypot(cx[cx.length - 1]! - sx, cz[cz.length - 1]! - sz) > 1e-6) {
      if (cx.length) flush();
      cx.push(sx);
      cz.push(sz);
    }
    cx.push(ax + t1 * dx);
    cz.push(az + t1 * dz);
    if (t1 < 1) flush();
  }
  flush();
  return runs;
}

/** Junction vertices of road or rail lines: line ends and vertices shared by two or more lines. */
function junctions(lines: Work[]): Set<string> {
  const count = new Map<string, number>();
  const key = (x: number, z: number) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
  for (const l of lines) {
    if (l.kind !== LINE_KIND.road && l.kind !== LINE_KIND.rail) continue;
    for (let k = 0; k < l.x.length; k++) {
      const q = key(l.x[k]!, l.z[k]!);
      count.set(q, (count.get(q) ?? 0) + (k === 0 || k === l.x.length - 1 ? 2 : 1));
    }
  }
  const out = new Set<string>();
  for (const [q, n] of count) if (n >= 2) out.add(q);
  return out;
}

/** Distance from (x, z) to the polyline pts. */
function polyDist(pts: number[], x: number, z: number): number {
  let d = Infinity;
  for (let k = 0; k + 3 < pts.length; k += 2)
    d = Math.min(d, segDist(x, z, pts[k]!, pts[k + 1]!, pts[k + 2]!, pts[k + 3]!)[0]);
  return d;
}

/** Drop the road and rail segments lying along pts (lines are split around them). */
function cutAlong(lines: Work[], pts: number[], kind: number): boolean {
  let hit = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]!;
    if (l.kind !== kind) continue;
    const on = (k: number) =>
      polyDist(pts, l.x[k]!, l.z[k]!) < ON_CUT_M &&
      polyDist(pts, l.x[k + 1]!, l.z[k + 1]!) < ON_CUT_M &&
      polyDist(pts, (l.x[k]! + l.x[k + 1]!) / 2, (l.z[k]! + l.z[k + 1]!) / 2) < ON_CUT_M;
    const parts: Work[] = [];
    let s = 0;
    let cut = false;
    for (let k = 0; k + 1 < l.x.length; k++) {
      if (!on(k)) continue;
      cut = true;
      if (k > s) parts.push(slice(l, s, k));
      s = k + 1;
    }
    if (!cut) continue;
    if (s < l.x.length - 1) parts.push(slice(l, s, l.x.length - 1));
    lines.splice(i, 1, ...parts);
    hit = true;
  }
  return hit;
}

function slice(l: Work, s: number, t: number): Work {
  return { ...l, x: l.x.slice(s, t + 1), z: l.z.slice(s, t + 1), h: l.h ? l.h.slice(s, t + 1) : null };
}

/**
 * Apply line edits to a tile's lines (in place: the TileLines arrays are replaced). The tile corner
 * is at scene (ox, oz). Returns how many edits changed something in this tile.
 */
export function applyTileLines(L: TileLines, ox: number, oz: number, edits: readonly LineEdit[]): number {
  if (!edits.length) return 0;
  const q2s = (q: number, o: number) => q / QSCALE - QMARGIN + o;
  const lines: Work[] = [];
  let v = 0;
  let hv = 0;
  for (let i = 0; i < L.count; i++) {
    const n = L.vertCount[i]!;
    const hasH = (L.flags[i]! & HEIGHTS) !== 0;
    const w: Work = {
      kind: L.kind[i]!,
      cls: L.cls[i]!,
      flags: L.flags[i]!,
      width: L.width[i]!,
      x: [],
      z: [],
      h: hasH ? [] : null,
    };
    for (let k = 0; k < n; k++, v++) {
      w.x.push(q2s(L.xz[2 * v]!, ox));
      w.z.push(q2s(L.xz[2 * v + 1]!, oz));
      if (hasH) w.h!.push(L.heights[hv++]!);
    }
    lines.push(w);
  }
  let changed = 0;
  for (const e of edits) {
    if (e.op === 'move') {
      let hit = false;
      for (const l of lines)
        for (let k = 0; k < l.x.length; k++)
          if (Math.hypot(l.x[k]! - e.x, l.z[k]! - e.z) <= SNAP_M) {
            l.x[k] = e.nx;
            l.z[k] = e.nz;
            hit = true;
          }
      if (hit) changed++;
    } else if (e.op === 'cut' && e.pts) {
      if (cutAlong(lines, e.pts, e.on === 'rail' ? LINE_KIND.rail : LINE_KIND.road)) changed++;
    } else if (e.op === 'cut') {
      let best = CUT_M;
      let bi = -1;
      let bk = -1;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!;
        if (l.kind !== LINE_KIND.road && l.kind !== LINE_KIND.rail) continue;
        for (let k = 0; k + 1 < l.x.length; k++) {
          const [d] = segDist(e.x, e.z, l.x[k]!, l.z[k]!, l.x[k + 1]!, l.z[k + 1]!);
          if (d < best) {
            best = d;
            bi = i;
            bk = k;
          }
        }
      }
      if (bi < 0) continue;
      const J = junctions(lines);
      const l = lines[bi]!;
      const isJ = (k: number) => J.has(`${Math.round(l.x[k]! * 2)},${Math.round(l.z[k]! * 2)}`);
      let a = bk;
      while (a > 0 && !isJ(a)) a--;
      let b = bk + 1;
      while (b < l.x.length - 1 && !isJ(b)) b++;
      const keep: Work[] = [];
      if (a > 0) keep.push(slice(l, 0, a));
      if (b < l.x.length - 1) keep.push(slice(l, b, l.x.length - 1));
      lines.splice(bi, 1, ...keep);
      changed++;
    } else {
      const kind = e.kind === 'road' ? LINE_KIND.road : LINE_KIND.rail;
      const cls = e.kind === 'road' ? e.cls : e.kind === 'tram' ? RAIL_CLS.tram : e.cls;
      const xs: number[] = [];
      const zs: number[] = [];
      for (let k = 0; k < e.pts.length; k += 2) {
        xs.push(e.pts[k]!);
        zs.push(e.pts[k + 1]!);
      }
      const runs = clipPolyline(xs, zs, ox, oz, ox + TILE, oz + TILE);
      for (const [rx, rz] of runs)
        lines.push({
          kind,
          cls,
          flags: e.kind === 'road' && e.cls <= 9 ? 4 : 0, // LFLAG.drivable
          width: Math.round(e.w * 4),
          x: rx,
          z: rz,
          h: null,
        });
      if (runs.length) changed++;
    }
  }
  if (!changed) return 0;
  // back to the packed arrays
  const kept = lines.filter((l) => l.x.length >= 2);
  const total = kept.reduce((s, l) => s + l.x.length, 0);
  const totalH = kept.reduce((s, l) => s + (l.h ? l.h.length : 0), 0);
  const s2q = (m: number, o: number) => Math.min(65535, Math.max(0, Math.round((m - o + QMARGIN) * QSCALE)));
  L.count = kept.length;
  L.kind = Uint8Array.from(kept, (l) => l.kind);
  L.cls = Uint8Array.from(kept, (l) => l.cls);
  L.flags = Uint8Array.from(kept, (l) => l.flags);
  L.width = Uint8Array.from(kept, (l) => Math.min(255, l.width));
  L.vertCount = Uint16Array.from(kept, (l) => l.x.length);
  L.xz = new Uint16Array(total * 2);
  L.heights = new Uint16Array(totalH);
  let p = 0;
  let ph = 0;
  for (const l of kept) {
    for (let k = 0; k < l.x.length; k++, p++) {
      L.xz[2 * p] = s2q(l.x[k]!, ox);
      L.xz[2 * p + 1] = s2q(l.z[k]!, oz);
    }
    if (l.h) for (const y of l.h) L.heights[ph++] = y;
  }
  return changed;
}
