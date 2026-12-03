// Passages and paintings of the world editor (user request 2026-12-03): passages are tunnels through
// buildings at ground level (applied by the mesh workers, render/worker/passage.ts); paintings are
// generated pictures hung on walls (render/art/). Both are kept in scene metres, like the other edits.
// Pure (workers import this).

/** A passage through the building at (x, z) along the direction a (rad), w wide and h high (m). */
export interface Passage {
  x: number;
  z: number;
  a: number;
  w: number;
  h: number;
}

/** Painting frame shapes (render/art/paintings.ts draws them). */
export const SHAPES = ['rect', 'oval', 'arch', 'round', 'octagon'] as const;
/** Frame styles: none, gilded, dark wood, stone. */
export const FRAMES = ['none', 'gold', 'wood', 'stone'] as const;

/**
 * A painting centred at (x, y, z) on a wall facing a (rad: its normal is (cos a, sin a) in x, z), w × h
 * metres, picture `img` of the generated library (render/art/painting-gen.ts), a shape and a frame.
 */
export interface Painting {
  x: number;
  y: number;
  z: number;
  a: number;
  w: number;
  h: number;
  img: number;
  shape: number;
  fr: number;
}

const fin = (...v: unknown[]) => v.every((x) => typeof x === 'number' && Number.isFinite(x));

export function sanitizePassages(raw: unknown): Passage[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Passage[])
    .filter((p) => p && fin(p.x, p.z, p.a, p.w, p.h) && p.w > 0.5 && p.h > 1)
    .map((p) => ({ x: p.x, z: p.z, a: p.a, w: Math.min(p.w, 12), h: Math.min(p.h, 12) }));
}

export function sanitizePaintings(raw: unknown): Painting[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Painting[])
    .filter((p) => p && fin(p.x, p.y, p.z, p.a, p.w, p.h, p.img, p.shape, p.fr) && p.w > 0 && p.h > 0)
    .map((p) => ({
      ...p,
      w: Math.min(p.w, 30),
      h: Math.min(p.h, 30),
      shape: Math.max(0, Math.min(SHAPES.length - 1, Math.round(p.shape))),
      fr: Math.max(0, Math.min(FRAMES.length - 1, Math.round(p.fr))),
    }));
}

/** Tiles (tx, tz) whose buildings a passage at (x, z) can cut (a building is in the tile of its centre). */
export function passageTiles(p: Passage, size: number): [number, number][] {
  const out: [number, number][] = [];
  const pad = 80;
  for (let tz = Math.floor((p.z - pad) / size); tz <= Math.floor((p.z + pad) / size); tz++)
    for (let tx = Math.floor((p.x - pad) / size); tx <= Math.floor((p.x + pad) / size); tx++)
      out.push([tx, tz]);
  return out;
}
