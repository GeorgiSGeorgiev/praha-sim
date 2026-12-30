// The shores of a tile's water (the rings of its pieces) with what everything along them needs: where the water
// stands, which way it lies, and which stretches are only the tile's border. No three.js.
import { QMARGIN, QSCALE, type Tile } from '../../data/tile';

export const RIVER = 0;
export const POND = 1;
export const STREAM = 2;
/** Step of the water's height at a vertex over its piece's level (m; pipeline pack/tiles.py RISE_M). */
export const RISE_M = 0.05;
const EDGE_EPS = 0.05; // edges on the tile's border are cuts, not shores

export interface Shore {
  piece: number;
  kind: number;
  /** Corners of the ring: place, water level, unit direction into the water (mean of both edges). */
  x: Float64Array;
  z: Float64Array;
  y: Float64Array;
  inX: Float64Array;
  inZ: Float64Array;
  /** Edge i goes from corner i to i + 1 (the last to the first): its length, and whether it is a cut. */
  len: Float64Array;
  cut: Uint8Array;
  /** Water to the left of travel. */
  left: boolean;
}

export function shores(tile: Tile, size: number): Shore[] {
  const W = tile.water;
  const out: Shore[] = [];
  const onBorder = (x: number, z: number): boolean =>
    Math.abs(x) < EDGE_EPS ||
    Math.abs(z) < EDGE_EPS ||
    Math.abs(x - size) < EDGE_EPS ||
    Math.abs(z - size) < EDGE_EPS;
  let ring = 0;
  let v = 0;
  for (let p = 0; p < W.polyRings.length; p++) {
    const level = W.level[p]! / 100;
    for (let r = 0; r < W.polyRings[p]!; r++, ring++) {
      const n = W.ringVerts[ring]!;
      const s: Shore = {
        piece: p,
        kind: W.kind[p]!,
        x: new Float64Array(n),
        z: new Float64Array(n),
        y: new Float64Array(n),
        inX: new Float64Array(n),
        inZ: new Float64Array(n),
        len: new Float64Array(n),
        cut: new Uint8Array(n),
        left: true,
      };
      let area = 0;
      for (let i = 0; i < n; i++) {
        s.x[i] = W.xz[2 * (v + i)]! / QSCALE - QMARGIN;
        s.z[i] = W.xz[2 * (v + i) + 1]! / QSCALE - QMARGIN;
        s.y[i] = level + W.rise[v + i]! * RISE_M;
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        area += s.x[i]! * s.z[j]! - s.x[j]! * s.z[i]!;
        s.len[i] = Math.hypot(s.x[j]! - s.x[i]!, s.z[j]! - s.z[i]!);
        s.cut[i] = onBorder(s.x[i]!, s.z[i]!) && onBorder(s.x[j]!, s.z[j]!) ? 1 : 0;
      }
      // left of travel for a counter-clockwise outer ring (x, z as a plane); an island has the water outside
      s.left = area > 0 === (r === 0);
      const sgn = s.left ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const h = (i + n - 1) % n;
        let nx = 0;
        let nz = 0;
        for (const e of [h, i]) {
          const j = (e + 1) % n;
          if (s.cut[e] || s.len[e]! < 1e-3) continue;
          nx += (-sgn * (s.z[j]! - s.z[e]!)) / s.len[e]!;
          nz += (sgn * (s.x[j]! - s.x[e]!)) / s.len[e]!;
        }
        const l = Math.hypot(nx, nz);
        s.inX[i] = l > 1e-3 ? nx / l : 0;
        s.inZ[i] = l > 1e-3 ? nz / l : 0;
      }
      out.push(s);
      v += n;
    }
  }
  return out;
}

/** A bank ends this far under the water (m). */
export const FOOT_M = 0.4;

export const wave = (x: number, z: number): number =>
  Math.sin(x * 1.31 + z * 0.57) * 0.5 + Math.sin(z * 1.73 - x * 0.41) * 0.5;

/** So far out from the shore's line a bank stays level: the ground's own edge, cut out of a raster, ends under it. */
export const ledge = (kind: number): number => (kind === STREAM ? 0.2 : 0.45);

/** How far a bank reaches out from the lawn's edge until it is FOOT_M under water (m), by its height. */
export function bankRun(high: number, w: number): number {
  return Math.min(3.2, Math.max(0.6, high * 1.6 + 0.5 + 0.25 * w));
}

