// Pointer/keyboard picking, selection and lenses, wired to the canvas.
import type * as THREE from 'three';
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
  onTile(v: TileView): void;
  setLandmarks(layer: LandmarkLayer): void;
  setMarkers(layers: MarkerLayer[]): void;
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
  let down: { x: number; y: number; t: number } | null = null;

  const toNdc = (cx: number, cy: number): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1];
  };
  const choose = (sel: Selection | null) => {
    picker.select(sel);
    for (const cb of listeners) cb(sel);
  };
  const onDown = (e: PointerEvent) => {
    if (e.button === 0) down = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < CLICK_MS;
    down = null;
    if (moved <= CLICK_PX && quick) {
      const [x, y] = toNdc(e.clientX, e.clientY);
      choose(picker.pick(x, y));
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      choose(picker.pick(0, 0));
    } else if (e.key === 'Escape') {
      choose(null);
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
      shared.uLens.value = lens.building ? 1 : 0;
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
    dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('keydown', onKey);
    },
  };
}
