// The smooth simulation window (ARCHITECTURE §7.3b, docs/m4-plan.md "LOD window"):
//   visible = the camera's ground footprint ∩ the agent draw distance around the camera;
//   buffer  = the footprint grown 50 % (at least BUFFER_MIN m) ∩ the draw distance + BUFFER_REACH;
//   outside = everything else (macro flows only).
// Systems spawn only in the buffer outside the view (or at natural sources) and despawn only outside
// both. The footprint is convex (a projected frustum over a height range), so the tests are cross
// products.
import type { SimView } from './protocol';

export const ZONE_VISIBLE = 0;
export const ZONE_BUFFER = 1;
export const ZONE_OUTSIDE = 2;

const BUFFER_GROW = 1.5;
const BUFFER_MIN = 150;
/**
 * The buffer ends this share of the draw distance, and at least 250 m, beyond it. It reached half as far
 * again until 2026-12-23: most of the simulated cars were then past the drawn distance, over the budget,
 * and none of them could be seen before the camera had moved 500 m.
 */
const BUFFER_REACH = 0.25;
export const bufferRadius = (draw: number): number => draw + Math.max(250, draw * BUFFER_REACH);
const MAX_CORNERS = 8;
/** Guard band (m) around the view in which nothing is spawned or removed without a fade. */
export const GUARD_M = 20;
/** Agents are dropped only this far beyond the buffer, so ones on its edge do not flicker in and out. */
const HYSTERESIS_M = 50;
/** So much round whom the camera follows (m) counts as seen: they are not taken away on its way to them. */
const KEEP_M = 60;
/** The camera stands when the window has not changed for so many ticks. */
const CALM_TICKS = 10;

/** A convex polygon of up to MAX_CORNERS corners with its winding and edge lengths. */
class Poly {
  readonly p = new Float64Array(2 * MAX_CORNERS);
  readonly len = new Float64Array(MAX_CORNERS);
  n = 0;
  sign = 1;

  set(src: ArrayLike<number>): boolean {
    const n = Math.min(MAX_CORNERS, src.length >> 1);
    if (n < 3) return false;
    this.n = n;
    for (let i = 0; i < 2 * n; i++) this.p[i] = src[i]!;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      area += this.p[2 * i]! * this.p[2 * j + 1]! - this.p[2 * j]! * this.p[2 * i + 1]!;
      this.len[i] = Math.hypot(this.p[2 * j]! - this.p[2 * i]!, this.p[2 * j + 1]! - this.p[2 * i + 1]!) || 1;
    }
    this.sign = area >= 0 ? 1 : -1; // either winding
    return true;
  }

  /** Inside, or within `margin` metres outside an edge. */
  contains(x: number, z: number, margin: number): boolean {
    const p = this.p;
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const ax = p[2 * i]!;
      const az = p[2 * i + 1]!;
      const j = i + 1 === n ? 0 : i + 1;
      const c = (p[2 * j]! - ax) * (z - az) - (p[2 * j + 1]! - az) * (x - ax);
      if (c * this.sign < -margin * this.len[i]!) return false;
    }
    return true;
  }
}

export class LodWindow {
  /** The view footprint, its grown buffer and the predicted footprint a moment ahead. */
  private readonly view = new Poly();
  private readonly grown = new Poly();
  private readonly ahead = new Poly();
  private readonly tmp = new Float64Array(2 * MAX_CORNERS);
  camX = 0;
  camZ = 0;
  camY = 0;
  aheadX = 0;
  aheadZ = 0;
  draw = 0;
  private draw2 = 0;
  private buffer2 = 0;
  private reach2 = 0;
  private far2 = 0;
  private farR = 0;
  /** False until the first view arrives: no agents are spawned before that. */
  ready = false;
  /** Bounding box of the buffer (cheap reject): minX, minZ, maxX, maxZ. */
  readonly bbox = new Float64Array(4);

  /** Bumped whenever the window changes (a camera standing still sends the same window at 10 Hz). */
  rev = 0;
  private readonly sig = new Float64Array(4 * MAX_CORNERS + 8);

  /** Signature slot k takes x; true if it differed. */
  private put(k: number, x: number): boolean {
    // (a corner the view does not have is NaN, which equals nothing: every view counted as a new one)
    if (Object.is(this.sig[k], x)) return false;
    this.sig[k] = x;
    return true;
  }

