// zoo.json (pipeline zoo/build.py): Prague Zoo as the city's table has it. Format: docs/schemas.md.

export type Side = 'f' | 'b';
export type BarrierType =
  | 'rail'
  | 'wood'
  | 'logfence'
  | 'ropefence'
  | 'mesh'
  | 'wall'
  | 'glass'
  | 'bars'
  | 'steel'
  | 'net'
  | 'electric'
  | 'rocks'
  | 'hoarding';
/** Kind, height (m), side (visitors' or back), points x, z. */
export type BarrierLine = [BarrierType, number, Side, number[]];
export type PropKind = 'rock' | 'trunk' | 'snag' | 'feed' | 'climb' | 'burrow' | 'shelter' | 'tier';
/** Kind, x, z, turn (rad, x to z), size (m). */
export type Prop = [PropKind, number, number, number, number];
/** x, z, heading. */
export type Spot = [number, number, number];

/** What a place of an animal is (pipeline zoo/nav.py). */
export const PLACE = { land: 0, water: 1, perch: 2, door: 3, feed: 4, rest: 5 } as const;

export interface AnimalGroup {
  /** Species id. */
  s: string;
  /** Males, females, young. */
  n: [number, number, number];
  /** Places: x, z, PLACE, height over the ground. */
  p: number[];
  /** Ways between them: pairs of places. */
  w: number[];
}

export interface Enclosure {
  id: string;
  cs: string;
  en: string;
  part: 'upper' | 'lower' | 'rock';
  ring: number[];
  g: 'grass' | 'forest' | 'sand' | 'gravel' | 'dirt' | 'rock' | 'concrete';
  lines: BarrierLine[];
  /** Depth (m), 1 = water, rings (outer, then holes). */
  holes: [number, number, number[][]][];
  pools: number[][][];
  /** The map's own water inside the yard (drawn with the city's water): rings as in `pools`. */
  ponds?: number[][][];
  props: Prop[];
  doors: Spot[];
  gates: Spot[];
  walk: number[][];
  ways_in: Spot[];
  /** x, z, heading, way, metres along it: where visitors stand and look in. */
  look: [number, number, number, number, number][];
  animals: AnimalGroup[];
  has: Partial<Record<'roofed' | 'basalt' | 'stand' | 'terraces' | 'tiers' | 'site' | 'closed' | 'hotwire' | 'walk', boolean>> & { /** Height (m) of a fall into its water. */ cascade?: number }; // prettier-ignore
  fact?: { cs: string; en: string };
  est: string[];
  conf: 'high' | 'medium' | 'low';
  src: string;
}

export interface SpeciesRow {
  cs: string;
  en: string;
  la: string;
  form: string;
  /** Head and body, and shoulder (or standing) height (m). */
  L: number;
  H: number;
  /** 1: stays in the house in the cold months. */
  winter: number;
  live?: string[];
  kg?: [number, number];
  src: string;
}

export interface Pavilion {
  id: string;
  cs: string;
  en: string;
  x: number;
  z: number;
  b: number[];
  ring: number[];
  species: string[];
  fact: { cs: string; en: string };
  src: string;
  way: number;
  at: number;
}

export interface ZooFile {
  version: number;
  outline: number[];
  species: Record<string, SpeciesRow>;
  enclosures: Enclosure[];
  pavilions: Pavilion[];
  gone: number[];
  ways: number[][];
  steps: number[];
  ends: number[];
  nodes: number[];
  paths: number[][];
  rock: number[][][];
  cliff: number[][];
  /** `pylons`: shares of the line; `halls`: the stations' houses [x, z, turn, length, width]. */
  lift: {
    ends: number[];
    pylons: number[];
    halls: number[][];
    chairs: number;
    length: number;
    rise: number;
    season: [string, string];
  };
  entrances: { name: string; x: number; z: number; way: number; at: number }[];
  places: { k: 'food' | 'shop' | 'wc' | 'play' | 'map' | 'view' | 'table'; x: number; z: number; name: string; way: number; at: number }[]; // prettier-ignore
  hours: Record<string, unknown>;
  talks: { talks: { enclosure: string; at: string; fair_weather?: boolean }[]; minutes: number; days: string; season: [string, string] }; // prettier-ignore
}

/** Where a climbing frame or a dead tree can be sat on; as pipeline zoo/furnish.py `perches`. */
export const PLATFORMS = [
  [0.4, 0],
  [0.65, 2.1],
  [0.92, 4.2],
] as const;
export const PLATFORM_R = 0.85;
export const LIMBS = [
  [0.55, 0.4],
  [0.75, 2.6],
  [0.95, 4.6],
] as const;
export const LIMB_R = 0.7;

export function middle(ring: readonly number[]): [number, number] {
  let [x, z] = [0, 0];
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
  }
  return [(2 * x) / ring.length, (2 * z) / ring.length];
}

export function inRing(ring: readonly number[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function areaOf(ring: readonly number[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    a += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!;
  return Math.abs(a) / 2;
}
