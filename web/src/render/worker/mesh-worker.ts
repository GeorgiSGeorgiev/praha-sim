// Mesh worker: fetch -> gunzip -> decode -> build all tile meshes off the main thread.
import { decodeContainer, fetchBinary } from '../../data/decode';
import { parseTile, TILE, type Tile } from '../../data/tile';
import { applyBuildings, applyTerrain, emptyEdits, hideHouses, type WorldEdits } from '../../edits/model';
import { addHouses, clearTrees, paintGround } from '../../edits/houses';
import { applyTileLines } from '../../edits/lines';
import { tilePassages, type LocalPassage } from './passage';
import { buildBuildings } from './massing';
import {
  transferables,
  type ClipsMessage,
  type EditsMessage,
  type PassagesMessage,
  type TilePayload,
  type TileRequest,
  type TileResponse,
} from './protocol';
import { buildRibbons } from './ribbons';
import { heightAt, terrainGrid, terrainMesh, type TerrainGrid } from './terrain-mesh';
import { POND, SHORE_ROW, shores, shoreThings } from './shore';
import { buildWater, quayWalls } from './water-mesh';
import { addStepCuts } from './terrain-steps';
import { stepWalls } from './terrain-step-walls';
import { buildBvh } from './bvh';
import { buildTrees } from './trees';
import { buildKits } from './kits';
import { clipsFrom, type Clips } from './landmark-clip';

let clips: Clips = new Map();
let edits: WorldEdits = emptyEdits();
/** Passages from the data (pipeline pack/passages.py): flat [x, z, a, w, h]* in scene metres. */
let dataPassages: Float32Array = new Float32Array(0);

/** Corners of the ponds (x, level, z) in scene metres. */
function poolRows(tile: Tile): Float32Array | null {
  const out: number[] = [];
  for (const s of shores(tile, TILE))
    if (s.kind === POND)
      for (let i = 0; i < s.x.length; i++)
        out.push(tile.tx * TILE + s.x[i]!, tile.base + s.y[i]!, tile.tz * TILE + s.z[i]!);
  return out.length ? Float32Array.from(out) : null;
}

/** Stones and plants along the ponds and streams (shore.ts), in scene metres. */
function shoreRows(tile: Tile, grid: TerrainGrid): Float32Array | null {
  const rows = shoreThings(shores(tile, TILE), (x, z) => heightAt(grid, x, z));
  for (let i = 0; i < rows.length; i += SHORE_ROW) {
    rows[i]! += tile.tx * TILE;
    rows[i + 1]! += tile.base;
    rows[i + 2]! += tile.tz * TILE;
  }
  return rows.length ? rows : null;
}

async function build(req: TileRequest): Promise<TilePayload> {
  const t0 = performance.now();
  const tile = parseTile(decodeContainer(await fetchBinary(req.url)));
  if (edits.houses?.length)
    tile.buildings = addHouses(tile.buildings, tile.tx, tile.tz, tile.base, edits.houses);
  if (edits.clear?.length) tile.trees = clearTrees(tile.trees, tile.tx, tile.tz, edits.clear);
  if (edits.ground?.length) paintGround(tile.landuse, tile.tx, tile.tz, edits.ground);
  const B = tile.buildings;
  if (edits.lines.length) applyTileLines(tile.lines, tile.tx * TILE, tile.tz * TILE, edits.lines);
  if (B.count) applyBuildings(B, edits.buildings);
  if (edits.gone?.length) hideHouses(B, edits.gone);
  const grid = terrainGrid(tile);
  if (edits.terrain.length)
    applyTerrain(grid.h, grid.n, grid.cell, tile.tx * TILE, tile.tz * TILE, tile.base, edits.terrain);
  addStepCuts(tile.lines, grid); // retaining walls cut the terrain (pipeline pack/steps.py)
  const ox = tile.tx * TILE;
  const oz = tile.tz * TILE;
  const passages: LocalPassage[] = edits.passages
    .filter((p) => p.x > ox - 200 && p.x < ox + TILE + 200 && p.z > oz - 200 && p.z < oz + TILE + 200)
    .map((p) => ({ x: p.x - ox, z: p.z - oz, dx: Math.cos(p.a), dz: Math.sin(p.a), w: p.w, h: p.h }));
  tilePassages(dataPassages, ox, oz, passages);
  const buildings = B.count ? buildBuildings(tile, clips, passages) : null;
  const ribbons = buildRibbons(tile, grid, (m) => {
    quayWalls(tile, grid, m);
    stepWalls(grid, m);
  });
  const bvh = buildings && buildings.index.length ? buildBvh(buildings) : null;
  return {
    tx: tile.tx,
    tz: tile.tz,
    lod: tile.lod,
    base: tile.base,
    grid,
    terrain: terrainMesh(grid),
    landuse: tile.landuse,
    buildings,
    kits: tile.lod === 0 && B.count ? buildKits(tile, passages) : null, // LOD0 kit pieces near the camera only
    info: {
      count: B.count,
      id: B.id,
      flags: B.flags,
      roofShape: B.roofShape,
      useClass: B.useClass,
      floors: B.floors,
      population: B.population,
      flats: B.flats,
      eave: B.eave,
      ridge: B.ridge,
      facade: B.facade,
    },
    roads: ribbons.ground,
    bridges: ribbons.bridges,
    walls: ribbons.walls,
    raised: ribbons.raised,
    water: buildWater(tile),
    shore: tile.lod === 0 ? shoreRows(tile, grid) : null,
    pools: tile.lod === 0 ? poolRows(tile) : null,
    trees: tile.lod <= 1 ? buildTrees(tile, grid) : null, // LOD 0 and 1 tiles carry trees
    bvh,
    lines: {
      count: tile.lines.count,
      kind: tile.lines.kind.slice(),
      cls: tile.lines.cls.slice(),
      flags: tile.lines.flags.slice(),
      width: tile.lines.width.slice(),
      vertCount: tile.lines.vertCount.slice(),
      xz: tile.lines.xz.slice(),
      heights: tile.lines.heights.slice(),
    },
    ms: performance.now() - t0,
  };
}

self.onmessage = async (ev: MessageEvent<TileRequest | ClipsMessage | EditsMessage | PassagesMessage>) => {
  if ('passages' in ev.data) {
    dataPassages = ev.data.passages ?? new Float32Array(0);
    return;
  }
  if ('clips' in ev.data) {
    clips = clipsFrom(ev.data.clips);
    return;
  }
  if ('edits' in ev.data) {
    edits = ev.data.edits;
    return;
  }
  const req = ev.data;
  try {
    const tile = await build(req);
    const msg: TileResponse = { id: req.id, ok: true, tile };
    (self as unknown as Worker).postMessage(msg, transferables(tile));
  } catch (err) {
    const msg: TileResponse = { id: req.id, ok: false, error: String(err) };
    (self as unknown as Worker).postMessage(msg);
  }
};
