// Discovery of hidden places: a curiosity or street-art piece counts as found when the view is
// centred near it (within its reveal radius, horizontally) and the camera is close to it (zoomed
// in). Pure, so it is unit-tested; the UI calls it a few times a second.
import type { ContentRecord } from './content';

/** The camera must be at most this far (3D) from the place. */
export const ZOOM_M = 350;
export const DEFAULT_RADIUS_M = 150;

export interface View {
  target: { x: number; z: number };
  eye: { x: number; y: number; z: number };
}

export function isDiscovered(r: ContentRecord, v: View): boolean {
  const radius = r.radius ?? DEFAULT_RADIUS_M;
  const dx = v.target.x - r.x;
  const dz = v.target.z - r.z;
  if (dx * dx + dz * dz > radius * radius) return false;
  const ex = v.eye.x - r.x;
  const ey = v.eye.y - (r.y ?? v.eye.y);
  const ez = v.eye.z - r.z;
  return ex * ex + ey * ey + ez * ez <= ZOOM_M * ZOOM_M;
}

/** Hidden in-area records not yet found that the view discovers now. */
export function discover(
  hidden: readonly ContentRecord[],
  isFound: (r: ContentRecord) => boolean,
  v: View,
): ContentRecord[] {
  const out: ContentRecord[] = [];
  for (const r of hidden) if (r.inArea && !isFound(r) && isDiscovered(r, v)) out.push(r);
  return out;
}
