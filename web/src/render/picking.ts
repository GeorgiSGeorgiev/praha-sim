// Building picking (three-mesh-bvh accelerated raycast on each tile's building mesh) and the
// selection highlight (a flag in the building record texture, so it costs no extra draw call).
import * as THREE from 'three';
import type { MarkerLayer } from './content/markers';
import type { LandmarkLayer } from './landmarks/landmark-layer';
import type { TileManager } from './tiles/tile-manager';
import type { TileView } from './tiles/tile-view';

export interface Selection {
  tx: number;
  tz: number;
  /** Building id; -1 for a place without a building of its own (then `place` is set). */
  id: number;
  /** Curated place id (content.json), e.g. a statue landmark or a found curiosity. */
  place?: string;
  /** Agent id of a person on the street (id -1). */
  person?: number;
  /** Agent id of a vehicle (id -1). */
  vehicle?: number;
  /** An animal (follow/wild.ts; id -1). */
  animal?: string;
  /** Somebody at a market (fairs/visitors.ts; id -1). */
  folk?: string;
  /** Someone at a film shoot (street/layer.ts pick: event|card; id -1). */
  cast?: string;
}

type PickAgent = (ray: THREE.Ray) => { id: number; distance: number } | null;

const FLAG_SELECTED = 1;

export class Picker {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly meshes: THREE.Mesh[] = [];
  selected: Selection | null = null;
  /** Landmark models (loaded after the tiles start): picked as their building. */
  landmarks: LandmarkLayer | null = null;
  /** Place markers (found curiosities, street art): picked as places when nearer than any building. */
  markers: MarkerLayer[] = [];
  /** The person under a ray (agents/pick-person.ts). */
  people: PickAgent | null = null;
  /** The vehicle under a ray (agents/pick-vehicle.ts). */
  vehicles: PickAgent | null = null;
  /** The animal under a ray (follow/wild.ts). */
  animals: ((ray: THREE.Ray) => { id: string; distance: number } | null) | null = null;

  /** An enclosure of the zoo whose ground a ray meets (render/zoo); after everything that stands there. */
  yards: ((ray: THREE.Ray) => { id: string; distance: number } | null) | null = null;

  /** Someone at a film shoot under a ray. */
  cast: ((ray: THREE.Ray) => { id: string; distance: number } | null) | null = null;

  /** Somebody at a market under a ray (fairs/visitors.ts). */
  folk: ((ray: THREE.Ray) => { id: string; distance: number } | null) | null = null;

  constructor(
    private readonly tiles: TileManager,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    (this.ray as THREE.Raycaster & { firstHitOnly: boolean }).firstHitOnly = true;
    this.ray.far = 20000;
  }

  /** Building under normalised device coordinates (x, y in [-1, 1]), or null. */
  pick(x: number, y: number): Selection | null {
    this.ndc.set(x, y);
    this.ray.setFromCamera(this.ndc, this.camera);
    this.meshes.length = 0;
    for (const v of this.tiles.views()) if (v.buildings) this.meshes.push(v.buildings);
    if (this.landmarks) this.meshes.push(...this.landmarks.meshes);
    const hit = this.ray.intersectObjects(this.meshes, false)[0];
    let marker: { id: string; distance: number } | null = null;
    for (const layer of this.markers) {
      const m = layer.pickRay(this.ray.ray);
      if (m && (!marker || m.distance < marker.distance)) marker = m;
    }
    if (marker && (!hit || marker.distance <= hit.distance))
      return { id: -1, tx: 0, tz: 0, place: marker.id };
    const animal = this.animals?.(this.ray.ray);
    if (animal && (!hit || animal.distance <= hit.distance))
      return { id: -1, tx: 0, tz: 0, animal: animal.id };
    const cast = this.cast?.(this.ray.ray);
    if (cast && (!hit || cast.distance <= hit.distance)) return { id: -1, tx: 0, tz: 0, cast: cast.id };
    const person = this.people?.(this.ray.ray);
    const folk = this.folk?.(this.ray.ray);
    if (folk && (!hit || folk.distance <= hit.distance) && !(person && person.distance < folk.distance))
      return { id: -1, tx: 0, tz: 0, folk: folk.id };
    if (person && (!hit || person.distance <= hit.distance))
      return { id: -1, tx: 0, tz: 0, person: person.id };
    const vehicle = this.vehicles?.(this.ray.ray);
    if (vehicle && (!hit || vehicle.distance <= hit.distance))
      return { id: -1, tx: 0, tz: 0, vehicle: vehicle.id };
    const yard = this.yards?.(this.ray.ray);
    if (yard && (!hit || yard.distance <= hit.distance)) return { id: -1, tx: 0, tz: 0, animal: yard.id };
    if (!hit || !hit.face) return null;
    const lm = this.landmarks?.at(hit.object, hit.face.a);
    // a landmark without a building of its own (a statue on a square) has pick id -1: a place
    if (lm)
      return lm.pick[0] >= 0
        ? { id: lm.pick[0], tx: lm.pick[1], tz: lm.pick[2] }
        : { id: -1, tx: lm.pick[1], tz: lm.pick[2], place: lm.id };
    const view = hit.object.userData.tile as TileView;
    const attr = (hit.object as THREE.Mesh).geometry.getAttribute('aBuilding');
    const index = attr.getX(hit.face.a);
    const id = view.info.id[index];
    return id === undefined ? null : { tx: view.tx, tz: view.tz, id };
  }

  select(sel: Selection | null): void {
    this.apply(this.selected, false);
    this.selected = sel;
    this.apply(sel, true);
    this.landmarks?.highlight(sel);
  }

  /** Re-apply the highlight when a tile is (re)loaded at another LOD. */
  onTile(view: TileView): void {
    const s = this.selected;
    if (s && s.tx === view.tx && s.tz === view.tz) view.setFlag(view.indexOf(s.id), FLAG_SELECTED, true);
  }

  /** Tile holding a building id among the loaded views (for search results that carry an id). */
  find(id: number): Selection | null {
    for (const v of this.tiles.views()) if (v.indexOf(id) >= 0) return { tx: v.tx, tz: v.tz, id };
    return null;
  }

  private apply(s: Selection | null, on: boolean): void {
    if (!s || s.id < 0) return;
    const v = this.tiles.view(s.tx, s.tz);
    if (v) v.setFlag(v.indexOf(s.id), FLAG_SELECTED, on);
  }
}
