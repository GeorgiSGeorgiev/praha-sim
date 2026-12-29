// Pointer/keyboard picking, selection and lenses, wired to the canvas.
import * as THREE from 'three';
import { shared } from './materials';
import type { MarkerLayer } from './content/markers';
import type { LandmarkLayer } from './landmarks/landmark-layer';
import { LENSES, type LensId } from './lens';
import { Picker, type Selection } from './picking';
import { paletteBytes } from './style';
import type { GroundPalette, TileView } from './tiles/tile-view';
import type { TileManager } from './tiles/tile-manager';

const CLICK_PX = 6;
const CLICK_MS = 500;
/** The coordinates tool looks this far along the ray (m). */
const POINT_FAR_M = 8000;

export interface Interaction {
  pickAt(clientX: number, clientY: number): Selection | null;
  pickCenter(): Selection | null;
  select(sel: Selection | null): void;
  selected(): Selection | null;
  find(id: number): Selection | null;
  setLens(id: LensId): void;
  /** Re-apply the current lens to the buildings (its data changed), without repainting the ground. */
  refreshLens(): void;
  lens(): LensId;
  onSelect(cb: (sel: Selection | null) => void): void;
  /** A right click (or the C key: the view centre) asks for the scene point there (coordinates tool). */
  onPoint(cb: (p: { x: number; y: number; z: number }) => void): void;
  /** The first drawn surface (ground, building, deck) under a screen point, or null (scene metres). */
  pointAt(clientX: number, clientY: number): THREE.Vector3 | null;
  onTile(v: TileView): void;
  setLandmarks(layer: LandmarkLayer): void;
  setMarkers(layers: MarkerLayer[]): void;
  setPeople(pick: Picker['people'], vehicles: Picker['vehicles']): void;
  setAnimals(pick: Picker['animals']): void;
  setYards(pick: Picker['yards']): void;
  setCast(pick: Picker['cast']): void;
  setFolk(pick: Picker['folk']): void;
  /** While this says something else than undefined a press means only that (null: nobody is there, what was chosen is let go). */
  setOnly(pick: (clientX: number, clientY: number) => Selection | null | undefined): void;
  dispose(): void;
}

export function createInteraction(
  canvas: HTMLCanvasElement,
  tiles: TileManager,
  camera: THREE.PerspectiveCamera,
  palette: GroundPalette,
): Interaction {
  const picker = new Picker(tiles, camera);
  const listeners: ((s: Selection | null) => void)[] = [];
  let current: LensId = 'normal';
  let down: { x: number; y: number; t: number; b: number } | null = null;
  const pointCbs: ((p: { x: number; y: number; z: number }) => void)[] = [];
  const ray = new THREE.Raycaster();
  ray.far = POINT_FAR_M;
  const ndc = new THREE.Vector2();
  const shown = (o: THREE.Object3D | null): boolean => {
    for (let x = o; x; x = x.parent) if (!x.visible) return false;
    return true;
  };
  /** Ray against the tiles' meshes, else marched down onto the drawn terrain. */
  const pointNdc = (x: number, y: number): THREE.Vector3 | null => {
    ndc.set(x, y);
    ray.setFromCamera(ndc, camera);
    for (const h of ray.intersectObject(tiles.root, true)) if (shown(h.object)) return h.point.clone();
    const o = ray.ray.origin;
    const d = ray.ray.direction;
    for (let t = 0; t < POINT_FAR_M; t += 2) {
      const px = o.x + d.x * t;
      const pz = o.z + d.z * t;
      const g = tiles.heightAt(px, pz);
      if (Number.isFinite(g) && o.y + d.y * t <= g) return new THREE.Vector3(px, g, pz);
    }
    return null;
  };
  const emitPoint = (p: THREE.Vector3 | null) => {
    if (p) for (const cb of pointCbs) cb({ x: p.x, y: p.y, z: p.z });
  };

  const toNdc = (cx: number, cy: number): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1];
  };
  const choose = (sel: Selection | null) => {
    picker.select(sel);
    for (const cb of listeners) cb(sel);
  };
  const onDown = (e: PointerEvent) => {
    if (e.button === 0 || e.button === 2) down = { x: e.clientX, y: e.clientY, t: e.timeStamp, b: e.button };
  };
  let only: (cx: number, cy: number) => Selection | null | undefined = () => undefined;
  const press = (cx: number, cy: number): void => {
    const sel = only(cx, cy);
    if (sel === undefined) choose(picker.pick(...toNdc(cx, cy)));
    else choose(sel);
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.button !== down.b) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    // (when the button went, not when a slow frame let the page hear of it: such clicks were lost)
    const quick = e.timeStamp - down.t < CLICK_MS;
    down = null;
    if (moved > CLICK_PX || !quick) return; // a drag pans (left) or turns (right) the camera
    if (e.button === 0) press(e.clientX, e.clientY);
    else emitPoint(pointNdc(...toNdc(e.clientX, e.clientY)));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      press(r.left + r.width / 2, r.top + r.height / 2);
    } else if (e.key === 'Escape') {
      choose(null);
    } else if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      emitPoint(pointNdc(0, 0));
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('keydown', onKey);

  const lensPalette = shared.uLensPalette.value as THREE.DataTexture | null;
  const applyLens = (v: TileView) => {
    const lens = LENSES[current];
    if (lens.building) v.setLens(lens.building);
  };

  return {
    pickAt: (cx, cy) => {
      const [x, y] = toNdc(cx, cy);
      return picker.pick(x, y);
    },
    pickCenter: () => picker.pick(0, 0),
    select: (sel) => choose(sel),
    selected: () => picker.selected,
    find: (id) => picker.find(id),
    setLens(id) {
      current = id;
      const lens = LENSES[id];
      palette.bytes = paletteBytes(lens.ground);
      palette.version++;
      tiles.repaintGround();
      shared.uLens.value = lens.field || lens.area ? 2 : lens.building ? 1 : 0;
      if (lensPalette) {
        (lensPalette.image.data as Uint8Array).set(paletteBytes(lens.buildingPalette));
        lensPalette.needsUpdate = true;
      }
      for (const v of tiles.views()) applyLens(v);
    },
    lens: () => current,
    refreshLens() {
      for (const v of tiles.views()) applyLens(v);
    },
    onSelect: (cb) => listeners.push(cb),
    onPoint: (cb) => pointCbs.push(cb),
    pointAt: (cx, cy) => {
      const [x, y] = toNdc(cx, cy);
      return pointNdc(x, y);
    },
    onTile(v) {
      v.paintGround(palette);
      applyLens(v);
      picker.onTile(v);
    },
    setLandmarks(layer) {
      picker.landmarks = layer;
      layer.highlight(picker.selected);
    },
    setMarkers(layers) {
      picker.markers = layers;
    },
    setAnimals(pick) {
      picker.animals = pick;
    },
    setYards(pick) {
      picker.yards = pick;
    },
    setCast(pick) {
      picker.cast = pick;
    },
    setFolk(pick) {
      picker.folk = pick;
    },
    setOnly(pick) {
      only = pick;
    },
    setPeople(pick, vehicles) {
      picker.people = pick;
      picker.vehicles = vehicles;
    },
    dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('keydown', onKey);
    },
  };
}
