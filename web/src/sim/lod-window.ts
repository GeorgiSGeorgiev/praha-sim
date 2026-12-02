// The smooth simulation window (ARCHITECTURE §7.3b, docs/m4-plan.md "LOD window"):
//   visible = the camera's ground footprint ∩ the agent draw distance around the camera;
//   buffer  = the footprint grown 50 % (at least BUFFER_MIN m) ∩ 1.5 × the draw distance;
//   outside = everything else (macro flows only).
// Systems spawn only in the buffer outside the view (or at natural sources) and despawn only outside
// both. The footprint is convex (a projected frustum), so the tests are cross products.
import type { SimView } from './protocol';

export const ZONE_VISIBLE = 0;
export const ZONE_BUFFER = 1;
export const ZONE_OUTSIDE = 2;

const BUFFER_GROW = 1.5;
const BUFFER_MIN = 150;

export class LodWindow {
  /** Footprint corners (x, z) × 4, and the grown buffer quad. */
  readonly quad = new Float64Array(8);
  readonly buffer = new Float64Array(8);
  camX = 0;
  camZ = 0;
  camY = 0;
  draw = 0;
  /** False until the first view arrives: no agents are spawned before that. */
  ready = false;
  /** Bounding box of the buffer (cheap reject): minX, minZ, maxX, maxZ. */
  readonly bbox = new Float64Array(4);
  private sign = 1;

  set(v: SimView): void {
    for (let i = 0; i < 8; i++) this.quad[i] = v.quad[i] ?? 0;
    this.camX = v.camX;
    this.camZ = v.camZ;
    this.camY = v.camY;
    this.draw = v.draw;
    // grow about the centroid by 50 %, and push every corner at least BUFFER_MIN further out
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < 4; i++) {
      cx += this.quad[2 * i]! / 4;
      cz += this.quad[2 * i + 1]! / 4;
    }
    this.bbox[0] = this.bbox[1] = Infinity;
    this.bbox[2] = this.bbox[3] = -Infinity;
    for (let i = 0; i < 4; i++) {
      const dx = this.quad[2 * i]! - cx;
      const dz = this.quad[2 * i + 1]! - cz;
      const len = Math.hypot(dx, dz) || 1;
      const grow = Math.max(BUFFER_GROW, 1 + BUFFER_MIN / len);
      const bx = cx + dx * grow;
      const bz = cz + dz * grow;
      this.buffer[2 * i] = bx;
      this.buffer[2 * i + 1] = bz;
      this.bbox[0] = Math.min(this.bbox[0]!, bx);
      this.bbox[1] = Math.min(this.bbox[1]!, bz);
      this.bbox[2] = Math.max(this.bbox[2]!, bx);
      this.bbox[3] = Math.max(this.bbox[3]!, bz);
    }
    // corner order may be either winding
    const q = this.quad;
    this.sign = (q[2]! - q[0]!) * (q[5]! - q[1]!) - (q[3]! - q[1]!) * (q[4]! - q[0]!) >= 0 ? 1 : -1;
    this.ready = true;
  }

  private inQuad(p: Float64Array, x: number, z: number): boolean {
    for (let i = 0; i < 4; i++) {
      const ax = p[2 * i]!;
      const az = p[2 * i + 1]!;
      const j = (i + 1) & 3;
      const c = (p[2 * j]! - ax) * (z - az) - (p[2 * j + 1]! - az) * (x - ax);
      if (c * this.sign < 0) return false;
    }
    return true;
  }

  /** ZONE_VISIBLE, ZONE_BUFFER or ZONE_OUTSIDE for a ground point. */
  zone(x: number, z: number): number {
    if (!this.ready) return ZONE_OUTSIDE;
    const d = Math.hypot(x - this.camX, z - this.camZ);
    if (d <= this.draw && this.inQuad(this.quad, x, z)) return ZONE_VISIBLE;
    if (d > this.draw * BUFFER_GROW) return ZONE_OUTSIDE;
    if (x < this.bbox[0]! || z < this.bbox[1]! || x > this.bbox[2]! || z > this.bbox[3]!) return ZONE_OUTSIDE;
    return this.inQuad(this.buffer, x, z) ? ZONE_BUFFER : ZONE_OUTSIDE;
  }
}
