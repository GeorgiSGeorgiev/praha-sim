// The camera's ground footprint for the minimap and for the simulation's LOD window.
// On a flat plane the footprint is the 4 corner rays' hits. Prague is not flat: Vinohrady stands
// 60 m above the river, so a plane at the target's height misses hills just inside the near edge
// and valleys just beyond the far edge, and agents there would be spawned "outside" the view yet
// on screen. The LOD window therefore gets the frustum clipped to the slab between the lowest and
// highest terrain in view: its ground projection is the convex hull of the corner rays' hits on
// the two planes (up to 8 corners).
import * as THREE from 'three';

const CORNERS: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
/** Rays that miss the plane (above the horizon) end this far out (m), like the draw distance cap. */
const FAR_M = 8000;
const MAX_HIT_M = 12000;
/** Terrain samples per footprint side when looking for the height range. */
const SAMPLES = 6;
/** Below the lowest terrain (m), for draped agents on the lowest street. */
const LOW_MARGIN_M = 5;
/** Above the highest terrain (m): bridge decks, raised tracks, agent height. */
const HIGH_MARGIN_M = 25;

const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
const ndc = new THREE.Vector2();

/** The 4 corner rays' hits on the horizontal plane y = groundY (scene x, z). */
export function footprintOf(cam: THREE.Camera, groundY: number): [number, number][] {
  plane.constant = -groundY;
  return CORNERS.map(([x, y]) => {
    ndc.set(x, y);
    ray.setFromCamera(ndc, cam);
    if (!ray.ray.intersectPlane(plane, hit) || hit.distanceTo(cam.position) > MAX_HIT_M) {
      hit.copy(ray.ray.direction).setY(0).normalize().multiplyScalar(FAR_M).add(cam.position);
    }
    return [hit.x, hit.z];
  });
}

/** Convex hull (Andrew's monotone chain), counter-clockwise in (x, z). */
export function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0)
      lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0)
      upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * Footprint for the LOD window: the hull of the corner hits on the planes just below the lowest and
 * just above the highest terrain inside the plain footprint (sampled on a grid; NaN heights, where
 * no tile is loaded, are skipped). Called at the window rate (a few Hz), not per frame.
 */
export function simFootprint(
  cam: THREE.Camera,
  groundY: number,
  heightAt: (x: number, z: number) => number,
): [number, number][] {
  const flat = footprintOf(cam, groundY);
  let lo = groundY;
  let hi = groundY;
  const [a, b, c, d] = flat as [[number, number], [number, number], [number, number], [number, number]];
  for (let i = 0; i <= SAMPLES; i++) {
    const u = i / SAMPLES;
    for (let j = 0; j <= SAMPLES; j++) {
      const v = j / SAMPLES;
      // bilinear over the quad a-b-c-d
      const x = (1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]);
      const z = (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1]);
      const h = heightAt(x, z);
      if (Number.isNaN(h)) continue;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return convexHull([...footprintOf(cam, lo - LOW_MARGIN_M), ...footprintOf(cam, hi + HIGH_MARGIN_M)]);
}

/** The view for the worker: the footprint now and a moment ahead (see LodWindow.hidden). */
export interface SimFootprint {
  poly: [number, number][];
  ahead: [number, number][];
  aheadX: number;
  aheadZ: number;
}

/** Lead time floor and cap (s); in between it follows the frame time (slow frames show spawns later). */
const LEAD_MIN_S = 0.35;
const LEAD_MAX_S = 1.5;

/**
 * Tracks the camera's motion between window messages and extrapolates it: the camera position and
 * its target move on at their recent velocity for the lead time, and the footprint of that camera
 * is the predicted view. Pans, zooms and orbits are all covered because both points move.
 */
export class ViewPredictor {
  private readonly cam = new THREE.PerspectiveCamera();
  private readonly lastPos = new THREE.Vector3();
  private readonly lastTgt = new THREE.Vector3();
  private readonly vPos = new THREE.Vector3();
  private readonly vTgt = new THREE.Vector3();
  private readonly tgt = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private lastT = -1;

  constructor(private readonly heightAt: (x: number, z: number) => number) {}

  get(cam: THREE.PerspectiveCamera, target: THREE.Vector3, now: number, frameMs: number): SimFootprint {
    const poly = simFootprint(cam, target.y, this.heightAt);
    const dt = (now - this.lastT) / 1000;
    if (this.lastT < 0 || dt <= 0 || dt > 1) {
      this.vPos.set(0, 0, 0);
      this.vTgt.set(0, 0, 0);
    } else {
      // light smoothing: drags arrive in uneven steps
      this.vPos.lerp(this.d.subVectors(cam.position, this.lastPos).divideScalar(dt), 0.6);
      this.vTgt.lerp(this.d.subVectors(target, this.lastTgt).divideScalar(dt), 0.6);
    }
    this.lastT = now;
    this.lastPos.copy(cam.position);
    this.lastTgt.copy(target);
    if (this.vPos.lengthSq() < 0.25 && this.vTgt.lengthSq() < 0.25) {
      return { poly, ahead: poly, aheadX: cam.position.x, aheadZ: cam.position.z };
    }
    const lead = Math.min(LEAD_MAX_S, Math.max(LEAD_MIN_S, 0.15 + (2 * frameMs) / 1000));
    this.cam.copy(cam);
    this.cam.position.addScaledVector(this.vPos, lead);
    this.tgt.copy(target).addScaledVector(this.vTgt, lead);
    this.cam.lookAt(this.tgt);
    this.cam.updateMatrixWorld();
    return {
      poly,
      ahead: simFootprint(this.cam, this.tgt.y, this.heightAt),
      aheadX: this.cam.position.x,
      aheadZ: this.cam.position.z,
    };
  }
}
