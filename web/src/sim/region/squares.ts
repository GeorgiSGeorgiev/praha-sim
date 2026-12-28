// The files of the city's squares (pipeline pack/squares.py, docs/schemas.md "squares/"): the streets, traffic,
// footways and walls of 1 km each. This reads them and puts them end to end; order.ts then numbers the streets.
import { decodeContainer, type TypedArray } from '../../data/decode';
import { decodeMacro } from '../data/macro';
import { decodeNetwork, type NetworkData } from '../data/network';
import { decodePeds, type PedData } from '../data/peds';
import type { SolidsFile } from '../peds/solids';
import type { MacroFlows } from '../traffic/demand';
import type { KerbsFile } from '../traffic/kerb-clear';

export const SQUARE_M = 1000;

/** The number of the square at (x, z). */
export function squareAt(x: number, z: number): number {
  return (Math.floor(x / SQUARE_M) + 512) * 1024 + Math.floor(z / SQUARE_M) + 512;
}
/** Its corner nearest to −∞ (m). */
export function squareCorner(q: number): [number, number] {
  return [(Math.floor(q / 1024) - 512) * SQUARE_M, ((q % 1024) - 512) * SQUARE_M];
}

/** What the streets and nodes of a part are numbered in the whole city. */
export interface Numbers {
  edge: Uint32Array;
  node: Uint32Array;
  /** Street ends that meet at each node in the whole city. */
  degree: Uint8Array;
}

export interface Square {
  no: number;
  net: NetworkData;
  roads: Numbers;
  macro: MacroFlows;
  peds: PedData;
  walks: Numbers;
  solids: SolidsFile;
  kerbs: KerbsFile;
  water: Water | null;
}

/** The discharges that close the streets and footways, without and with the barriers (flood.bin). */
export interface Water {
  roadQ: Uint16Array;
  roadQBar: Uint16Array;
  walkQ: Uint16Array;
  walkQBar: Uint16Array;
}

function numbers(s: TypedArray[]): Numbers {
  const [edge, node, degree] = s as [Uint32Array, Uint32Array, Uint8Array];
  return { edge, node, degree };
}

function bag([start, v]: TypedArray[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + 1 < start!.length; i++) out.push(Array.from(v!.subarray(start![i]!, start![i + 1]!)));
  return out;
}

export function decodeSquare(buf: ArrayBuffer): Square {
  const c = decodeContainer(buf);
  if (c.kind !== 8) throw new Error(`square: kind ${c.kind}`);
  const s = (id: number): TypedArray[] => c.sections.get(id)!;
  const bytes = (id: number): ArrayBuffer => (s(id)[0] as Uint8Array).slice().buffer as ArrayBuffer;
  const [version, no] = s(0)[0]!;
  if (version !== 1) throw new Error(`square: version ${version}`);
  const net = decodeNetwork(bytes(1));
  const w = c.sections.get(8) as Uint16Array[] | undefined;
  return {
    no: no!,
    net,
    roads: numbers(s(2)),
    macro: decodeMacro(bytes(3), 2 * net.edgeFrom.length),
    peds: decodePeds(bytes(4)),
    walks: numbers(s(5)),
    solids: { version: 1, lines: bag(s(6)) },
    kerbs: { version: 1, walls: bag(s(7)), trees: Array.from(s(7)[2]!) },
    water: w ? { roadQ: w[0]!, roadQBar: w[1]!, walkQ: w[2]!, walkQBar: w[3]! } : null,
  };
}

type Num = Float32Array | Float64Array | Uint8Array | Uint16Array | Uint32Array | Int16Array | Int32Array;

/** Arrays end to end. */
export function chain<T extends Num>(list: readonly T[]): T {
  let n = 0;
  for (const a of list) n += a.length;
  const out = new (list[0]!.constructor as new (n: number) => T)(n);
  n = 0;
  for (const a of list) {
    out.set(a, n);
    n += a.length;
  }
  return out;
}
/** Rows' starts end to end (`rows`: how many values each part has). */
function starts(list: readonly Uint32Array[]): Uint32Array {
  const out: number[] = [0];
  for (const s of list) {
    const at = out[out.length - 1]!;
    for (let i = 1; i < s.length; i++) out.push(at + s[i]!);
  }
  return Uint32Array.from(out);
}
/** Numbers into another table, each part's moved by where its part begins. */
function moved(list: readonly Uint32Array[], by: readonly number[]): Uint32Array {
  return chain(list.map((a, i) => a.map((v) => v + by[i]!)));
}
function offsets(n: readonly number[]): number[] {
  const out = [0];
  for (const k of n) out.push(out[out.length - 1]! + k);
  return out;
}