  /** True if the view differs from the last one set (updates the signature). */
  private changed(v: SimView): boolean {
    const ahead = v.ahead ?? v.poly;
    const m = 2 * MAX_CORNERS;
    let diff = false;
    for (let i = 0; i < m; i++) diff = this.put(i, v.poly[i] ?? NaN) || diff;
    for (let i = 0; i < m; i++) diff = this.put(m + i, ahead[i] ?? NaN) || diff;
    diff = this.put(2 * m, v.camX) || diff;
    diff = this.put(2 * m + 1, v.camZ) || diff;
    diff = this.put(2 * m + 2, v.aheadX ?? v.camX) || diff;
    diff = this.put(2 * m + 3, v.aheadZ ?? v.camZ) || diff;
    diff = this.put(2 * m + 4, v.draw) || diff;
    diff = this.put(2 * m + 6, v.keep?.[0] ?? NaN) || diff;
    diff = this.put(2 * m + 7, v.keep?.[1] ?? NaN) || diff;
    return this.put(2 * m + 5, v.camY) || diff;
  }

  private keepX = NaN;
  private keepZ = NaN;

  /** Beside the one whom the camera follows (never, while it follows nobody). */
  private kept(x: number, z: number, reach = KEEP_M): boolean {
    const dx = x - this.keepX;
    const dz = z - this.keepZ;
    return dx * dx + dz * dz < reach * reach;
  }

  /** Ticks since the window last changed (core.ts counts them). */
  calm = 0;
  private calmRev = -1;

  endTick(): void {
    this.calm = this.rev === this.calmRev ? this.calm + 1 : 0;
    this.calmRev = this.rev;
  }

  /** The camera stands: what is hidden is seen soon only if it moves into the view itself, past the guard band. */
  get still(): boolean {
    return this.calm >= CALM_TICKS;
  }

