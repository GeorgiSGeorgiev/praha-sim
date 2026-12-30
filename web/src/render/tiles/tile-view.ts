// Three.js objects for one decoded tile at one LOD (built from a worker payload).
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import {
  buildingMaterial,
  dataTexture,
  lineMaterial,
  wallMaterial,
  RECORD_WIDTH,
  TEXELS_PER_BUILDING,
} from '../materials';
import { CANOPY_FLAG, isGreenClass, roofColor, wallColor, WATER_MESH_CLASS } from '../style';
import { GROUND_CODE } from '../weather-look';

const VINE_CLASS = 32; // OSM landuse=vineyard (pack/ground.py)
import { FACADE_BYTES, type TileLines } from '../../data/tile';
import type { BuildingInfo, TilePayload } from '../worker/protocol';
import { chunkGeometries, chunksOf } from './chunks';
import { groundMaterial } from './ground-look';
import { waterMaterial } from './water-look';
import { KitView } from './kit-view';
import { bySquare, FarTreeSquares, NearTreeSquares, type TreeSight } from './near-trees';
import { treeMaterial, TREE_FINE, TREE_LOW, TREE_SWAP, SHADOW_FAR, uTreeRadius } from '../trees/tree-look';
import { farTree, fineTree, lowTree, midTree } from '../trees/tree-models';
import { addFade, type FadeUniform } from '../fade';
import { raisedAt } from '../worker/raised';
import { ROAD_LIFT } from '../surface';
import { heightAt, type MeshBuffers, type TerrainGrid } from '../worker/terrain-mesh';

THREE.Mesh.prototype.raycast = acceleratedRaycast;

const TILE = 1000;
const lineGround = lineMaterial(true);
const lineSolid = lineMaterial(false);
const wallSolid = wallMaterial();
/** The class itself, without the flag of the crowns over it (255: no data). */
const UNDER = Uint8Array.from({ length: 256 }, (_, c) => (c < 255 ? c & ~CANOPY_FLAG : c));
/** What each land-use class is to the seasons and the weather (alpha of the baked ground). */
const CODE = Uint8Array.from({ length: 256 }, (_, c) => {
  if (c === WATER_MESH_CLASS) return GROUND_CODE.water;
  const crown = UNDER[c] !== c;
  if (isGreenClass(UNDER[c]!)) return crown ? GROUND_CODE.canopy : GROUND_CODE.green;
  return crown ? GROUND_CODE.avenue : GROUND_CODE.paved;
});
/** Ground colours by land-use class: 256 × RGBA sRGB bytes; `version` bumps when a lens swaps it. */
export interface GroundPalette {
  bytes: Uint8Array;
  version: number;
}

