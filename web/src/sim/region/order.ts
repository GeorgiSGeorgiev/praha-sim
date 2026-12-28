// The streets and footways of the squares the simulation holds (M9 round 2), numbered so that more can be added: a
// region is a list of batches of squares in the order they were loaded. The streets of the first batch come first,
// then those of the second, so what was numbered stays numbered the same when a batch is added (diff.ts and graft.ts
// build on that). One batch with every square gives exactly the files of the whole city, in their order.
import { NODE_BOUNDARY, type NetworkData } from '../data/network';
import type { PedData } from '../data/peds';
import type { SolidsFile } from '../peds/solids';
import type { MacroFlows } from '../traffic/demand';
import type { KerbsFile } from '../traffic/kerb-clear';
import { chain, chainMacro, chainNets, chainPeds, type Numbers, type Square, type Water } from './squares';

/** Which street of the parts (put end to end) comes where. */
interface Order {
  /** Per street and node, where it stands in the parts. */
  edges: Uint32Array;
  nodes: Uint32Array;
  /** Per street and node of the parts, its number now. */
  edgeAt: Int32Array;
  nodeAt: Int32Array;
  /** Per street and node of the parts, the batch it came with. */
  edgeBatch: Uint16Array;
  nodeBatch: Uint16Array;
  /** The number of each street in the whole city. */
  edgeNo: Uint32Array;
  /** 1: some of its streets are not loaded. */
  rim: Uint8Array;
}

function orderOf(parts: readonly Numbers[], batchOf: readonly number[], net: NetworkData): Order {
  const edgeNo = chain(parts.map((p) => p.edge));
  const nodeNo = chain(parts.map((p) => p.node));
  const degree = chain(parts.map((p) => p.degree));
  const [E, N] = [edgeNo.length, nodeNo.length];
  const [edgeBatch, nodeBatch] = [new Uint16Array(E), new Uint16Array(N)];
  let [e0, n0] = [0, 0];
  parts.forEach((p, i) => {
    edgeBatch.fill(batchOf[i]!, e0, (e0 += p.edge.length));
    nodeBatch.fill(batchOf[i]!, n0, (n0 += p.node.length));
  });
  const edges = Uint32Array.from(edgeNo.keys()).sort(
    (p, q) => edgeBatch[p]! - edgeBatch[q]! || edgeNo[p]! - edgeNo[q]!,
  );
  const edgeAt = new Int32Array(E);
  edges.forEach((e, i) => (edgeAt[e] = i));
  // a node on the edge of two squares is there twice: once, with the batch that had it first
  const byNode = Uint32Array.from(nodeNo.keys()).sort(
    (p, q) => nodeBatch[p]! - nodeBatch[q]! || nodeNo[p]! - nodeNo[q]!,
  );
  const now = new Map<number, number>();
  const nodeAt = new Int32Array(N);
  const nodes: number[] = [];
  for (const p of byNode) {
    const had = now.get(nodeNo[p]!);
    if (had === undefined) {
      now.set(nodeNo[p]!, nodes.length);
      nodeAt[p] = nodes.length;
      nodes.push(p);
    } else nodeAt[p] = had;
  }
  const met = new Uint16Array(nodes.length);
  for (let e = 0; e < E; e++)
    for (const n of [net.edgeFrom[e]!, net.edgeTo[e]!]) met[nodeAt[n]!] = met[nodeAt[n]!]! + 1;
  const rim = Uint8Array.from(nodes, (p, i) => (met[i]! < degree[p]! ? 1 : 0));
  return {
    edges,
    nodes: Uint32Array.from(nodes),
    edgeAt,
    nodeAt,
    edgeBatch,
    nodeBatch,
    edgeNo: pick(edgeNo, edges),
    rim,
  };
}

type Num = Float32Array | Float64Array | Uint8Array | Uint16Array | Uint32Array | Int16Array | Int32Array;

