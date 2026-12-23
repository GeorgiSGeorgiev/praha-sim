// Sun shadows in two cascades that stay put while the camera zooms and do not shimmer while it pans.
//
// The near cascade (the sun's own shadow map) covers the tier's shadow extent around the view
// target; a second, zero-intensity copy of the sun carries a far cascade FAR_SCALE times wider at
// a coarser texel, so a zoomed-out view keeps its shadows instead of showing a lit patch around the
// centre. The shader (materials.ts patchShadowCascades) blends the near map into the far one over
// the near map's edge, and the far one out at its own edge.
//
// Both maps are static between updates (the city does not move): each is re-rendered only when the
// view target moves a cascade-sized step, the sun turns, or the casters change. Every frustum centre
// is snapped to whole shadow-map texels in light space, so a re-render lands on the same texel grid
// and shadow edges do not crawl.
import * as THREE from 'three';

const FAR_SCALE = 4;
const FAR_MAX_SIZE = 2048;
// The maps follow the sun in small steps, or its shadows would jump: per cascade the least turn (radians)
// and the least real time between two re-renders. At 1× the sun turns 0.25° a second.
const SUN_STEP = [0.0007, 0.0014] as const;
const SUN_MIN_MS = [90, 250] as const;
const DISTANCE = 6000; // light distance from the target along the sun direction
const DEPTH_MARGIN = 400; // m of depth range beyond 1.5 × the extent on either side (tall casters)
const BIAS_M = 1.5; // depth bias of the near cascade in metres; the far one scales with its texel
const DIRTY_MIN_MS = 300; // re-renders for changed casters (tiles swapped) come at most this often

const JUMP = 0.02; // a turn this large is a new time of day: at once

interface Cascade {
  light: THREE.DirectionalLight;
  extent: number;
  size: number;
  step: number; // metres the target may move before a re-render
  centre: THREE.Vector3;
  sunDir: THREE.Vector3; // the sun as last rendered
  turnedAt: number;
}

export class SunShadows {
  readonly far: THREE.DirectionalLight;
  private readonly cascades: Cascade[];
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private dirty = true;
  private lastDirtyRender = -Infinity;
  renders = 0;

  constructor(scene: THREE.Scene, sun: THREE.DirectionalLight, size: number, extent: number) {
    this.far = new THREE.DirectionalLight(0x000000, 0); // carries a shadow map only, adds no light
    this.far.name = 'sun far cascade';
    scene.add(this.far, this.far.target);
    const farSize = Math.min(size, FAR_MAX_SIZE);
    this.cascades = [
      {
        light: sun,
        extent,
        size,
        step: Math.max(25, extent / 12),
        centre: new THREE.Vector3(NaN, 0, 0),
        sunDir: new THREE.Vector3(0, -1, 0),
        turnedAt: -Infinity,
      },
      {
        light: this.far,
        extent: extent * FAR_SCALE,
        size: farSize,
        step: Math.max(100, (extent * FAR_SCALE) / 12),
        centre: new THREE.Vector3(NaN, 0, 0),
        sunDir: new THREE.Vector3(0, -1, 0),
        turnedAt: -Infinity,
      },
    ];
    for (const k of this.cascades) {
      const l = k.light;
      l.castShadow = true;
      const s = l.shadow;
      s.mapSize.set(k.size, k.size);
      s.camera.left = -k.extent;
      s.camera.right = k.extent;
      s.camera.top = k.extent;
      s.camera.bottom = -k.extent;
      // depth range just around the cascade, so the bias (in depth units) stays a few metres
      const depth = 1.5 * k.extent + DEPTH_MARGIN;
      s.camera.near = DISTANCE - depth;
      s.camera.far = DISTANCE + depth;
      const texel = (2 * k.extent) / k.size;
      const near = (2 * extent) / size;
      s.bias = -(BIAS_M * (texel / near)) / (2 * depth);
      s.normalBias = 0.6 * (texel / 0.6) ** 0.5;
      s.autoUpdate = false;
    }
  }

  /** Total covered half-width (m): tiles nearer than this to the target cast and receive shadows. */
  get reach(): number {
    return this.cascades[1]!.extent;
  }

  /** Depth covered by the near map (m). */
  get depthRange(): number {
    const c = this.cascades[0]!.light.shadow.camera;
    return c.far - c.near;
  }

  setSunDir(d: THREE.Vector3): void {
    this.sunDir.copy(d);
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Keep both cascades around the view target; re-renders only what moved. */
  follow(target: THREE.Vector3, now = performance.now()): void {
    // changed casters alone wait a little, so a burst of tile swaps costs one re-render
    const dirty = this.dirty && now - this.lastDirtyRender >= DIRTY_MIN_MS;
    if (dirty) this.lastDirtyRender = now;
    // a set sun casts no shadow: its maps rest until it rises
    const up = Math.max(this.sunDir.y, 0.06);
    const dir = this.c.set(this.sunDir.x, up, this.sunDir.z).normalize();
    // light-space axes as three's lookAt builds them (z = towards the light, up = +y)
    this.x.set(0, 1, 0).cross(dir).normalize();
    this.y.copy(dir).cross(this.x).normalize();
    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;
    for (let i = 0; i < 2; i++) {
      const k = this.cascades[i]!;
      const angle = this.sunDir.angleTo(k.sunDir);
      const turned =
        this.sunDir.y > -0.02 &&
        (angle > JUMP || (angle > SUN_STEP[i]! && now - k.turnedAt >= SUN_MIN_MS[i]!));
      const sx = Math.round(target.x / k.step) * k.step;
      const sy = Math.round(target.y / k.step) * k.step;
      const sz = Math.round(target.z / k.step) * k.step;
      const moved = sx !== k.centre.x || sy !== k.centre.y || sz !== k.centre.z;
      if (!moved && !turned && !dirty) continue;
      k.centre.set(sx, sy, sz);
      k.sunDir.copy(this.sunDir);
      k.turnedAt = now;
      // snap the centre to whole texels on the light's x and y axes
      const texel = (2 * k.extent) / k.size;
      const u = sx * this.x.x + sy * this.x.y + sz * this.x.z;
      const v = sx * this.y.x + sy * this.y.y + sz * this.y.z;
      const du = Math.round(u / texel) * texel - u;
      const dv = Math.round(v / texel) * texel - v;
      const cx = sx + du * this.x.x + dv * this.y.x;
      const cy = sy + du * this.x.y + dv * this.y.y;
      const cz = sz + du * this.x.z + dv * this.y.z;
      k.light.position.set(cx + dx * DISTANCE, cy + dy * DISTANCE, cz + dz * DISTANCE);
      k.light.target.position.set(cx, cy, cz);
      k.light.target.updateMatrixWorld();
      k.light.shadow.needsUpdate = true;
      this.renders++;
    }
    if (dirty) this.dirty = false;
  }
}