function geometry(m: MeshBuffers, uvName = 'uv'): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
  if (m.uv) g.setAttribute(uvName, new THREE.BufferAttribute(m.uv, 2));
  if (m.color) g.setAttribute('color', new THREE.BufferAttribute(m.color, 3, true));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export class TileView {
  readonly key: string;
  readonly tx: number;
  readonly tz: number;
  readonly lod: number;
  readonly base: number;
  readonly group = new THREE.Group();
  readonly info: BuildingInfo;
  readonly grid: TerrainGrid;
  private readonly raised: Uint8Array | null;
  /** Road, rail and wall lines as drawn (after the edits): the editor's road tools pick on them. */
  readonly lines: TileLines;
  /** Stones and plants along the ponds and streams (render/nature). */
  readonly shore: Float32Array | null;
  /** Corners of the ponds: x, level, z. */
  readonly pools: Float32Array | null;
  readonly records: THREE.DataTexture;
  readonly buildings: THREE.Mesh | null = null;
  /** Draw-only geometries of the building chunks (they share the picking mesh's attributes). */
  private readonly chunkGeoms: THREE.BufferGeometry[] = [];
  readonly trees: FarTreeSquares | null = null;
  /** The light tree model, drawn only while some of the tile's trees are inside TREE_SWAP. */
  readonly treesLow: NearTreeSquares | null = null;
  /** The full one, inside TREE_LOW. */
  readonly treesNear: NearTreeSquares | null = null;
  /** The finest one, for the trees right before the camera (TREE_FINE). */
  readonly treesFine: NearTreeSquares | null = null;
  /** Cross-fade state (render/fade.ts): 1 = steady. */
  readonly uFade: FadeUniform = { value: 1 };
  private fading = false;
  /** Meshes whose material has a separate FADE variant: [mesh, steady, fade variant factory]. */
  private readonly fadeable: [THREE.Mesh, THREE.Material, () => THREE.Material][] = [];
  private readonly fadeMats = new Map<THREE.Mesh, THREE.Material>();
  readonly kits: KitView | null = null;
  private readonly casters: { castShadow: boolean }[] = [];
  private readonly receivers: THREE.Mesh[] = [];
  private readonly classes: Uint8Array;
  private readonly ground: THREE.DataTexture;
  private groundVersion = -1;
  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly lensValues: Uint8Array;

  constructor(p: TilePayload, palette: GroundPalette) {
    this.tx = p.tx;
    this.tz = p.tz;
    this.lod = p.lod;
    this.base = p.base;
    this.key = `${p.tx}_${p.tz}`;
    this.info = p.info;
    this.grid = p.grid;
    this.raised = p.raised;
    this.lines = p.lines;
    this.shore = p.shore;
    this.pools = p.pools;
    this.group.position.set(p.tx * TILE, p.base, p.tz * TILE);
    this.group.name = `tile ${this.key} lod ${p.lod}`;

    this.classes = p.landuse.data;
    const size = p.landuse.size;
    this.ground = new THREE.DataTexture(new Uint8Array(size * size * 4), size, size, THREE.RGBAFormat);
    this.ground.colorSpace = THREE.SRGBColorSpace;
    this.ground.magFilter = THREE.LinearFilter;
    this.ground.minFilter = THREE.LinearMipmapLinearFilter;
    this.ground.generateMipmaps = true;
    this.ground.anisotropy = 4;
    this.paintGround(palette);
    this.textures.push(this.ground);
    // the classes themselves, for what a near pixel of the ground is made of and what the water mirrors
    const kinds = new THREE.DataTexture(this.classes as Uint8Array<ArrayBuffer>, size, size, THREE.RedFormat);
    kinds.unpackAlignment = 1;
    kinds.needsUpdate = true;
    this.textures.push(kinds);
    // the terrain is cut away under drawn water (class 31, alpha 0); alphaTest costs early depth
    // rejection, so only tiles with water get it (the others have no alpha-0 pixels anyway)
    const alphaTest = p.water ? 0.5 : 0;
    const gm = groundMaterial(this.ground, kinds, alphaTest);
    this.materials.push(gm);
    const terrain = new THREE.Mesh(geometry(p.terrain), gm);
    this.fadeable.push([
      terrain,
      gm,
      () => addFade(groundMaterial(this.ground, kinds, alphaTest), this.uFade, 'ground'),
    ]);
    this.receivers.push(terrain);
    terrain.name = 'terrain';
    // drawn after the buildings and other opaque meshes (0) and before the ground roads (1): the
    // ground hidden behind a building then fails the depth test instead of being lit and shadowed
    // and painted over (it was drawn first, created before its tile's buildings at the same depth)
    terrain.renderOrder = 0.5;
    this.group.add(terrain);

    if (p.water) {
      const make = (): THREE.Material => waterMaterial();
      const wm = make();
      this.materials.push(wm);
      const w = new THREE.Mesh(geometry(p.water), wm);
      this.fadeable.push([w, wm, () => addFade(make(), this.uFade, 'water')]);
      w.name = 'water';
      this.receivers.push(w);
      this.group.add(w);
    }
    if (p.roads) {
      const r = new THREE.Mesh(geometry(p.roads), lineGround);
      this.fadeable.push([r, lineGround, () => addFade(lineMaterial(true), this.uFade, 'line')]);
      r.renderOrder = 1;
      this.receivers.push(r);
      r.name = 'roads';
      this.group.add(r);
    }
    if (p.bridges) {
      const b = new THREE.Mesh(geometry(p.bridges), lineSolid);
      this.fadeable.push([b, lineSolid, () => addFade(lineMaterial(false), this.uFade, 'line')]);
      b.castShadow = false;
      this.casters.push(b);
      this.receivers.push(b);
      b.name = 'bridges';
      this.group.add(b);
    }
    if (p.walls) {
      const wm = new THREE.Mesh(geometry(p.walls), wallSolid);
      this.fadeable.push([wm, wallSolid, () => addFade(wallMaterial(), this.uFade, 'wall')]);
      wm.castShadow = false;
      this.receivers.push(wm);
      wm.name = 'walls';
      this.group.add(wm);
    }

    if (p.trees) {
      const { matrices, colors, count } = p.trees;
      const far = treeMaterial('far', this.uFade);
      const near = treeMaterial('mid', this.uFade);
      const fine = treeMaterial('fine', this.uFade);
      const low = treeMaterial('low', this.uFade);
      this.materials.push(far, low, near, fine);
      const starts = bySquare(matrices, colors, count);
      this.trees = new FarTreeSquares(farTree(), matrices, colors, starts.far, far, TREE_SWAP[0]);
      this.treesLow = new NearTreeSquares(
        lowTree(),
        matrices,
        colors,
        starts.near,
        low,
        TREE_SWAP[1],
        0,
        'low',
        TREE_LOW[0],
      );
      this.treesNear = new NearTreeSquares(
        midTree(),
        matrices,
        colors,
        starts.near,
        near,
        TREE_LOW[1],
        SHADOW_FAR,
        'near',
        TREE_FINE[0],
      );
      this.treesFine = new NearTreeSquares(
        fineTree(),
        matrices,
        colors,
        starts.near,
        fine,
        TREE_FINE[1],
        0,
        'fine',
      );
      this.group.add(this.trees.root, this.treesLow.root, this.treesNear.root, this.treesFine.root);
      // the shadows near by are those of the middle model, further off those of the cheap one (tree-look.ts)
      this.casters.push(this.trees, this.treesNear);
    }

    const n = p.info.count;
    const rows = Math.max(1, Math.ceil((n * TEXELS_PER_BUILDING) / RECORD_WIDTH));
    const rec = new Uint8Array(RECORD_WIDTH * rows * 4);
    for (let i = 0; i < n; i++) {
      const id = p.info.id[i]!;
      const w = wallColor(id);
      const r = roofColor(id, p.info.roofShape[i]!);
      rec.set([w[0], w[1], w[2], 0, r[0], r[1], r[2], 0], i * TEXELS_PER_BUILDING * 4);
      rec.set(
        p.info.facade.subarray(i * FACADE_BYTES, (i + 1) * FACADE_BYTES),
        (i * TEXELS_PER_BUILDING + 2) * 4,
      );
    }
    this.records = dataTexture(rec, RECORD_WIDTH, rows, THREE.RGBAFormat);
    this.textures.push(this.records);
    this.lensValues = new Uint8Array(n);

    if (p.buildings) {
      const m = p.buildings;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3, true));
      g.setAttribute('aFacade', new THREE.BufferAttribute(m.uv, 2));
      g.setAttribute('aBuilding', new THREE.BufferAttribute(m.building, 1));
      g.setAttribute('aKind', new THREE.BufferAttribute(m.kind, 1));
      g.setAttribute('aEdge', new THREE.BufferAttribute(m.edge, 4));
      g.setAttribute('aEdgeLen', new THREE.BufferAttribute(m.edgeLen, 1));
      g.setIndex(new THREE.BufferAttribute(m.index, 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      if (p.bvh) g.boundsTree = MeshBVH.deserialize(p.bvh, g, { setIndex: false });
      const bm = buildingMaterial(this.records);
      this.materials.push(bm);
      // the whole mesh answers picking (its BVH); the chunks sharing its buffers are what is drawn
      const mesh = new THREE.Mesh(g, bm);
      mesh.name = 'buildings';
      mesh.userData.tile = this;
      mesh.visible = false;
      this.group.add(mesh);
      this.buildings = mesh;
      let fadeMat: THREE.Material | null = null;
      const makeFade = () => (fadeMat ??= addFade(buildingMaterial(this.records), this.uFade, 'bld'));
      for (const cg of chunkGeometries(g, TILE, chunksOf(p.lod))) {
        const chunk = new THREE.Mesh(cg, bm);
        this.fadeable.push([chunk, bm, makeFade]);
        chunk.castShadow = false;
        this.casters.push(chunk);
        this.receivers.push(chunk);
        chunk.name = 'buildings chunk';
        chunk.userData.tile = this;
        this.group.add(chunk);
        this.chunkGeoms.push(cg);
      }
      if (p.kits && p.kits.index.length) {
        const km = addFade(buildingMaterial(this.records, true), this.uFade, 'kit');
        this.materials.push(km);
        this.kits = new KitView(p.kits, km, p.tx * TILE, p.tz * TILE);
        this.receivers.push(this.kits.mesh);
        this.group.add(this.kits.mesh);
      }
    }
    // nothing in a tile moves: its matrices are worked out once, not walked through in every frame
    this.group.updateMatrixWorld(true);
    this.group.updateMatrixWorld = () => {};
  }

  /**
   * Which tree models to draw for the camera's nearest and farthest distance to the tile: the full
   * one while any tree may be inside the swap band's far edge, the cheap one while any may be
   * beyond its near edge (the shader dissolves one into the other per tree), none past the radius.
   */
  setTreeDetail(minDist: number, maxDist: number, radius: number): void {
    if (!this.trees || !this.treesNear) return;
    this.treesLow!.root.visible = minDist < TREE_SWAP[1];
    this.treesNear.root.visible = minDist < TREE_LOW[1];
    this.treesFine!.root.visible = minDist < TREE_FINE[1];
    this.trees.root.visible = maxDist > TREE_SWAP[0] && minDist < radius;
  }

  /** Every frame: the trees near enough for the full model (camera in scene coordinates). */
  updateNearTrees(x: number, y: number, z: number, sight?: TreeSight): void {
    const [lx, ly, lz] = [x - this.tx * TILE, y - this.base, z - this.tz * TILE];
    this.trees?.update(lx, ly, lz, uTreeRadius.value);
    this.treesLow?.update(lx, ly, lz, sight);
    this.treesNear?.update(lx, ly, lz, sight);
    this.treesFine?.update(lx, ly, lz, sight);
  }

  /**
   * Cross-fade value (render/fade.ts): 1 steady, f in [0, 1) incoming, -1 - f outgoing. Meshes swap
   * to their FADE material variants while fading, so steady tiles keep early depth testing.
   */
  setFade(v: number): void {
    this.uFade.value = v;
    const fading = v < 0.999;
    if (fading === this.fading) return;
    this.fading = fading;
    for (const [mesh, steady, make] of this.fadeable) {
      let fm = this.fadeMats.get(mesh);
      if (fading && !fm) {
        fm = make();
        this.fadeMats.set(mesh, fm);
        this.materials.push(fm);
      }
      mesh.material = fading ? fm! : steady;
    }
  }

  /** Only tiles near the view target cast shadows (the shadow map covers a few hundred metres). */
  get isCasting(): boolean {
    return this.casters.some((m) => m.castShadow);
  }

  castShadows(on: boolean): boolean {
    let changed = false;
    for (const m of this.casters) {
      if (m.castShadow !== on) changed = true;
      m.castShadow = on;
    }
    // receiving is a uniform branch per object: far tiles skip the shadow-map lookups entirely
    for (const m of this.receivers) m.receiveShadow = on;
    return changed;
  }

  /** Bake the ground colours (class raster -> RGBA) for the current palette; mipmapped on upload. */
  paintGround(palette: GroundPalette): void {
    if (palette.version === this.groundVersion) return;
    this.groundVersion = palette.version;
    const out = this.ground.image.data as Uint8Array;
    const pal = palette.bytes;
    const cls = this.classes;
    const size = this.ground.image.width;
    // vineyards: planted rows about 2 m apart, baked into near tiles' ground
    const rows = size >= 512;
    for (let i = 0, o = 0; i < cls.length; i++, o += 4) {
      const under = UNDER[cls[i]!]!;
      const c = under * 4;
      const row = rows && under === VINE_CLASS && ((i % size) + Math.floor(i / size)) % 3 === 0 ? 0.68 : 1;
      out[o] = pal[c]! * row;
      out[o + 1] = pal[c + 1]! * row;
      out[o + 2] = pal[c + 2]! * row;
      // under a drawn water piece the terrain is see-through (alphaTest), so it ends at the bank
      out[o + 3] = CODE[cls[i]!]!;
    }
    this.ground.needsUpdate = true;
  }

  /** The ground's class at scene (x, z), with the flag of the crowns over it (style.ts); 255: none. */
  classAt(x: number, z: number): number {
    const size = this.ground.image.width;
    const i = Math.floor(((x - this.tx * TILE) / TILE) * size);
    const j = Math.floor(((z - this.tz * TILE) / TILE) * size);
    return i >= 0 && j >= 0 && i < size && j < size ? this.classes[j * size + i]! : 255;
  }

  /** Lawn, wood or field at scene (x, z), as it is drawn. */
  greenAt(x: number, z: number): boolean {
    const size = this.ground.image.width;
    const i = Math.floor(((x - this.tx * TILE) / TILE) * size);
    const j = Math.floor(((z - this.tz * TILE) / TILE) * size);
    const c = i >= 0 && j >= 0 && i < size && j < size ? CODE[this.classes[j * size + i]!]! : -1;
    return c === GROUND_CODE.green || c === GROUND_CODE.canopy;
  }

  indexOf(id: number): number {
    const ids = this.info.id;
    let lo = 0;
    let hi = ids.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = ids[mid]!;
      if (v === id) return mid;
      if (v < id) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  }

  /** Set the flag byte (wall texel alpha) of one building; bit 0 = selected. */
  /** Sets or clears flag bit(s) of a building's record (bit 1 selected, bit 2 fire damage). */
  setFlag(index: number, bit: number, on: boolean): void {
    if (index < 0) return;
    const d = this.records.image.data as Uint8Array;
    const k = index * TEXELS_PER_BUILDING * 4 + 3;
    const v = on ? d[k]! | bit : d[k]! & ~bit;
    if (v === d[k]) return;
    d[k] = v;
    this.records.needsUpdate = true;
  }

  /** Write lens values (0..255, palette index) into the roof texel alpha of every building. */
  setLens(values: (info: BuildingInfo, i: number) => number): void {
    const d = this.records.image.data as Uint8Array;
    for (let i = 0; i < this.info.count; i++) {
      const v = values(this.info, i);
      this.lensValues[i] = v;
      d[(i * TEXELS_PER_BUILDING + 1) * 4 + 3] = v;
    }
    this.records.needsUpdate = true;
  }

  /** Terrain height (m Bpv) at scene (x, z), or NaN outside this tile. */
  heightAt(x: number, z: number): number {
    const lx = x - this.tx * TILE;
    const lz = z - this.tz * TILE;
    if (lx < 0 || lz < 0 || lx > TILE || lz > TILE) return NaN;
    // the mesh's own triangles (and terrain steps), so agents and the camera stand on what is drawn
    return this.base + heightAt(this.grid, lx, lz);
  }

  /** Height of the drawn street over the terrain there (m): 0 on squares and lawns. Far tiles do not know. */
  liftAt(x: number, z: number): number {
    if (!this.raised) return ROAD_LIFT;
    return ROAD_LIFT * raisedAt(this.raised, TILE, x - this.tx * TILE, z - this.tz * TILE);
  }

  dispose(): void {
    // (they keep the shared geometry)
    this.trees?.dispose();
    this.treesLow?.dispose();
    this.treesNear?.dispose();
    this.treesFine?.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const g = o.geometry as THREE.BufferGeometry;
        g.boundsTree = undefined;
        g.dispose();
      }
    });
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