/** `a` in the order of `of`, `w` values each. */
export function pick<T extends Num>(a: T, of: Uint32Array, w = 1): T {
  const out = new (a.constructor as new (n: number) => T)(of.length * w);
  for (let i = 0; i < of.length; i++) for (let k = 0; k < w; k++) out[i * w + k] = a[of[i]! * w + k]!;
  return out;
}

/** Rows of different length (`start`, one more than rows) in the order of `of`: the new starts, and which values. */
export function rows(start: Uint32Array, of: Uint32Array): { start: Uint32Array; take: Uint32Array } {
  const s = new Uint32Array(of.length + 1);
  for (let i = 0; i < of.length; i++) s[i + 1] = s[i]! + start[of[i]! + 1]! - start[of[i]!]!;
  const take = new Uint32Array(s[of.length]!);
  for (let i = 0; i < of.length; i++)
    for (let k = s[i]!, j = start[of[i]!]!; k < s[i + 1]!; k++, j++) take[k] = j;
  return { start: s, take };
}

/** Rows of a side table with the number of a street or node (`key`), in the order of the new numbers. */
function keyed(key: Uint32Array, at: Int32Array, once = true): { of: Uint32Array; key: Uint32Array } {
  const all = Uint32Array.from(key.keys()).sort((p, q) => at[key[p]!]! - at[key[q]!]! || p - q);
  // (a node on the edge of two squares brings its rows with both)
  const of = once ? all.filter((i, k) => !k || at[key[i]!] !== at[key[all[k - 1]!]!]) : all;
  return { of, key: Uint32Array.from(of, (i) => at[key[i]!]!) };
}

function sortNet(net: NetworkData, c: Order): NetworkData {
  const v = rows(net.vertStart, c.edges);
  const nodeFlags = pick(net.nodeFlags, c.nodes);
  // where the region ends cars leave and come, as at the edge of the city
  for (let n = 0; n < nodeFlags.length; n++) if (c.rim[n]) nodeFlags[n]! |= NODE_BOUNDARY;
  const out: NetworkData = {
    nodeX: pick(net.nodeX, c.nodes),
    nodeZ: pick(net.nodeZ, c.nodes),
    nodeFlags,
    nodeId: pick(net.nodeId, c.nodes),
    edgeFrom: Uint32Array.from(c.edges, (e) => c.nodeAt[net.edgeFrom[e]!]!),
    edgeTo: Uint32Array.from(c.edges, (e) => c.nodeAt[net.edgeTo[e]!]!),
    edgeId: pick(net.edgeId, c.edges),
    edgeCls: pick(net.edgeCls, c.edges),
    lanesFwd: pick(net.lanesFwd, c.edges),
    lanesBwd: pick(net.lanesBwd, c.edges),
    speed: pick(net.speed, c.edges),
    edgeFlags: pick(net.edgeFlags, c.edges),
    length: pick(net.length, c.edges),
    vertStart: v.start,
    vx: pick(net.vx, v.take),
    vz: pick(net.vz, v.take),
    vy: pick(net.vy, v.take),
    vflags: pick(net.vflags, v.take),
  };
  if (net.access) out.access = pick(net.access, c.edges);
  if (net.turns) out.turns = pick(net.turns, c.edges, 2);
  if (net.walls) out.walls = net.walls;
  if (net.houses) {
    const k = keyed(net.houses.edge, c.edgeAt);
    const r = rows(net.houses.start, k.of);
    out.houses = { edge: k.key, start: r.start, right: pick(net.houses.right, r.take), left: pick(net.houses.left, r.take) }; // prettier-ignore
  }
  if (net.corners) {
    const k = keyed(net.corners.node, c.nodeAt);
    const r = rows(net.corners.start, k.of);
    out.corners = { node: k.key, start: r.start, dx: pick(net.corners.dx, r.take), dz: pick(net.corners.dz, r.take) }; // prettier-ignore
  }
  return out;
}

