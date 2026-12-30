// Keeps one TileView per tile at the LOD the camera needs; loads through the worker pool and swaps
// a tile only once its new LOD is ready, so nothing ever disappears while refining. The swap is a
// dithered cross-fade (render/fade.ts): old and new LOD share the pixels for FADE_MS, and a tile
// appearing for the first time dissolves in the same way.
import * as THREE from 'three';
import type { Catalog, TileEntry } from '../../data/catalog';
import { fadeEase, fadeOut } from '../fade';
import { WALL_BAND } from '../materials';
import { desiredLod, distanceToBox, type Box } from './lod';
import type { MeshPool } from './mesh-pool';
import { isWater } from '../style';
import { ROAD_LIFT } from '../surface';
import { poolLevel } from './pools';
import { TreeSight } from './near-trees';
import { TileView, type GroundPalette } from './tile-view';

/** Until the city can be used, tiles come in LOD 1 only this near (m); the rest is refined after. */
const START_LOD1_M = 1300;
/** … and those farther than this that are out of the picture come after it. */
const START_FAR_M = 4000;
const UPDATE_MS = 250;
/** What stands in a tile reaches at most this far out of its box (m). */
const OVER_M = 40;
const FADE_MS = 700;
/** Half the usual opening of the camera (camera.ts). */
const USUAL_TAN = Math.tan((25 * Math.PI) / 180);

interface Slot {
  entry: TileEntry;
  box: Box;
  bounds: THREE.Box3;
  view: TileView | null;
  /** The previous LOD while the new one fades in, and when that fade started (ms). */
  prev: TileView | null;
  fadeStart: number;
  loading: number | null; // LOD being loaded
  want: number;
  dist: number;
  /** Out of the first picture: comes after it. */
  later: boolean;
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

/** Tiles remembered by heightAt. */
const H_CACHE = 4;

export class TileManager {
  readonly root = new THREE.Group();
  private readonly slots = new Map<string, Slot>();
  private readonly fading = new Set<Slot>();
  private readonly stale = new Set<Slot>();
  /** Warms a new view's shader programs (both fade variants) before it is added; set by the app. */
  prepare: ((view: TileView) => Promise<void>) | null = null;
  private last = -Infinity;
  private lastBuildMs = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  /** A place the camera comes to soon: its tiles are loaded as if it were there already (flyovers). */
  soon: readonly [number, number, number] | null = null;
  onTileAdded: (view: TileView) => void = () => {};
  onShadowsChanged: () => void = () => {};
  onError: (err: Error) => void = (e) => console.error(e);
  limits: [number, number];
  /** The first picture is still being made (until `refine`). */
  private first = true;

