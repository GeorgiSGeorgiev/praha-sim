// flood.bin.gz decoder (docs/schemas.md, "Simulation globals"; pipeline stage 12_flood, pack/sim_flood.py):
// the flood model of the pilot. A water-surface profile along the Vltava (per chainage station and
// discharge step), every 5 m cell that can get wet with its ground height and the discharge at which it
// does (without and with the flood barriers), the discharge that closes each road and walkway edge, and
// the barrier lines. Discharges are m³/s at Chuchle; 65535 = never.
import { decodeContainer, type TypedArray } from '../../data/decode';
import { heightsToMetres } from './transit';

export const NEVER_Q = 65535;

export interface FloodData {
  /** Discharge ladder (m³/s), ascending. */
  q: Uint16Array;
  /** Chainage stations (scene x, z) and the water surface per station and step: wse[c·S + k] (m). */
  chainX: Float32Array;
  chainZ: Float32Array;
  wse: Float32Array;
  /** Grid: origin corner (m), cell size (m), columns. */
  x0: number;
  z0: number;
  cell: number;
  nx: number;
  nz: number;
  /** Cells that can get wet: grid index, ground (m), chainage station, wet discharge without/with barriers. */
  index: Uint32Array;
  ground: Float32Array;
  chain: Uint16Array;
  wetQ: Uint16Array;
  wetQBar: Uint16Array;
  /** Per network.bin edge and per peds.bin edge: the discharge that closes it, without/with barriers. */
  roadQ: Uint16Array;
  roadQBar: Uint16Array;
  walkQ: Uint16Array;
  walkQBar: Uint16Array;
  /** Barrier lines: CSR polylines (scene x, z), crest height (m), mobile (1) or fixed (0). */
  barStart: Uint32Array;
  barX: Float32Array;
  barZ: Float32Array;
  barTop: Float32Array;
  barMobile: Uint8Array;
}

function sec(c: Map<number, TypedArray[]>, id: number): TypedArray[] {
  const s = c.get(id);
  if (!s) throw new Error(`flood.bin: missing section ${id}`);
  return s;
}

function xz(a: Int32Array): [Float32Array, Float32Array] {
  const n = a.length >> 1;
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = a[2 * i]! / 100;
    z[i] = a[2 * i + 1]! / 100;
  }
  return [x, z];
}

export function decodeFlood(buf: ArrayBuffer): FloodData {
  const c = decodeContainer(buf);
  if (c.kind !== 7) throw new Error(`flood.bin: kind ${c.kind}`);
  const meta = sec(c.sections, 0)[0] as Int32Array;
  if (meta[0] !== 1) throw new Error(`flood.bin: version ${meta[0]}`);
  const [q, chainXz, wse] = sec(c.sections, 1) as [Uint16Array, Int32Array, Uint16Array];
  const [index, ground, chain, wetQ, wetQBar] = sec(c.sections, 2) as [
    Uint32Array,
    Uint16Array,
    Uint16Array,
    Uint16Array,
    Uint16Array,
  ];
  const [roadQ, roadQBar] = sec(c.sections, 3) as [Uint16Array, Uint16Array];
  const [walkQ, walkQBar] = sec(c.sections, 4) as [Uint16Array, Uint16Array];
  const [barStart, barXz, barTop, barMobile] = sec(c.sections, 5) as [
    Uint32Array,
    Int32Array,
    Uint16Array,
    Uint8Array,
  ];
  const [chainX, chainZ] = xz(chainXz);
  const [barX, barZ] = xz(barXz);
  return {
    q,
    chainX,
    chainZ,
    wse: heightsToMetres(wse),
    x0: meta[5]! / 100,
    z0: meta[6]! / 100,
    cell: meta[4]! / 100,
    nx: meta[7]!,
    nz: meta[8]!,
    index,
    ground: heightsToMetres(ground),
    chain,
    wetQ,
    wetQBar,
    roadQ,
    roadQBar,
    walkQ,
    walkQBar,
    barStart,
    barX,
    barZ,
    barTop: heightsToMetres(barTop),
    barMobile,
  };
}

/** Water surface (m) at chainage station c for discharge q, interpolated between steps (clamped). */
export function wseAt(d: FloodData, c: number, q: number): number {
  const S = d.q.length;
  const base = c * S;
  if (q <= d.q[0]!) return d.wse[base]!;
  for (let k = 1; k < S; k++) {
    if (q <= d.q[k]!) {
      const t = (q - d.q[k - 1]!) / (d.q[k]! - d.q[k - 1]!);
      return d.wse[base + k - 1]! + t * (d.wse[base + k]! - d.wse[base + k - 1]!);
    }
  }
  return d.wse[base + S - 1]!;
}