function sortMacro(m: MacroFlows, c: Order): MacroFlows {
  const links = new Uint32Array(2 * c.edges.length);
  c.edges.forEach((e, i) => {
    links[2 * i] = 2 * e;
    links[2 * i + 1] = 2 * e + 1;
  });
  // (hour by hour, all streets of one hour together)
  const n = links.length;
  const flow = new Uint16Array(24 * n);
  const speed = new Uint8Array(24 * n);
  for (let h = 0; h < 24; h++)
    for (let l = 0; l < n; l++) {
      flow[h * n + l] = m.flow[h * m.n + links[l]!]!;
      speed[h * n + l] = m.speed[h * m.n + links[l]!]!;
    }
  return { flow, speed, n, heavy: m.heavy ? pick(m.heavy, links) : undefined };
}

function sortPeds(p: PedData, c: Order): PedData {
  const spot = keyed(p.spotEdge, c.edgeAt, false);
  const out: PedData = {
    net: sortNet(p.net, c),
    side: pick(p.side, c.edges),
    width: pick(p.width, c.edges),
    walkFlags: pick(p.walkFlags, c.edges),
    spotX: pick(p.spotX, spot.of),
    spotZ: pick(p.spotZ, spot.of),
    spotKind: pick(p.spotKind, spot.of),
    spotWeight: pick(p.spotWeight, spot.of),
    spotEdge: spot.key,
    spotS: pick(p.spotS, spot.of),
  };
  if (p.density) out.density = pick(p.density, c.edges);
  if (p.tourist) out.tourist = pick(p.tourist, c.edges);
  return out;
}

/** What the simulation reads of its region. */
export interface Region {
  net: NetworkData;
  macro: MacroFlows;
  peds: PedData;
  solids: SolidsFile;
  kerbs: KerbsFile;
  water: Water | null;
  /** Per street and walkway, its number in the whole city (what other files name them by). */
  roadNo: Uint32Array;
  walkNo: Uint32Array;
}

/** The squares of all batches as one city, those of the first batch first. */
export function regionOf(batches: readonly (readonly Square[])[]): Region {
  const parts = batches.flatMap((b) => [...b].sort((p, q) => p.no - q.no));
  const batchOf = batches.flatMap((b, i) => b.map(() => i));
  const net = chainNets(parts.map((p) => p.net));
  const peds = chainPeds(parts.map((p) => p.peds));
  const roads = orderOf(parts.map((p) => p.roads), batchOf, net); // prettier-ignore
  const walks = orderOf(parts.map((p) => p.walks), batchOf, peds.net); // prettier-ignore
  return {
    net: sortNet(net, roads),
    macro: sortMacro(chainMacro(parts.map((p) => p.macro)), roads),
    peds: sortPeds(peds, walks),
    solids: { version: 1, lines: parts.flatMap((p) => p.solids.lines) },
    kerbs: {
      version: 1,
      walls: parts.flatMap((p) => p.kerbs.walls),
      trees: parts.flatMap((p) => p.kerbs.trees),
    },
    water: waterOf(parts, roads.edges, walks.edges),
    roadNo: roads.edgeNo,
    walkNo: walks.edgeNo,
  };
}

function waterOf(parts: readonly Square[], roads: Uint32Array, walks: Uint32Array): Water | null {
  if (parts.some((p) => !p.water)) return null;
  const of = (k: keyof Water, order: Uint32Array): Uint16Array =>
    pick(chain(parts.map((p) => p.water![k])), order);
  return {
    roadQ: of('roadQ', roads),
    roadQBar: of('roadQBar', roads),
    walkQ: of('walkQ', walks),
    walkQBar: of('walkQBar', walks),
  };
}

/** Where each street of the whole city is in the region. */
export function whereabouts(no: Uint32Array): Map<number, number> {
  const out = new Map<number, number>();
  no.forEach((n, i) => out.set(n, i));
  return out;
}
