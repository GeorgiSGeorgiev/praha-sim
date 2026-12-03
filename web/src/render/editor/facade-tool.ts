// Editor: a building's look (user request 2026-12-03: change era and style, add or remove facade
// panels). The look is the building's facade record (docs/schemas.md "Facade record"), which drives
// the LOD1 facade shader and the LOD0 kit pieces; the editor overrides record bytes (edits/model.ts
// BuildingEdit.f). A new era takes the style of a real building of that era nearby, so no style
// rules are made up here: windows, bays, ornament, kit panels and colours come from that donor.
import { FACADE_BYTES } from '../../data/tile';
import { EDITABLE_FACADE } from '../../edits/model';
import type { EditStore } from '../../edits/store';
import type { TileManager } from '../tiles/tile-manager';

/** Record offsets (docs/schemas.md). */
export const FOFF = {
  era: 0,
  variant: 1,
  ground: 11,
  corner: 12,
  ornament: 13,
  wall: 16,
  trim: 19,
  roof: 22,
  window: 26,
  kit: 27,
} as const;

export interface PickedBuilding {
  id: number;
  tx: number;
  tz: number;
}

/** The building's current facade record (with the edits, as the workers built it), or null. */
export function recordOf(tiles: TileManager, b: PickedBuilding): Uint8Array | null {
  const v = tiles.view(b.tx, b.tz);
  if (!v) return null;
  const I = v.info;
  for (let i = 0; i < I.count; i++)
    if (I.id[i] === b.id) return I.facade.slice(i * FACADE_BYTES, (i + 1) * FACADE_BYTES);
  return null;
}

/** The editable style bytes of a record, as a BuildingEdit.f patch. */
export function styleOf(rec: Uint8Array): Record<string, number> {
  const f: Record<string, number> = {};
  for (const o of EDITABLE_FACADE) f[o] = rec[o]!;
  return f;
}

/**
 * A loaded building of `era` (and style variant, if > 0) to take a style from: the one in the nearest
 * tile whose floor count is closest to `floors`. Null when none of that era is loaded.
 */
export function donorOf(
  tiles: TileManager,
  near: PickedBuilding,
  era: number,
  variant: number,
  floors: number,
): Uint8Array | null {
  const views = tiles.views().sort((a, b) => {
    const da = Math.hypot(a.tx - near.tx, a.tz - near.tz) + a.lod * 0.1;
    const db = Math.hypot(b.tx - near.tx, b.tz - near.tz) + b.lod * 0.1;
    return da - db;
  });
  for (const v of views) {
    const I = v.info;
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < I.count; i++) {
      const o = i * FACADE_BYTES;
      if (I.facade[o] !== era || (variant > 0 && I.facade[o + 1] !== variant) || I.id[i] === near.id)
        continue;
      const d = Math.abs(I.facade[o + 7]! - floors);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best >= 0) return I.facade.slice(best * FACADE_BYTES, (best + 1) * FACADE_BYTES);
  }
  return null;
}

/** Set record bytes of a building (merged into its edit; one undo step). */
export function setLook(store: EditStore, b: PickedBuilding, patch: Record<string, number>): void {
  const cur = store.edits.buildings[String(b.id)]?.f ?? {};
  store.setBuilding(b.id, b.tx, b.tz, { f: { ...cur, ...patch } });
}

export const hex = (rec: Uint8Array, o: number) =>
  '#' + [rec[o]!, rec[o + 1]!, rec[o + 2]!].map((c) => c.toString(16).padStart(2, '0')).join('');

export const rgbPatch = (o: number, h: string): Record<string, number> => {
  const n = parseInt(h.slice(1), 16);
  return { [o]: (n >> 16) & 255, [o + 1]: (n >> 8) & 255, [o + 2]: n & 255 };
};
