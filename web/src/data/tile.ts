// Typed view of a decoded tile (section layout: docs/schemas.md, "Tile sections").
import type { Container, TypedArray } from './decode';

export const SEC = {
  meta: 0,
  buildings: 1,
  facade: 2,
  edges: 3,
  lines: 4,
  landuse: 5,
  trees: 6,
  terrain: 8,
  water: 9,
} as const;
/** Facade record (section 2): 32 bytes per building, in section-1 order (docs/schemas.md). */
export const FACADE_BYTES = 32;
export const FREC = {
  era: 0,
  variant: 1,
  typology: 2,
  confidence: 3,
  structureEra: 4,
  flags: 5,
  renovation: 6,
} as const;
export const FFLAG = { roofMod: 1, infill: 2, notable: 4, heritage: 8, noDirect: 16 } as const;
export const QSCALE = 32; // lattice steps per metre
export const QMARGIN = 500; // box origin = tile corner - margin
export const TILE = 1000;

export const BFLAG = {
  heightEstimate: 1,
  residential: 2,
  roofFaces: 4,
  heritage: 8,
  named: 16,
  cap: 32,
  /** A landmark model replaces the building (render/landmarks): no massing, no kits. */
  landmarkHide: 64,
  /** A landmark part rises out of the building: massing faces inside the part are dropped. */
  landmarkClip: 128,
} as const;
/** Line flags (pack/lines.py): portalStart/End = the run meets a long tunnel there (draw a portal). */
export const LFLAG = {
  bridge: 1,
  heights: 2,
  drivable: 4,
  portalStart: 8,
  portalEnd: 16,
  // ground lines only: a short underpass (< 60 m tunnel), drawn beneath whatever crosses it
  underpass: 32,
  // bridge decks beside or on other decks (pack/lines.py bridge_neighbours); bit 5 is shared
  noParapetLeft: 32,
  noParapetRight: 64,
  deckInside: 128,
} as const;
/** Line kinds (pack/lines.py); tunnels are paths under the ground with heights, not drawn. */
/** wall (pack/walls.py): class = height in ¼ m, width = thickness in ¼ m. */
export const LINE_KIND = {
  road: 0,
  rail: 1,
  roadTunnel: 2,
  railTunnel: 3,
  wall: 4,
  slab: 5,
  step: 6,
  /** a bridge railing along the outline of a whole deck, deck on the right of travel (pack/deck_outline.py) */
  parapet: 7,
} as const;
export const OUTSIDE_CLASS = 255;

export interface TileBuildings {
  count: number;
  id: Uint32Array;
  flags: Uint8Array;
  roofShape: Uint8Array;
  useClass: Uint8Array;
  floors: Uint8Array;
  population: Uint16Array;
  flats: Uint16Array;
  wallBottom: Uint16Array; // cm above base
  roofMin: Uint16Array;
  eave: Uint16Array;
  ridge: Uint16Array;
  rings: Uint16Array; // rings per building
  hole: Uint8Array; // per ring
  ringVerts: Uint16Array; // per ring
  xz: Uint16Array; // lattice
  faces: Uint16Array; // faces per building
  faceRings: Uint16Array; // rings per face
  faceRingVerts: Uint16Array; // per face ring
  faceXzy: Uint16Array;
  /** FACADE_BYTES per building; all zero when the tile has no section 2 (older data). */
  facade: Uint8Array;
  /** 4 bytes per footprint vertex (section 3: role | corner << 3, bays, ground floor, entrance bay + 1); empty when absent. */
  edges: Uint8Array;
}

export interface TileLines {
  count: number;
  kind: Uint8Array;
  cls: Uint8Array;
  flags: Uint8Array;
  width: Uint8Array; // quarter metres
  vertCount: Uint16Array;
  xz: Uint16Array;
  heights: Uint16Array; // cm, concatenated for lines with LFLAG.heights
}

export interface TileWater {
  polyRings: Uint16Array;
  ringVerts: Uint16Array;
  xz: Uint16Array;
  level: Uint16Array; // cm over base, per piece: the lowest of it
  kind: Uint8Array; // per piece: 0 river, 1 pond, 2 stream (pipeline pack/water_level.py)
  rise: Uint8Array; // per vertex, 5 cm: how far the water stands over `level` there (a falling stream)
}

export interface TileTrees {
  xz: Uint16Array;
  height: Uint8Array; // half metres
  flags: Uint8Array; // bits 0-4 kind (render/trees/kinds.ts), bit5 estimated, bit6 pruned up over a lane
  crown: Uint8Array; // crown width, quarter metres
}

