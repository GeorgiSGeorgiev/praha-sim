// Keeps one TileView per tile at the LOD the camera needs; loads through the worker pool and swaps
// a tile only once its new LOD is ready, so nothing ever disappears while refining.
import * as THREE from 'three';
import type { Catalog, TileEntry } from '../../data/catalog';
import { desiredLod, distanceToBox, type Box } from './lod';
import type { MeshPool } from './mesh-pool';
import { TileView, type GroundPalette } from './tile-view';

const UPDATE_MS = 250;
const TREE_NEAR_M = 400; // tiles nearer than this (box distance) draw the full tree geometry

interface Slot {
  entry: TileEntry;
  box: Box;
  bounds: THREE.Box3;
  view: TileView | null;
  loading: number | null; // LOD being loaded
  want: number;
  dist: number;
}

export interface TileStats {
  tiles: number;
  loaded: number;
  loading: number;
  byLod: [number, number, number];
  lastBuildMs: number;
  /** LOD0 kit triangles currently drawn (all tiles). */
  kitTris: number;
}

export class TileManager {
  readonly root = new THREE.Group();
  private readonly slots = new Map<string, Slot>();
  private last = -Infinity;
  private lastBuildMs = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  onTileAdded: (view: TileView) => void = () => {};
  onShadowsChanged: () => void = () => {};
  onError: (err: Error) => void = (e) => console.error(e);
  limits: [number, number];

  constructor(
    private readonly catalog: Catalog,
    private readonly pool: MeshPool,
    private readonly palette: GroundPalette,
    private readonly shadows: boolean,
    lod0Distance: number,
    private readonly shadowExtent = 0,
    private readonly kitRadius: readonly number[] = [0, 0, 0],
    private readonly treeRadius = 2500,
  ) {
    const T = catalog.index.tileSize;
    this.limits = [lod0Distance, catalog.index.lodDistances[1]];
    this.root.name = 'tiles';
    for (const e of catalog.index.tiles) {
      const box: Box = {
        minX: e.tx * T,
        maxX: (e.tx + 1) * T,
        minY: e.groundMinY,
        maxY: e.maxY,
        minZ: e.tz * T,
        maxZ: (e.tz + 1) * T,
      };
      this.slots.set(`${e.tx}_${e.tz}`, {
        entry: e,
        box,
        bounds: new THREE.Box3(
          new THREE.Vector3(box.minX, box.minY, box.minZ),
          new THREE.Vector3(box.maxX, box.maxY, box.maxZ),
        ),
        view: null,
        loading: null,
        want: 2,
        dist: Infinity,
      });
    }
  }

  /** Call every frame; does real work every UPDATE_MS. */
  update(camera: THREE.PerspectiveCamera, target: THREE.Vector3, now: number): void {
    if (now - this.last < UPDATE_MS) return;
    this.last = now;
    const p = camera.position;
    for (const s of this.slots.values()) s.view?.kits?.update(p.x, p.y - s.view.base, p.z, this.kitRadius);
    if (this.shadows) {
      for (const s of this.slots.values()) {
        if (!s.view) continue;
        const d = distanceToBox(target.x, s.box.minY, target.z, s.box);
        if (s.view.castShadows(d < this.shadowExtent)) this.onShadowsChanged();
      }
    }
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    const queue: { slot: Slot; score: number }[] = [];
    for (const s of this.slots.values()) {
      s.dist = distanceToBox(p.x, p.y, p.z, s.box);
      s.view?.setTreeDetail(s.dist < TREE_NEAR_M, s.dist < this.treeRadius);
      s.want = desiredLod(s.dist, s.view ? s.view.lod : null, this.limits);
      if (s.loading !== null) continue;
      if (s.view && s.view.lod === s.want) continue;
      // empty tiles first, then visible ones, nearest first
      const visible = this.frustum.intersectsBox(s.bounds);
      queue.push({ slot: s, score: (s.view ? 1e7 : 0) + (visible ? 0 : 1e6) + s.dist });
    }
    queue.sort((a, b) => a.score - b.score);
    let free = this.pool.size * 2 - this.pool.inFlight;
    for (const { slot } of queue) {
      if (free-- <= 0) break;
      this.load(slot, slot.want);
    }
  }

  private load(s: Slot, lod: number): void {
    s.loading = lod;
    const { tx, tz } = s.entry;
    this.pool
      .request(this.catalog.tileUrl(tx, tz, lod), tx, tz, lod)
      .then((payload) => {
        s.loading = null;
        const view = new TileView(payload, this.palette);
        view.castShadows(false);
        this.lastBuildMs = payload.ms;
        if (s.view) s.view.dispose();
        s.view = view;
        this.root.add(view.group);
        this.onTileAdded(view);
      })
      .catch((err: Error) => {
        s.loading = null;
        this.onError(err);
      });
  }

  /** True once every tile shows the LOD it wants and nothing is loading. */
  get idle(): boolean {
    for (const s of this.slots.values())
      if (s.loading !== null || !s.view || s.view.lod !== s.want) return false;
    return true;
  }

  /** Re-bake every loaded tile's ground after a palette change (lens switch). */
  repaintGround(): void {
    for (const s of this.slots.values()) s.view?.paintGround(this.palette);
  }

  views(): TileView[] {
    const out: TileView[] = [];
    for (const s of this.slots.values()) if (s.view) out.push(s.view);
    return out;
  }

  view(tx: number, tz: number): TileView | null {
    return this.slots.get(`${tx}_${tz}`)?.view ?? null;
  }

  /** Terrain elevation (m Bpv) at scene (x, z) from the loaded tiles; NaN where nothing is loaded. */
  heightAt(x: number, z: number): number {
    const T = this.catalog.index.tileSize;
    const v = this.view(Math.floor(x / T), Math.floor(z / T));
    return v ? v.heightAt(x, z) : NaN;
  }

  stats(): TileStats {
    const byLod: [number, number, number] = [0, 0, 0];
    let loaded = 0;
    let loading = 0;
    let kitTris = 0;
    for (const s of this.slots.values()) {
      if (s.view) {
        loaded++;
        kitTris += s.view.kits?.triangles ?? 0;
        byLod[s.view.lod as 0 | 1 | 2]++;
      }
      if (s.loading !== null) loading++;
    }
    return {
      tiles: this.slots.size,
      loaded,
      loading,
      byLod,
      lastBuildMs: Math.round(this.lastBuildMs),
      kitTris,
    };
  }
}
