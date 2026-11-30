// Three.js objects for one decoded tile at one LOD (built from a worker payload).
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import {
  buildingMaterial,
  dataTexture,
  lineMaterial,
  RECORD_WIDTH,
  TEXELS_PER_BUILDING,
  waterMaterial,
} from '../materials';
import { roofColor, wallColor } from '../style';
import { FACADE_BYTES } from '../../data/tile';
import type { BuildingInfo, TilePayload } from '../worker/protocol';
import { KitView } from './kit-view';
import type { MeshBuffers, TerrainGrid } from '../worker/terrain-mesh';

THREE.Mesh.prototype.raycast = acceleratedRaycast;

const TILE = 1000;
const lineGround = lineMaterial(true);
const lineSolid = lineMaterial(false);
const water = waterMaterial();
const treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
let treeGeometry: THREE.BufferGeometry | null = null;

/** Unit-height low-poly tree (trunk + crown, 26 triangles), shared by every tile. */
function sharedTreeGeometry(): THREE.BufferGeometry {
  if (treeGeometry) return treeGeometry;
  const trunk = new THREE.CylinderGeometry(0.05, 0.07, 0.35, 5, 1, true)
    .translate(0, 0.175, 0)
    .toNonIndexed();
  const crown = new THREE.IcosahedronGeometry(0.5, 0)
    .scale(0.72, 0.7, 0.72)
    .translate(0, 0.63, 0)
    .toNonIndexed();
  const paint = (g: THREE.BufferGeometry, rgb: [number, number, number]) => {
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set(rgb, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv');
  };
  paint(trunk, [0.25, 0.18, 0.12]);
  paint(crown, [0.2, 0.33, 0.13]);
  const pos = new Float32Array([
    ...trunk.getAttribute('position').array,
    ...crown.getAttribute('position').array,
  ]);
  const nrm = new Float32Array([
    ...trunk.getAttribute('normal').array,
    ...crown.getAttribute('normal').array,
  ]);
  const col = new Float32Array([...trunk.getAttribute('color').array, ...crown.getAttribute('color').array]);
  treeGeometry = new THREE.BufferGeometry();
  treeGeometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  treeGeometry.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  treeGeometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return treeGeometry;
}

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
  readonly records: THREE.DataTexture;
  readonly buildings: THREE.Mesh | null = null;
  readonly trees: THREE.InstancedMesh | null = null;
  readonly kits: KitView | null = null;
  private readonly casters: THREE.Mesh[] = [];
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
    const gm = new THREE.MeshLambertMaterial({ map: this.ground });
    this.materials.push(gm);
    const terrain = new THREE.Mesh(geometry(p.terrain), gm);
    this.receivers.push(terrain);
    terrain.name = 'terrain';
    this.group.add(terrain);

    if (p.water) {
      const w = new THREE.Mesh(geometry(p.water), water);
      w.name = 'water';
      this.receivers.push(w);
      this.group.add(w);
    }
    if (p.roads) {
      const r = new THREE.Mesh(geometry(p.roads), lineGround);
      r.renderOrder = 1;
      this.receivers.push(r);
      r.name = 'roads';
      this.group.add(r);
    }
    if (p.bridges) {
      const b = new THREE.Mesh(geometry(p.bridges), lineSolid);
      b.castShadow = false;
      this.casters.push(b);
      this.receivers.push(b);
      b.name = 'bridges';
      this.group.add(b);
    }

    if (p.trees) {
      const t = new THREE.InstancedMesh(sharedTreeGeometry(), treeMaterial, p.trees.count);
      t.instanceMatrix = new THREE.InstancedBufferAttribute(p.trees.matrices, 16);
      t.instanceColor = new THREE.InstancedBufferAttribute(p.trees.colors, 3);
      t.computeBoundingSphere();
      t.name = 'trees';
      this.casters.push(t);
      this.group.add(t);
      this.trees = t;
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
      const mesh = new THREE.Mesh(g, bm);
      mesh.castShadow = false;
      this.casters.push(mesh);
      this.receivers.push(mesh);
      mesh.name = 'buildings';
      mesh.userData.tile = this;
      this.group.add(mesh);
      this.buildings = mesh;
      if (p.kits && p.kits.index.length) {
        this.kits = new KitView(p.kits, bm, p.tx * TILE, p.tz * TILE);
        this.receivers.push(this.kits.mesh);
        this.group.add(this.kits.mesh);
      }
    }
  }

  /** Only tiles near the view target cast shadows (the shadow map covers a few hundred metres). */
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
    for (let i = 0, o = 0; i < cls.length; i++, o += 4) {
      const c = cls[i]! * 4;
      out[o] = pal[c]!;
      out[o + 1] = pal[c + 1]!;
      out[o + 2] = pal[c + 2]!;
      out[o + 3] = 255;
    }
    this.ground.needsUpdate = true;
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
  setFlag(index: number, value: number): void {
    if (index < 0) return;
    (this.records.image.data as Uint8Array)[index * TEXELS_PER_BUILDING * 4 + 3] = value;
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
    const g = this.grid;
    const w = g.n + 2;
    const fx = Math.min(lx / g.cell + 1, w - 1.0001);
    const fz = Math.min(lz / g.cell + 1, w - 1.0001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const h = g.h;
    const a = h[j * w + i]! * (1 - u) + h[j * w + i + 1]! * u;
    const b = h[(j + 1) * w + i]! * (1 - u) + h[(j + 1) * w + i + 1]! * u;
    return this.base + a * (1 - v) + b * v;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o === this.trees) {
        (o as THREE.InstancedMesh).dispose(); // keeps the shared geometry
      } else if (o instanceof THREE.Mesh) {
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