  set(v: SimView): void {
    if (this.changed(v)) this.rev++;
    if (!this.view.set(v.poly)) return;
    if (!v.ahead || !this.ahead.set(v.ahead)) this.ahead.set(v.poly);
    this.keepX = v.keep?.[0] ?? NaN;
    this.keepZ = v.keep?.[1] ?? NaN;
    this.camX = v.camX;
    this.camZ = v.camZ;
    this.camY = v.camY;
    this.aheadX = v.aheadX ?? v.camX;
    this.aheadZ = v.aheadZ ?? v.camZ;
    this.draw = v.draw;
    this.draw2 = v.draw * v.draw;
    this.buffer2 = bufferRadius(v.draw) ** 2;
    this.reach2 = (v.draw + GUARD_M) ** 2;
    this.farR = bufferRadius(v.draw) + HYSTERESIS_M;
    this.far2 = this.farR ** 2;
    // grow about the centroid by 50 %, and push every corner at least BUFFER_MIN further out
    const q = this.view.p;
    const n = this.view.n;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += q[2 * i]! / n;
      cz += q[2 * i + 1]! / n;
    }
    this.bbox[0] = this.bbox[1] = Infinity;
    this.bbox[2] = this.bbox[3] = -Infinity;
    for (let i = 0; i < n; i++) {
      const dx = q[2 * i]! - cx;
      const dz = q[2 * i + 1]! - cz;
      const len = Math.hypot(dx, dz) || 1;
      const grow = Math.max(BUFFER_GROW, 1 + BUFFER_MIN / len);
      const bx = cx + dx * grow;
      const bz = cz + dz * grow;
      this.tmp[2 * i] = bx;
      this.tmp[2 * i + 1] = bz;
      this.bbox[0] = Math.min(this.bbox[0]!, bx);
      this.bbox[1] = Math.min(this.bbox[1]!, bz);
      this.bbox[2] = Math.max(this.bbox[2]!, bx);
      this.bbox[3] = Math.max(this.bbox[3]!, bz);
    }
    // nothing lies in the buffer beyond its radius: a view to the horizon has a footprint 10 km long,
    // and all its streets were looked through for spawns
    const r = bufferRadius(v.draw);
    this.bbox[0] = Math.max(this.bbox[0]!, v.camX - r);
    this.bbox[1] = Math.max(this.bbox[1]!, v.camZ - r);
    this.bbox[2] = Math.min(this.bbox[2]!, v.camX + r);
    this.bbox[3] = Math.min(this.bbox[3]!, v.camZ + r);
    this.grown.set(this.tmp.subarray(0, 2 * n));
    this.ready = true;
  }

  /** ZONE_VISIBLE, ZONE_BUFFER or ZONE_OUTSIDE for a ground point. */
  zone(x: number, z: number): number {
    const zone = this.zoneOf(x, z);
    return zone === ZONE_OUTSIDE && this.ready && this.kept(x, z) ? ZONE_BUFFER : zone;
  }

  private zoneOf(x: number, z: number): number {
    if (!this.ready) return ZONE_OUTSIDE;
    const dx = x - this.camX;
    const dz = z - this.camZ;
    const d2 = dx * dx + dz * dz;
    if (d2 <= this.draw2 && this.view.contains(x, z, 0)) return ZONE_VISIBLE;
    if (d2 > this.buffer2) return ZONE_OUTSIDE;
    if (x < this.bbox[0]! || z < this.bbox[1]! || x > this.bbox[2]! || z > this.bbox[3]!) return ZONE_OUTSIDE;
    return this.grown.contains(x, z, 0) ? ZONE_BUFFER : ZONE_OUTSIDE;
  }

  /**
   * In the buffer and clear of both the view and the view predicted a moment ahead (the renderer
   * shows a spawn only after the window message, a tick and a frame; a fast pan or zoom covers tens
   * of metres meanwhile), with a guard band: the only places where agents may appear or be removed
   * without a fade.
   */
  hidden(x: number, z: number): boolean {
    return this.zone(x, z) === ZONE_BUFFER && !this.near(x, z);
  }

  /** Within the guard band round the view, or round the view predicted a moment ahead. */
  private near(x: number, z: number): boolean {
    if (this.kept(x, z)) return true;
    let dx = x - this.camX;
    let dz = z - this.camZ;
    if (dx * dx + dz * dz <= this.reach2 && this.view.contains(x, z, GUARD_M)) return true;
    dx = x - this.aheadX;
    dz = z - this.aheadZ;
    return dx * dx + dz * dz <= this.reach2 && this.ahead.contains(x, z, GUARD_M);
  }

  /** In the window and not hidden: in view, in the guard band or in the view predicted a moment ahead. */
  shown(x: number, z: number): boolean {
    const zone = this.zone(x, z);
    return zone === ZONE_VISIBLE || (zone === ZONE_BUFFER && this.near(x, z));
  }

  /** The window for tools (`simQuery('window')`): camera, draw distance, view and buffer corners. */
  debug(): unknown {
    const r = (v: number) => Math.round(v);
    const pts = (q: Poly) => Array.from(q.p.subarray(0, 2 * q.n), r);
    return {
      cam: [r(this.camX), r(this.camZ), r(this.camY)],
      draw: this.draw,
      view: pts(this.view),
      grown: pts(this.grown),
    };
  }

  /**
   * (x, z) lies `inset` metres or more inside the part of the view where nothing may appear unfaded
   * (the view grown by the guard band, within reach of the camera; a convex region). A polyline with
   * every vertex inside it, by an inset over any lane offset, has no hidden point (traffic window).
   */
  shownWithin(x: number, z: number, inset: number): boolean {
    if (!this.ready) return false;
    const dx = x - this.camX;
    const dz = z - this.camZ;
    const r = this.draw + GUARD_M - inset;
    return r > 0 && dx * dx + dz * dz <= r * r && this.view.contains(x, z, GUARD_M - inset);
  }

  /**
   * Every point within `reach` metres of (x, z) is farOutside (and outside the buffer): a cheap test
   * for a whole train from its front point (transit place()).
   */
  allFarFrom(x: number, z: number, reach: number): boolean {
    if (!this.ready) return true;
    const dx = x - this.camX;
    const dz = z - this.camZ;
    const r = this.farR + reach;
    if (this.kept(x, z, KEEP_M + reach)) return false;
    return dx * dx + dz * dz > r * r;
  }

  /** How far allFarFrom's circle has come (m) since `was` (x, z, radius) was noted; notes it anew. */
  grownSince(was: Float64Array): number {
    const d = Math.hypot(this.camX - was[0]!, this.camZ - was[1]!) + Math.max(0, this.farR - was[2]!);
    was[0] = this.camX;
    was[1] = this.camZ;
    was[2] = this.farR;
    return d;
  }

  /** Well outside the buffer (by HYSTERESIS_M): where agents that entered the buffer are dropped. */
  farOutside(x: number, z: number): boolean {
    if (!this.ready) return true;
    if (this.kept(x, z)) return false;
    const dx = x - this.camX;
    const dz = z - this.camZ;
    if (dx * dx + dz * dz > this.far2) return true;
    return !this.grown.contains(x, z, HYSTERESIS_M);
  }
}
