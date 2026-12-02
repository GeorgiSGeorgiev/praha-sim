// Mesh worker: fetch -> gunzip -> decode -> build all tile meshes off the main thread.
import { decodeContainer, fetchBinary } from '../../data/decode';
import { parseTile } from '../../data/tile';
import { buildBuildings } from './massing';
import {
  transferables,
  type ClipsMessage,
  type TilePayload,
  type TileRequest,
  type TileResponse,
} from './protocol';
import { buildRibbons } from './ribbons';
import { terrainGrid, terrainMesh } from './terrain-mesh';
import { buildWater, quayWalls } from './water-mesh';
import { buildBvh } from './bvh';
import { buildTrees } from './trees';
import { buildKits } from './kits';
import { clipsFrom, type Clips } from './landmark-clip';

let clips: Clips = new Map();

async function build(req: TileRequest): Promise<TilePayload> {
  const t0 = performance.now();
  const tile = parseTile(decodeContainer(await fetchBinary(req.url)));
  const grid = terrainGrid(tile);
  const B = tile.buildings;
  const buildings = B.count ? buildBuildings(tile, clips) : null;
  const ribbons = buildRibbons(tile, grid, (m) => quayWalls(tile, grid, m));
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
    kits: tile.lod === 0 && B.count ? buildKits(tile) : null, // LOD0 kit pieces near the camera only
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
    water: buildWater(tile),
    trees: tile.lod <= 1 ? buildTrees(tile, grid) : null, // LOD 0 and 1 tiles carry trees
    bvh,
    ms: performance.now() - t0,
  };
}

self.onmessage = async (ev: MessageEvent<TileRequest | ClipsMessage>) => {
  if ('clips' in ev.data) {
    clips = clipsFrom(ev.data.clips);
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
