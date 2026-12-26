// People for the small town (town.ts): pavements along the four streets of its junction and a zebra over each, and the
// real pedestrian system on them.
import { ARCH } from '../../../src/sim/peds/archetypes';
import { PedSystem } from '../../../src/sim/peds';
import { PF_PRIORITY, PF_SIGNALS, WALK, type PedData } from '../../../src/sim/data/peds';
import type { NetworkData } from '../../../src/sim/data/network';
import { LANE_W } from '../../../src/sim/traffic/link-geometry';
import type { Town } from './town';

/** From the kerb to the middle of the pavement (m), and how far it leads out. */
const BESIDE_M = 1.5;
const OUT_M = 110;

/**
 * Pavements round the junction at (x, z) of streets `lanes` wide each way; the zebras are the last four edges.
 * `beside`: from the kerb to the middle of the pavement (less than 0: drawn into the street, as the map has some).
 */
export function pavements(x: number, z: number, lanes: number, lights: boolean, beside = BESIDE_M): PedData {
  const c = lanes * LANE_W + beside;
  const nodes: [number, number][] = [];
  const edges: [number, number, number][] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const; // prettier-ignore
  for (const [a, b] of corners) nodes.push([x + a * c, z + b * c]);
  corners.forEach(([a, b], k) => {
    nodes.push([x + a * c, z + b * OUT_M], [x + a * OUT_M, z + b * c]);
    edges.push([k, nodes.length - 2, WALK.sidewalk], [k, nodes.length - 1, WALK.sidewalk]);
  });
  // (so that nobody comes to an end: round the blocks)
  for (let k = 0; k < 4; k++) edges.push([4 + 2 * k, 5 + 2 * k, WALK.footway]);
  for (let k = 0; k < 4; k++) edges.push([k, (k + 1) % 4, WALK.crossing]);
  const E = edges.length;
  const at = (n: number): [number, number] => nodes[n]!;
  const net: NetworkData = {
    nodeX: Float32Array.from(nodes, (p) => p[0]),
    nodeZ: Float32Array.from(nodes, (p) => p[1]),
    nodeFlags: new Uint8Array(nodes.length),
    nodeId: new Uint32Array(nodes.length),
    edgeFrom: Uint32Array.from(edges, (e) => e[0]),
    edgeTo: Uint32Array.from(edges, (e) => e[1]),
    edgeId: Uint32Array.from(edges, (_, i) => i),
    edgeCls: Uint8Array.from(edges, (e) => e[2]),
    lanesFwd: new Uint8Array(E).fill(1),
    lanesBwd: new Uint8Array(E).fill(1),
    speed: new Float32Array(E).fill(1.4),
    edgeFlags: new Uint8Array(E),
    length: Float32Array.from(edges, (e) => Math.hypot(at(e[0])[0] - at(e[1])[0], at(e[0])[1] - at(e[1])[1])),
    vertStart: Uint32Array.from({ length: E + 1 }, (_, i) => 2 * i),
    vx: Float32Array.from(edges.flatMap((e) => [at(e[0])[0], at(e[1])[0]])),
    vz: Float32Array.from(edges.flatMap((e) => [at(e[0])[1], at(e[1])[1]])),
    vy: new Float32Array(2 * E).fill(NaN),
    vflags: new Uint8Array(2 * E),
  };
  const flags = PF_PRIORITY | (lights ? PF_SIGNALS : 0);
  return {
    net,
    side: new Float32Array(E),
    width: Float32Array.from(edges, (e) => (e[2] === WALK.crossing ? 3.5 : 2)),
    walkFlags: Uint8Array.from(edges, (e) => (e[2] === WALK.crossing ? flags : 0)),
    spotX: new Float32Array(0),
    spotZ: new Float32Array(0),
    spotKind: new Uint8Array(0),
    spotWeight: new Uint8Array(0),
    spotEdge: new Uint32Array(0),
    spotS: new Float32Array(0),
  };
}

export interface Folk {
  sys: PedSystem;
  /** The four corners' nodes are 0 to 3 (north-west, clockwise); zebra k leads from corner k to the next. */
  zebra: (k: number) => number;
  /** Somebody `back` m before zebra k, about to cross it from its first corner (or its second one). */
  add: (k: number, back: number, off: number, second?: boolean) => number;
  who: number[];
}

export function townsfolk(t: Town, lanes = 1, lights = false, beside = BESIDE_M): Folk {
  const { w } = t;
  const sys = new PedSystem();
  w.budget.peds = 80;
  void sys.init(w, 2);
  const d = pavements(t.X, t.Z, lanes, lights, beside);
  sys.setData(d, 80);
  w.weather.peds = 0; // (nobody but those of the scene)
  t.sys.pedData = () => d;
  t.after = () => sys.tick(w, 0.1);
  const E = d.net.edgeFrom.length;
  const zebra = (k: number): number => E - 4 + k;
  const who: number[] = [];
  return {
    sys,
    zebra,
    who,
    add(k, back, off, second = false) {
      const c = second ? (k + 1) % 4 : k;
      // along the pavement that leads straight up to the zebra
      const side = (second ? k : k + 1) % 2 === 0 ? 0 : 1;
      const e = 2 * c + side;
      const l = 2 * e + 1;
      const i = sys.spawnAt(w, l, d.net.length[e]! - back, 1, off, 0, ARCH.shopper);
      const P = sys.P!;
      P.goals[i] = 99;
      P.next[i] = 2 * zebra(k) + (second ? 1 : 0);
      who.push(i);
      return i;
    },
  };
}
