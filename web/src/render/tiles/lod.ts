// LOD choice per tile with hysteresis (pure; unit-tested).

export interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/** Distance from a point to an axis-aligned box (0 inside). */
export function distanceToBox(x: number, y: number, z: number, b: Box): number {
  const dx = Math.max(b.minX - x, 0, x - b.maxX);
  const dy = Math.max(b.minY - y, 0, y - b.maxY);
  const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
  return Math.hypot(dx, dy, dz);
}

/** Distance from a point to the farthest corner of an axis-aligned box. */
export function farDistanceToBox(x: number, y: number, z: number, b: Box): number {
  const dx = Math.max(x - b.minX, b.maxX - x);
  const dy = Math.max(y - b.minY, b.maxY - y);
  const dz = Math.max(z - b.minZ, b.maxZ - z);
  return Math.hypot(dx, dy, dz);
}

/**
 * Finer LODs switch in as soon as the tile is within their distance; coarser LODs only once the
 * tile is `hysteresis` beyond the current LOD's limit, so a camera resting at a boundary never flickers.
 */
export function desiredLod(
  dist: number,
  current: number | null,
  limits: readonly [number, number],
  hysteresis = 0.15,
): number {
  const raw = dist < limits[0] ? 0 : dist < limits[1] ? 1 : 2;
  if (current === null || raw <= current) return raw;
  const limit = limits[current] ?? Infinity;
  if (dist <= limit * (1 + hysteresis)) return current;
  return raw;
}