export interface Tile {
  tx: number;
  tz: number;
  lod: number;
  base: number; // integer metres Bpv
  terrain: { n: number; cell: number; h: Uint16Array };
  landuse: { size: number; data: Uint8Array };
  buildings: TileBuildings;
  lines: TileLines;
  water: TileWater;
  trees: TileTrees;
}

function sec(c: Container, id: number): TypedArray[] {
  const s = c.sections.get(id);
  if (!s) throw new Error(`tile: missing section ${id}`);
  return s;
}

export function parseTile(c: Container): Tile {
  const meta = sec(c, SEC.meta)[0] as Int32Array;
  const t = sec(c, SEC.terrain);
  const tm = t[0] as Uint32Array;
  const lu = sec(c, SEC.landuse);
  const b = sec(c, SEC.buildings);
  const l = sec(c, SEC.lines);
  const w = sec(c, SEC.water);
  const fa = c.sections.get(SEC.facade)?.[0] as Uint8Array | undefined;
  const ed = c.sections.get(SEC.edges)?.[0] as Uint8Array | undefined;
  const tr = c.sections.get(SEC.trees) ?? [
    new Uint16Array(0),
    new Uint8Array(0),
    new Uint8Array(0),
    new Uint8Array(0),
  ];
  const trees = treesOf(tr);
  return {
    tx: meta[0] as number,
    tz: meta[1] as number,
    lod: meta[2] as number,
    base: meta[3] as number,
    terrain: { n: tm[0] as number, cell: (tm[1] as number) / 100, h: t[1] as Uint16Array },
    landuse: { size: (lu[0] as Uint32Array)[0] as number, data: lu[1] as Uint8Array },
    buildings: {
      count: b[0]!.length,
      id: b[0] as Uint32Array,
      flags: b[1] as Uint8Array,
      roofShape: b[2] as Uint8Array,
      useClass: b[3] as Uint8Array,
      floors: b[4] as Uint8Array,
      population: b[5] as Uint16Array,
      flats: b[6] as Uint16Array,
      wallBottom: b[7] as Uint16Array,
      roofMin: b[8] as Uint16Array,
      eave: b[9] as Uint16Array,
      ridge: b[10] as Uint16Array,
      rings: b[11] as Uint16Array,
      hole: b[12] as Uint8Array,
      ringVerts: b[13] as Uint16Array,
      xz: b[14] as Uint16Array,
      faces: b[15] as Uint16Array,
      faceRings: b[16] as Uint16Array,
      faceRingVerts: b[17] as Uint16Array,
      faceXzy: b[18] as Uint16Array,
      facade: fa ?? new Uint8Array(b[0]!.length * FACADE_BYTES),
      edges: ed ?? new Uint8Array(0),
    },
    lines: {
      count: l[0]!.length,
      kind: l[0] as Uint8Array,
      cls: l[1] as Uint8Array,
      flags: l[2] as Uint8Array,
      width: l[3] as Uint8Array,
      vertCount: l[4] as Uint16Array,
      xz: l[5] as Uint16Array,
      heights: l[6] as Uint16Array,
    },
    water: {
      polyRings: w[0] as Uint16Array,
      ringVerts: w[1] as Uint16Array,
      xz: w[2] as Uint16Array,
      level: w[3] as Uint16Array,
      kind: (w[4] as Uint8Array | undefined) ?? new Uint8Array(w[3]!.length),
      rise: (w[5] as Uint8Array | undefined) ?? new Uint8Array(w[2]!.length / 2),
    },
    trees,
  };
}

function treesOf(tr: TypedArray[]): TileTrees {
  const [xz, height, flags, crown] = tr as [Uint16Array, Uint8Array, Uint8Array, Uint8Array?];
  if (crown) return { xz, height, flags, crown };
  // TEMPORARY, until the data is built anew: tiles without kinds (bit0 conifer, bit2 fruit, bit3 pruned)
  const wide = [0.6, 0.92, 0.72, 0.74, 0.72, 0.74, 0.6, 0.8, 0.44, 0.2, 0.46, 1.05, 0.34, 0.5];
  const f = flags.map((v, i) => {
    const r = (xz[2 * i]! * 7 + xz[2 * i + 1]! * 13) % 97;
    const k =
      v & 1 ? (r % 3 ? 12 : 13) : v & 4 ? 18 : [0, 1, 2, 3, 0, 4, 2, 6, 7, 8, 5, 10, 1, 2, 9][r % 15]!;
    return k | (v & 8 ? 64 : 0);
  });
  return {
    xz,
    height,
    flags: f,
    crown: height.map((h, i) => Math.min(255, h * 2 * (wide[f[i]! & 31] ?? 0.8))),
  };
}

/** Lattice step -> metres relative to the tile's minimum corner (x or z). */
export function qToLocal(q: number): number {
  return q / QSCALE - QMARGIN;
}
