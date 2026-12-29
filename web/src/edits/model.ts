// World edits made in the browser editor (user request 2026-12-03): terrain brush strokes and building
// changes, kept as one small JSON document. The mesh workers apply it to every tile they build
// (render/worker/mesh-worker.ts), so the ground, roads, trees and buildings of an edited tile stay
// consistent. Published edits live in web/public/edits/world-edits.json (committed, so they are live
// on the site); the editor keeps a draft in localStorage until it is exported (edits/store.ts).
// Pure functions only: no DOM, no Three.js (the workers import this).
import { FACADE_BYTES, type TileBuildings } from '../data/tile';
import type { NewHouse } from './houses';
import { sanitizeLines, type LineEdit } from './lines';
import { sanitizePaintings, sanitizePassages, type Painting, type Passage } from './decor';

export const EDITS_VERSION = 1;

export type TerrainOp = 'raise' | 'lower' | 'smooth' | 'level';

/**
 * One brush dab at scene (x, z) with radius r (m). raise / lower: by a metres at the centre;
 * level: towards the elevation y (m, scene height) with strength a (0–1); smooth: towards the plane
 * y + gx·dx + gz·dz fitted to the ground under the brush when it was painted, strength a (0–1).
 */
export interface TerrainStroke {
  op: TerrainOp;
  x: number;
  z: number;
  r: number;
  a: number;
  y?: number;
  gx?: number;
  gz?: number;
}

/**
 * A building's change: removed, footprint scaled about its centre (s), height scaled (h), facade
 * record bytes replaced (f: offset → value, docs/schemas.md "Facade record": era, style, kit panels,
 * windows, ground floor, corner, ornament, colours).
 */
export interface BuildingEdit {
  del?: boolean;
  s?: number;
  h?: number;
  f?: Record<string, number>;
}

/**
 * Facade record offsets the editor may set: era and style variant, and 10–27 (bay width, ground floor,
 * corner, ornament, roof material, dormers, colours, plinth, windows, kit panels). Floors and storey
 * heights follow the building's real height; the seed and typology stay.
 */
export const EDITABLE_FACADE: readonly number[] = [0, 1, ...Array.from({ length: 18 }, (_, i) => 10 + i)];

export interface WorldEdits {
  v: number;
  terrain: TerrainStroke[];
  /** Keyed by building id (decimal string). */
  buildings: Record<string, BuildingEdit>;
  /** Road and rail edits, in order (edits/lines.ts). */
  lines: LineEdit[];
  /** Passages through buildings and paintings on walls (edits/decor.ts). */
  passages: Passage[];
  art: Painting[];
  /** Houses of finished projects (projects/bundle.ts); never part of the saved document. */
  houses?: NewHouse[];
  /** Ground of the building sites: fenced pieces (x, z pairs) and their ground class. */
  ground?: { ring: number[]; cls: number }[];
  /** Houses that are not drawn as houses (index.json `gone`: the zoo's aviaries). */
  gone?: number[];
  /** Areas without trees (x, z pairs): under a shell or a new house. */
  clear?: number[][];
}

export function emptyEdits(): WorldEdits {
  return { v: EDITS_VERSION, terrain: [], buildings: {}, lines: [], passages: [], art: [] };
}

/** A parsed document, or empty edits when it is not one (wrong version, malformed). */
export function sanitize(raw: unknown): WorldEdits {
  const e = emptyEdits();
  if (!raw || typeof raw !== 'object') return e;
  const o = raw as Partial<WorldEdits>;
  if (o.v !== EDITS_VERSION) return e;
  const ops: TerrainOp[] = ['raise', 'lower', 'smooth', 'level'];
  if (Array.isArray(o.terrain))
    for (const s of o.terrain)
      if (s && ops.includes(s.op) && [s.x, s.z, s.r, s.a].every(Number.isFinite) && s.r > 0)
        e.terrain.push(s);
  if (o.buildings && typeof o.buildings === 'object')
    for (const [id, b] of Object.entries(o.buildings)) if (b && typeof b === 'object') e.buildings[id] = b;
  e.lines = sanitizeLines(o.lines);
  e.passages = sanitizePassages(o.passages);
  e.art = sanitizePaintings(o.art);
  return e;
}

/** Brush weight at distance d from the centre: 1 there, easing to 0 at r (cosine). */
export function falloff(d: number, r: number): number {
  return d >= r ? 0 : 0.5 * (1 + Math.cos((Math.PI * d) / r));
}

/** New scene elevation at a point (dx, dz from the stroke centre) whose elevation is y. */
export function strokeHeight(s: TerrainStroke, dx: number, dz: number, y: number): number {
  const w = falloff(Math.hypot(dx, dz), s.r);
  if (w === 0) return y;
  switch (s.op) {
    case 'raise':
      return y + s.a * w;
    case 'lower':
      return y - s.a * w;
    case 'level':
      return y + ((s.y ?? y) - y) * Math.min(1, s.a) * w;
    case 'smooth': {
      const target = (s.y ?? y) + (s.gx ?? 0) * dx + (s.gz ?? 0) * dz;
      return y + (target - y) * Math.min(1, s.a) * w;
    }
  }
}