  constructor(
    private readonly catalog: Catalog,
    private readonly pool: MeshPool,
    private readonly palette: GroundPalette,
    private readonly shadows: boolean,
    lod0Distance: number,
    private readonly lod1Distance: number,
    private readonly shadowExtent = 0,
    private readonly kitRadius: readonly number[] = [0, 0, 0],
    private readonly treeRadius = 2500,
  ) {
    const T = catalog.index.tileSize;
    this.limits = [lod0Distance, Math.min(lod1Distance, START_LOD1_M)];
    // low walls are only in LOD 0 tiles: gone well before the LOD boundary, grown in nearer
    WALL_BAND.value.set(lod0Distance * 0.5, lod0Distance * 0.78);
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
          // (crowns, decks and roofs reach over the edge a little)
          new THREE.Vector3(box.minX - OVER_M, box.minY - OVER_M, box.minZ - OVER_M),
          new THREE.Vector3(box.maxX + OVER_M, box.maxY + OVER_M, box.maxZ + OVER_M),
        ),
        view: null,
        prev: null,
        fadeStart: 0,
        loading: null,
        want: 2,
        later: false,
        dist: Infinity,
      });
    }
  }

  /** The first picture stands: from now on to the full distance. */
  refine(): void {
    this.first = false;
    this.limits = [this.limits[0], this.lod1Distance];
  }

  private readonly sight = new TreeSight();
  private treesAt = NaN;
  private trees(camera: THREE.PerspectiveCamera, now: number): void {
    const p = camera.position;
    this.sight.look(camera);
    const dt = Math.min(0.25, Math.max(0, (now - this.treesAt) / 1000 || 0));
    this.treesAt = now;
    const zoom = Math.tan((camera.fov * Math.PI) / 360) / USUAL_TAN / camera.zoom;
    let shadows = false;
    for (const s of this.slots.values()) {
      if (s.view?.updateTrees(p.x, p.y, p.z, dt, zoom, this.sight)) shadows = true;
      s.prev?.updateTrees(p.x, p.y, p.z, dt, zoom, this.sight);
    }
    if (shadows && this.shadows) this.onShadowsChanged();
  }

  /** Call every frame; does real work every UPDATE_MS. */
  update(camera: THREE.PerspectiveCamera, target: THREE.Vector3, now: number): void {
    this.hCache.tx.fill(NaN);
    const p = camera.position;
    this.trees(camera, now);
    camera.updateMatrixWorld(); // (the camera may have moved since the last draw)
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    for (const s of this.slots.values()) {
      s.view?.kits?.cull(this.frustum, s.view.base);
      s.prev?.kits?.cull(this.frustum, s.prev.base);
      // a tile out of the picture is skipped as a whole, not piece by piece (unless its shadow is seen)
      const seen = this.frustum.intersectsBox(s.bounds);
      if (s.view) s.view.group.visible = seen || s.view.isCasting;
      if (s.prev) s.prev.group.visible = seen || s.prev.isCasting;
    }
    if (now - this.last < UPDATE_MS) return;
    this.last = now;
    for (const s of this.slots.values()) s.view?.kits?.update(p.x, p.y - s.view.base, p.z, this.kitRadius);
    if (this.shadows) {
      for (const s of this.slots.values()) {
        if (!s.view) continue;
        const d = distanceToBox(target.x, s.box.minY, target.z, s.box);
        if (s.view.castShadows(d < this.shadowExtent)) this.onShadowsChanged();
      }
    }
    const queue: { slot: Slot; score: number }[] = [];
    for (const s of this.slots.values()) {
      s.dist = distanceToBox(p.x, p.y, p.z, s.box);
      if (s.view) {
        s.view.treesWithin(s.dist, this.treeRadius);
        s.prev?.treesWithin(s.dist, this.treeRadius);
      }
      const q = this.soon;
      if (q) s.dist = Math.min(s.dist, distanceToBox(q[0], q[1], q[2], s.box));
      s.want = desiredLod(s.dist, s.view ? s.view.lod : null, this.limits);
      // a slot changes LOD again only once its cross-fade has finished, so no fade is cut short
      if (s.loading !== null || s.prev) continue;
      if (s.view && s.view.lod === s.want) continue;
      // empty tiles first, then visible ones, nearest first
      const visible = this.frustum.intersectsBox(s.bounds);
      s.later = this.first && !visible && !s.view && s.dist > START_FAR_M;
      if (s.later) continue;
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
      .then(async (payload) => {
        const view = new TileView(payload, this.palette);
        // the new LOD takes over the shadow state at once, so shaded pixels stay shaded while fading
        const shadowsChanged = view.castShadows(s.view?.isCasting ?? false);
        // compile its steady and fading programs before it is shown, so the first cross-fade of a
        // kind of material never stalls a frame on a shader compile
        if (this.prepare) await this.prepare(view);
        s.loading = null;
        if (shadowsChanged) this.onShadowsChanged();
        this.lastBuildMs = payload.ms;
        // a fade still running ends here: its outgoing tile goes, the current one becomes outgoing
        s.prev?.dispose();
        s.prev = s.view;
        s.view = view;
        if (s.prev?.treeLevels) view.treeLevels?.adopt(s.prev.treeLevels);
        s.fadeStart = performance.now();
        view.setFade(0);
        s.prev?.setFade(fadeOut(0));
        this.fading.add(s);
        this.root.add(view.group);
        this.onTileAdded(view);
        if (this.stale.delete(s)) this.load(s, view.lod);
      })
      .catch((err: Error) => {
        s.loading = null;
        this.onError(err);
      });
  }

  /** Call every frame: advances the cross-fades (only tiles that are fading are touched). */
  tick(now: number): void {
    this.hCache.tx.fill(NaN);
    if (this.fading.size === 0) return;
    for (const s of this.fading) {
      const f = fadeEase((now - s.fadeStart) / FADE_MS);
      if (f >= 1) {
        s.view?.setFade(1);
        // the outgoing LOD cast nearly the same shadows: no extra shadow re-render here
        s.prev?.dispose();
        s.prev = null;
        this.fading.delete(s);
        continue;
      }
      s.view?.setFade(f);
      s.prev?.setFade(fadeOut(f));
    }
  }

  /** True once every tile shows the LOD it wants and nothing is loading (at first: but for those out of sight). */
  get idle(): boolean {
    for (const s of this.slots.values()) {
      if (s.later && this.first) continue;
      if (s.loading !== null || !s.view || s.view.lod !== s.want || s.prev) return false;
    }
    return true;
  }

  /** Re-mesh a loaded tile at its LOD (after world edits); it cross-fades from the old mesh. */
  reload(tx: number, tz: number): void {
    for (const s of this.slots.values()) {
      if (s.entry.tx !== tx || s.entry.tz !== tz || !s.view) continue;
      if (s.loading === null) this.load(s, s.view.lod);
      else this.stale.add(s); // meshed before the edit: again once it arrives
    }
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
  classAt(x: number, z: number): number {
    return this.viewAt(x, z)?.classAt(x, z) ?? 255;
  }

  /** For the tests: every tree not drawn as a card, by its place: [x, z, level], and the changes of model so far. */
  treeLevels(): { trees: [number, number, number][]; changes: number } {
    const trees: [number, number, number][] = [];
    let changes = 0;
    for (const v of this.views()) {
      const l = v.treeLevels;
      if (!l) continue;
      changes += l.changes;
      const m = v.trees!.matrices;
      l.level.forEach((q, i) => {
        if (q < 3) trees.push([Math.round(v.tx * 10000 + m[i * 16 + 12]! * 10) / 10, Math.round(v.tz * 10000 + m[i * 16 + 14]! * 10) / 10, q]); // prettier-ignore
      });
    }
    return { trees, changes };
  }

  /** LOD of the tile drawn at a point; -1: none. */
  lodAt(x: number, z: number): number {
    return this.viewAt(x, z)?.lod ?? -1;
  }

  /** Level of the pond at a point; NaN: none there. */
  pondAt(x: number, z: number, reach = 90): number {
    const v = this.viewAt(x, z);
    return v?.pools && isWater(v.classAt(x, z)) ? poolLevel(v.pools, x, z, reach) : NaN;
  }

  /** Stones and plants along the shores of the near tiles. */
  *shoreRows(): Iterable<Float32Array> {
    for (const v of this.views()) if (v.shore) yield v.shore;
  }

  shoreLength(): number {
    let n = 0;
    for (const s of this.slots.values()) n += s.view?.shore?.length ?? 0;
    return n;
  }

  heightAt(x: number, z: number): number {
    return this.viewAt(x, z)?.heightAt(x, z) ?? NaN;
  }

  /** Lift of the drawn street over the terrain at (x, z), see TileView.liftAt. */
  liftAt(x: number, z: number): number {
    return this.viewAt(x, z)?.liftAt(x, z) ?? ROAD_LIFT;
  }

  /** What one stands on at (x, z), as it is drawn; NaN where nothing is loaded. */
  streetAt(x: number, z: number): number {
    const v = this.viewAt(x, z);
    return v ? v.heightAt(x, z) + v.liftAt(x, z) : NaN;
  }

  private viewAt(x: number, z: number): TileView | null {
    const T = this.catalog.index.tileSize;
    const tx = Math.floor(x / T);
    const tz = Math.floor(z / T);
    // agents call this per frame and are not ordered by tile: keep the last few tiles instead of
    // building a key string each time (update() and tick() forget them, since views change only there)
    const c = this.hCache;
    for (let i = 0; i < H_CACHE; i++) {
      if (c.tx[i] === tx && c.tz[i] === tz) {
        const v = c.view[i];
        return v ?? null;
      }
    }
    const i = (c.next = (c.next + 1) % H_CACHE);
    c.tx[i] = tx;
    c.tz[i] = tz;
    return (c.view[i] = this.view(tx, tz));
  }
  private readonly hCache = {
    tx: new Float64Array(H_CACHE).fill(NaN),
    tz: new Float64Array(H_CACHE).fill(NaN),
    view: new Array<TileView | null>(H_CACHE).fill(null),
    next: 0,
  };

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
