// transit.bin.gz decoder (docs/schemas.md, "Simulation globals"): PID GTFS cut to the area and
// deduplicated into patterns and timing profiles. Plain typed arrays; no Three.js, no DOM.
import { decodeContainer, type TypedArray } from '../../data/decode';

/** Height sentinel: the agent is draped on the drawn terrain by the renderer. */
export const DRAPE = 0xffff;
export const VF_DECK = 1;
export const VF_UNDERGROUND = 2;
/** On a deck high over the ground under it (pack/sim_heights.py V_HIGH). */
export const VF_HIGH = 16;

export const MODE = { tram: 0, metro: 1, rail: 2, bus: 3, ferry: 4, funicular: 7, trolleybus: 11 } as const;

/** Bits of a shape vertex (`svf`): on a bridge deck; underground (pipeline pack/sim_heights.py). */
export const SVF_DECK = 1;
export const SVF_UNDER = 2;

/** Bits of `tripDays` over the three days: runs only on a new track (M8), or only until it opens. */
export const ONLY_NEW = 8;
export const ONLY_OLD = 16;

export interface TransitData {
  /** Service dates (yyyymmdd): weekday, Saturday, Sunday. */
  days: number[];
  routeMode: Uint8Array;
  routeColor: Uint32Array;
  stopX: Float32Array;
  stopZ: Float32Array;
  stopFlags: Uint8Array;
  shapeStart: Uint32Array;
  /** Shape vertices in scene metres; y NaN = drape. */
  sx: Float32Array;
  sz: Float32Array;
  sy: Float32Array;
  svf: Uint8Array;
  /** Cumulative distance along its shape per vertex (m). */
  sd: Float32Array;
  /** Heading of the segment starting at each vertex (rad), made on first use (transit/timetable.ts). */
  sh?: Float64Array;
  patShape: Uint16Array;
  patStart: Uint32Array;
  patStop: Uint16Array;
  /** Stop distance along the pattern's shape (m). */
  patDist: Float32Array;
  profPattern: Uint16Array;
  profStart: Uint32Array;
  arr: Uint16Array;
  dep: Uint16Array;
  tripRoute: Uint16Array;
  tripProfile: Uint32Array;
  tripStart: Uint32Array;
  tripDays: Uint8Array;
  /** Longest trip (last departure offset), s: bounds the search for running trips. */
  maxDuration: number;
}

function sec(c: Map<number, TypedArray[]>, id: number): TypedArray[] {
  const s = c.get(id);
  if (!s) throw new Error(`transit.bin: missing section ${id}`);
  return s;
}

/** Heights (u16 cm − 15000, 0xFFFF drape) to metres (NaN = drape). */
export function heightsToMetres(h: Uint16Array): Float32Array {
  const out = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) out[i] = h[i] === DRAPE ? NaN : (h[i]! + 15000) / 100;
  return out;
}

/** Interleaved i32 cm (x, z) to two float arrays in metres. */
export function xzToMetres(xz: Int32Array): [Float32Array, Float32Array] {
  const n = xz.length >> 1;
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = xz[2 * i]! / 100;
    z[i] = xz[2 * i + 1]! / 100;
  }
  return [x, z];
}

type Lines = [Uint32Array, Float32Array, Float32Array, Float32Array, Uint8Array];

/**
 * The shapes' vertices. `thin` (version 2, pack/thin.py): each different one is there once, the shapes name
 * them, and even ones between two others were left out.
 */
function lines(sections: ArrayLike<unknown>, thin: boolean): Lines {
  const [start, xz, y, flags, fill, no] = sections as unknown as [
    Uint32Array,
    Int32Array,
    Uint16Array,
    Uint8Array,
    Uint8Array,
    Int32Array,
  ];
  const [x, z] = xzToMetres(xz);
  const h = heightsToMetres(y);
  if (!thin) return [start, x, z, h, flags];
  const n = start[start.length - 1]!;
  const out: Lines = [
    start,
    new Float32Array(n),
    new Float32Array(n),
    new Float32Array(n),
    new Uint8Array(n),
  ];
  const [, ox, oz, oh, of] = out;
  for (let k = 0, i = 0; k < no.length; k++) {
    const a = no[k]!;
    const b = no[k + 1]!;
    const m = fill[a]! + 1;
    for (let j = 0; j < m; j++, i++) {
      // (what lies between two draped ones is draped: NaN)
      const t = j / m;
      ox[i] = j ? x[a]! + (x[b]! - x[a]!) * t : x[a]!;
      oz[i] = j ? z[a]! + (z[b]! - z[a]!) * t : z[a]!;
      oh[i] = j ? h[a]! + (h[b]! - h[a]!) * t : h[a]!;
      of[i] = flags[a]!;
    }
  }
  return out;
}

export function decodeTransit(buf: ArrayBuffer, days: number[] = []): TransitData {
  const c = decodeContainer(buf);
  if (c.kind !== 3) throw new Error(`transit.bin: kind ${c.kind}`);
  const s = c.sections;
  const meta = sec(s, 0)[0] as Int32Array;
  if (meta[0] !== 1 && meta[0] !== 2) throw new Error(`transit.bin: version ${meta[0]}`);
  const [mode, color] = sec(s, 1) as [Uint8Array, Uint32Array];
  const [stopXz, stopFlags] = sec(s, 2) as [Int32Array, Uint8Array];
  const [shapeStart, sx, sz, sy, svf] = lines(sec(s, 3), meta[0] === 2);
  const [patShape, patStart, patStop, patDistCm] = sec(s, 4) as [
    Uint16Array,
    Uint32Array,
    Uint16Array,
    Uint32Array,
  ];
  const [profPattern, profStart, arr, dep] = sec(s, 5) as [
    Uint16Array,
    Uint32Array,
    Uint16Array,
    Uint16Array,
  ];
  const [tripRoute, tripProfile, tripStart, tripDays] = sec(s, 6) as [
    Uint16Array,
    Uint32Array,
    Uint32Array,
    Uint8Array,
  ];
  const [stopX, stopZ] = xzToMetres(stopXz);
  const sd = new Float32Array(sx.length);
  for (let k = 0; k + 1 < shapeStart.length; k++) {
    let d = 0;
    for (let i = shapeStart[k]!; i < shapeStart[k + 1]!; i++) {
      if (i > shapeStart[k]!) d += Math.hypot(sx[i]! - sx[i - 1]!, sz[i]! - sz[i - 1]!);
      sd[i] = d;
    }
  }
  const patDist = new Float32Array(patDistCm.length);
  for (let i = 0; i < patDist.length; i++) patDist[i] = patDistCm[i]! / 100;
  let maxDuration = 0;
  for (let p = 0; p + 1 < profStart.length; p++)
    maxDuration = Math.max(maxDuration, dep[profStart[p + 1]! - 1] ?? 0);
  return {
    days: days.length ? days : [meta[7]!, meta[8]!, meta[9]!],
    routeMode: mode,
    routeColor: color,
    stopX,
    stopZ,
    stopFlags,
    shapeStart,
    sx,
    sz,
    sy,
    svf,
    sd,
    patShape,
    patStart,
    patStop,
    patDist,
    profPattern,
    profStart,
    arr,
    dep,
    tripRoute,
    tripProfile,
    tripStart,
    tripDays,
    maxDuration,
  };
}