/**
 * Apply the strokes to a tile's bordered terrain grid in place: heights h (m above `base`), (n+2)²
 * vertices `cell` m apart, vertex (i, j) at tile-local ((i − 1)·cell, (j − 1)·cell), the tile corner
 * at scene (ox, oz). Every stroke is pointwise, so neighbouring tiles agree on their shared border.
 */
export function applyTerrain(
  h: Float32Array,
  n: number,
  cell: number,
  ox: number,
  oz: number,
  base: number,
  strokes: readonly TerrainStroke[],
): number {
  const w = n + 2;
  let touched = 0;
  for (const s of strokes) {
    const i0 = Math.max(0, Math.floor((s.x - s.r - ox) / cell) + 1);
    const i1 = Math.min(w - 1, Math.ceil((s.x + s.r - ox) / cell) + 1);
    const j0 = Math.max(0, Math.floor((s.z - s.r - oz) / cell) + 1);
    const j1 = Math.min(w - 1, Math.ceil((s.z + s.r - oz) / cell) + 1);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const dx = ox + (i - 1) * cell - s.x;
        const dz = oz + (j - 1) * cell - s.z;
        if (dx * dx + dz * dz >= s.r * s.r) continue;
        const k = j * w + i;
        h[k] = strokeHeight(s, dx, dz, h[k]! + base) - base;
        touched++;
      }
  }
  return touched;
}

/** Bit of TileBuildings.flags that hides a building (the landmark-model flag, render/worker/landmark-clip.ts). */
const HIDE = 64;

/** Hides the houses with these ids in a parsed tile. */
export function hideHouses(B: TileBuildings, gone: readonly number[]): void {
  for (let b = 0; b < B.count; b++) if (gone.includes(B.id[b]!)) B.flags[b] = B.flags[b]! | HIDE;
}

/**
 * Apply building edits to a parsed tile in place: removed buildings are hidden, scaled ones get their
 * footprint and roof faces scaled about the footprint's centre (lattice units) and their heights above
 * the wall bottom scaled. Returns how many buildings changed.
 */
export function applyBuildings(B: TileBuildings, edits: Record<string, BuildingEdit>): number {
  let changed = 0;
  let ring = 0;
  let vq = 0;
  let face = 0;
  let fring = 0;
  let fv = 0;
  for (let b = 0; b < B.count; b++) {
    const e = edits[String(B.id[b])];
    // this building's ranges in the ring and face arrays
    const v0 = vq;
    for (let r = 0; r < B.rings[b]!; r++) vq += B.ringVerts[ring++]!;
    const f0 = fv;
    for (let f = 0; f < B.faces[b]!; f++, face++)
      for (let r = 0; r < B.faceRings[face]!; r++) fv += B.faceRingVerts[fring++]!;
    if (!e) continue;
    changed++;
    if (e.del) {
      B.flags[b] = B.flags[b]! | HIDE;
      continue;
    }
    const s = e.s ?? 1;
    const hs = e.h ?? 1;
    if (s !== 1 && vq > v0) {
      let cx = 0;
      let cz = 0;
      for (let k = v0; k < vq; k++) {
        cx += B.xz[2 * k]!;
        cz += B.xz[2 * k + 1]!;
      }
      cx /= vq - v0;
      cz /= vq - v0;
      const q = (v: number, c: number) => Math.min(65535, Math.max(0, Math.round(c + (v - c) * s)));
      for (let k = v0; k < vq; k++) {
        B.xz[2 * k] = q(B.xz[2 * k]!, cx);
        B.xz[2 * k + 1] = q(B.xz[2 * k + 1]!, cz);
      }
      for (let k = f0; k < fv; k++) {
        B.faceXzy[3 * k] = q(B.faceXzy[3 * k]!, cx);
        B.faceXzy[3 * k + 1] = q(B.faceXzy[3 * k + 1]!, cz);
      }
    }
    if (e.f)
      for (const [k, v] of Object.entries(e.f)) {
        const off = Number(k);
        if (EDITABLE_FACADE.includes(off) && Number.isFinite(v)) B.facade[b * FACADE_BYTES + off] = v & 255;
      }
    if (hs !== 1) {
      // a taller building gets more storeys, not taller ones
      const fo = b * FACADE_BYTES + 7;
      if (B.facade.length > fo && B.facade[fo])
        B.facade[fo] = Math.max(1, Math.min(255, Math.round(B.facade[fo]! * hs)));
      const wb = B.wallBottom[b]!;
      const y = (v: number) => Math.min(65535, Math.max(0, Math.round(wb + (v - wb) * hs)));
      B.roofMin[b] = y(B.roofMin[b]!);
      B.eave[b] = y(B.eave[b]!);
      B.ridge[b] = y(B.ridge[b]!);
      for (let k = f0; k < fv; k++) B.faceXzy[3 * k + 2] = y(B.faceXzy[3 * k + 2]!);
    }
  }
  return changed;
}

/** Tiles (tx, tz) whose bordered grid a stroke reaches (tile size `size` m, one border cell `cell`). */
export function strokeTiles(s: TerrainStroke, size: number, cell = 50): [number, number][] {
  const out: [number, number][] = [];
  const pad = s.r + cell;
  for (let tz = Math.floor((s.z - pad) / size); tz <= Math.floor((s.z + pad) / size); tz++)
    for (let tx = Math.floor((s.x - pad) / size); tx <= Math.floor((s.x + pad) / size); tx++)
      out.push([tx, tz]);
  return out;
}