/** Networks end to end. Where a street goes on in the next part, its node is there twice (order.ts joins them). */
export function chainNets(parts: readonly NetworkData[]): NetworkData {
  const node = offsets(parts.map((p) => p.nodeX.length));
  const edge = offsets(parts.map((p) => p.edgeFrom.length));
  const all = <T extends Num>(f: (n: NetworkData) => T): T => chain(parts.map(f));
  const out: NetworkData = {
    nodeX: all((n) => n.nodeX),
    nodeZ: all((n) => n.nodeZ),
    nodeFlags: all((n) => n.nodeFlags),
    nodeId: all((n) => n.nodeId),
    edgeFrom: moved(parts.map((n) => n.edgeFrom), node), // prettier-ignore
    edgeTo: moved(parts.map((n) => n.edgeTo), node), // prettier-ignore
    edgeId: all((n) => n.edgeId),
    edgeCls: all((n) => n.edgeCls),
    lanesFwd: all((n) => n.lanesFwd),
    lanesBwd: all((n) => n.lanesBwd),
    speed: all((n) => n.speed),
    edgeFlags: all((n) => n.edgeFlags),
    length: all((n) => n.length),
    vertStart: starts(parts.map((n) => n.vertStart)),
    vx: all((n) => n.vx),
    vz: all((n) => n.vz),
    vy: all((n) => n.vy),
    vflags: all((n) => n.vflags),
  };
  const every = (k: keyof NetworkData): boolean => parts.every((p) => p[k] !== undefined);
  if (every('access')) out.access = all((n) => n.access!);
  if (every('turns')) out.turns = all((n) => n.turns!);
  if (every('walls'))
    out.walls = { start: starts(parts.map((n) => n.walls!.start)), x: all((n) => n.walls!.x), z: all((n) => n.walls!.z) }; // prettier-ignore
  if (every('houses'))
    out.houses = {
      edge: moved(parts.map((n) => n.houses!.edge), edge), // prettier-ignore
      start: starts(parts.map((n) => n.houses!.start)),
      right: all((n) => n.houses!.right),
      left: all((n) => n.houses!.left),
    };
  if (every('corners'))
    out.corners = {
      node: moved(parts.map((n) => n.corners!.node), node), // prettier-ignore
      start: starts(parts.map((n) => n.corners!.start)),
      dx: all((n) => n.corners!.dx),
      dz: all((n) => n.corners!.dz),
    };
  return out;
}

export function chainMacro(parts: readonly MacroFlows[]): MacroFlows {
  const n = parts.reduce((s, p) => s + p.n, 0);
  const [flow, speed] = [new Uint16Array(24 * n), new Uint8Array(24 * n)];
  let o = 0;
  for (let h = 0; h < 24; h++)
    for (const p of parts) {
      flow.set(p.flow.subarray(h * p.n, (h + 1) * p.n), o);
      speed.set(p.speed.subarray(h * p.n, (h + 1) * p.n), o);
      o += p.n;
    }
  const heavy = parts.every((p) => p.heavy) ? chain(parts.map((p) => p.heavy!)) : undefined;
  return { flow, speed, n, heavy };
}

export function chainPeds(parts: readonly PedData[]): PedData {
  const edge = offsets(parts.map((p) => p.net.edgeFrom.length));
  const all = <T extends Num>(f: (p: PedData) => T): T => chain(parts.map(f));
  const out: PedData = {
    net: chainNets(parts.map((p) => p.net)),
    side: all((p) => p.side),
    width: all((p) => p.width),
    walkFlags: all((p) => p.walkFlags),
    spotX: all((p) => p.spotX),
    spotZ: all((p) => p.spotZ),
    spotKind: all((p) => p.spotKind),
    spotWeight: all((p) => p.spotWeight),
    spotEdge: moved(parts.map((p) => p.spotEdge), edge), // prettier-ignore
    spotS: all((p) => p.spotS),
  };
  if (parts.every((p) => p.density)) out.density = all((p) => p.density!);
  if (parts.every((p) => p.tourist)) out.tourist = all((p) => p.tourist!);
  return out;
}