/** Height of the bank over the water `off` metres out from the lawn's edge. */
function bankAt(from: number, high: number, run: number, level: number): number {
  const off = from - level;
  if (off <= 0) return high;
  const foot = 0.6 * run;
  if (off < foot) return high + ((0.03 - high) * off) / foot;
  return 0.03 - ((FOOT_M + 0.03) * (off - foot)) / (run - foot);
}

const hash = (x: number, z: number, k: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** What stands or lies along the shores, one row each: x, y, z, turn, size, kind (`SHORE_THING`). */
export const SHORE_ROW = 6;
export const SHORE_THING = { stone: 0, reed: 1, cattail: 2, iris: 3, lily: 4 } as const;
const PATCH_M = 26; // plants keep together over about this length of shore

/**
 * Stones, reeds, cattails, irises and water lilies along ponds and streams (estimates: what grows where is not
 * mapped). Plants stand in patches, so that most of a shore stays open; stones lie where no plants are.
 */
export function shoreThings(list: Shore[], ground: (x: number, z: number) => number): Float32Array {
  const out: number[] = [];
  for (const s of list) {
    if (s.kind === RIVER) continue;
    const n = s.x.length;
    const stream = s.kind === STREAM;
    for (let i = 0; i < n; i++) {
      if (s.cut[i]) continue;
      const j = (i + 1) % n;
      const step = stream ? 0.9 : 0.55;
      const k = Math.floor(s.len[i]! / step + hash(s.x[i]!, s.z[i]!, 0));
      for (let c = 0; c < k; c++) {
        const t = (c + hash(s.x[i]!, s.z[i]!, c + 1)) / k;
        const x = s.x[i]! + (s.x[j]! - s.x[i]!) * t;
        const z = s.z[i]! + (s.z[j]! - s.z[i]!) * t;
        const y = s.y[i]! + (s.y[j]! - s.y[i]!) * t;
        const nx = s.inX[i]! + (s.inX[j]! - s.inX[i]!) * t;
        const nz = s.inZ[i]! + (s.inZ[j]! - s.inZ[i]!) * t;
        if (ground(x - nx, z - nz) - y > 1.6) continue; // a wall, no bank
        const high = Math.max(ground(x, z) - y, 0.06);
        const run = bankRun(high, wave(x, z));
        const level = ledge(s.kind);
        const a = hash(x, z, 5);
        const b = hash(x, z, 6);
        const turn = hash(x, z, 7) * Math.PI * 2;
        const patch = soft(x / PATCH_M, z / PATCH_M, 11);
        const which = soft(x / PATCH_M, z / PATCH_M, 23);
        const row = (off: number, up: number, size: number, kind: number): void => {
          out.push(x + nx * off, y + up, z + nz * off, turn, size, kind);
        };
        if (patch > 0.6) {
          if (a < 0.62)
            row(
              level + 0.6 * run + 1.2 * b,
              -0.25,
              0.75 + 0.5 * hash(x, z, 8),
              which > 0.52 ? SHORE_THING.reed : SHORE_THING.cattail,
            );
          else if (a < 0.72) row(level + (0.45 + 0.3 * b) * run, -0.12, 0.8 + 0.4 * b, SHORE_THING.iris);
        } else if (patch < (stream ? 0.5 : 0.56) && a < (stream ? 0.75 : 0.92)) {
          // a pond's edge is laid with boulders, stretch by stretch (photo of Rudolfův rybník)
          const laid = stream ? 0 : 0.5 * Math.min(1, Math.max(0, 1.6 - patch / 0.35));
          const size = (stream ? 0.16 : 0.3) + laid * (0.5 + 0.5 * b) + 0.42 * b * b * b + 0.12 * a;
          // on the slope of the bank, most of them where the water begins
          const off = level + run * (0.12 + 0.62 * Math.sqrt(hash(x, z, 9)));
          row(off, bankAt(off, high, run, level) - 0.28 * size, size, SHORE_THING.stone);
        }
        if (!stream && which > 0.62 && patch < 0.56 && a > 0.55)
          row(2.4 + 3.6 * b, 0.015, 0.7 + 0.6 * hash(x, z, 8), SHORE_THING.lily);
      }
    }
  }
  return Float32Array.from(out);
}

/** Smooth noise 0–1. */
function soft(x: number, z: number, k: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = x - i;
  const v = z - j;
  const a = u * u * (3 - 2 * u);
  const b = v * v * (3 - 2 * v);
  const top = hash(i, j, k) * (1 - a) + hash(i + 1, j, k) * a;
  const low = hash(i, j + 1, k) * (1 - a) + hash(i + 1, j + 1, k) * a;
  return top * (1 - b) + low * b;
}
