// Sun shadows in two cascades that stay put while the camera zooms and do not shimmer while it pans.
//
// The near cascade (the sun's own shadow map) covers the tier's shadow extent around the view
// target; a second, zero-intensity copy of the sun carries a far cascade FAR_SCALE times wider at
// a coarser texel, so a zoomed-out view keeps its shadows instead of showing a lit patch around the
// centre. The shader (shadow-shader.ts patchShadowCascades) blends the near map into the far one over
// the near map's edge, and the far one out at its own edge.
//
// The maps are static between updates (the city does not move): each is re-rendered only when the
// view target moves a cascade-sized step, the sun has turned on, or the casters change. Every frustum
// centre is snapped to whole shadow-map texels in light space, so a re-render lands on the same texel
// grid and shadow edges do not crawl.
//
// Shadows glide with the sun (user 2026-12-25: they moved "step by step"): each cascade has two maps, one for
// where the sun was a small step ago and one for where it was last looked at, and the picture goes from the
// first to the second by as much as the sun has turned on since. Their edges lie closer together than an edge
// is soft, so the mix of the two is one edge that moves. When it has arrived, the older map is drawn anew.
import * as THREE from 'three';
import { shadowPairs } from './shadow-shader';

const FAR_SCALE = 4;
const FAR_MAX_SIZE = 2048;
// Per cascade: the turn of the sun from one map to the next (radians), and the least real time for it (ms):
// at 1× the sun turns 0.25° a second, at 16× the steps are longer.
const SUN_STEP = [0.0022, 0.0044] as const;
const SUN_MIN_MS = [120, 300] as const;
const DISTANCE = 6000; // light distance from the target along the sun direction
const DEPTH_MARGIN = 400; // m of depth range beyond 1.5 × the extent on either side (tall casters)
const BIAS_M = 1.5; // depth bias of the near cascade in metres; the far one scales with its texel
const DIRTY_MIN_MS = 300; // re-renders for changed casters (tiles swapped) come at most this often

const TURN_MOST = 0.03;
// maps farther apart than the sun is about to go (another time of day was chosen): over by the clock, in ms
const JUMP_MS = 400;

interface ShadowMap {
  light: THREE.DirectionalLight;
  centre: THREE.Vector3;
  sunDir: THREE.Vector3; // the sun it was drawn for
  stale: boolean; // casters have changed since
}

interface Cascade {
  extent: number;
  size: number;
  step: number; // metres the target may move before a re-render
  maps: [ShadowMap, ShadowMap];
  /** Which map is the newer one, the turn (radians) over which the picture goes over to it, and since when (ms). */
  latest: 0 | 1;
  turn: number;
  since: number;
  /** The two lie farther apart than the turn: the picture goes over by the clock, not with the sun. */
  jump: boolean;
  /** How much of the picture the newer one is now (0 – 1). */
  share: number;
}

const newMap = (light: THREE.DirectionalLight): ShadowMap => ({
  light,
  centre: new THREE.Vector3(NaN, 0, 0),
  sunDir: new THREE.Vector3(0, -1, 0),
  stale: true,
});

/** From then on b's matrix goes from a's map to b's own, not from the world to it (shadow-shader.ts shadowPairs). */
function pair(a: THREE.DirectionalLightShadow, b: THREE.DirectionalLightShadow): void {
  const world = new THREE.Matrix4();
  const back = new THREE.Matrix4();
  const own = [a.updateMatrices.bind(a), b.updateMatrices.bind(b)] as const;
  const join = (): void => void b.matrix.multiplyMatrices(world, back);
  a.updateMatrices = (light) => {
    own[0](light);
    back.copy(a.matrix).invert();
    join();
  };
  b.updateMatrices = (light) => {
    own[1](light);
    world.copy(b.matrix);
    join();
  };
}

export class SunShadows {
  private readonly cascades: Cascade[];
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private dirty = true;
  private lastDirtyRender = -Infinity;
  renders = 0;

  /** The lights come in the order the shader reads their maps: sun, far, and the second map of each. */
  constructor(scene: THREE.Scene, sun: THREE.DirectionalLight, size: number, extent: number) {
    // carry a shadow map only, add no light
    const dark = (name: string): THREE.DirectionalLight => {
      const l = new THREE.DirectionalLight(0x000000, 0);
      l.name = name;
      scene.add(l, l.target);
      return l;
    };
    const far = dark('sun far cascade');
    const near2 = dark('sun near cascade, second map');
    const far2 = dark('sun far cascade, second map');
    const cascade = (
      extent: number,
      size: number,
      step: number,
      a: THREE.DirectionalLight,
      b: THREE.DirectionalLight,
    ): Cascade => ({
      extent,
      size,
      step: Math.max(step, extent / 12),
      maps: [newMap(a), newMap(b)],
      latest: 0,
      turn: 0,
      since: 0,
      jump: false,
      share: 1,
    });
    this.cascades = [
      cascade(extent, size, 25, sun, near2),
      cascade(extent * FAR_SCALE, Math.min(size, FAR_MAX_SIZE), 100, far, far2),
    ];
    for (const k of this.cascades)
      for (const m of k.maps) {
        m.light.castShadow = true;
        const s = m.light.shadow;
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
    if (shadowPairs.on) for (const k of this.cascades) pair(k.maps[0].light.shadow, k.maps[1].light.shadow);
  }

  /** Total covered half-width (m): tiles nearer than this to the target cast and receive shadows. */
  get reach(): number {
    return this.cascades[1]!.extent;
  }

  /** Depth covered by the near map (m). */
  get depthRange(): number {
    const c = this.cascades[0]!.maps[0].light.shadow.camera;
    return c.far - c.near;
  }

  setSunDir(d: THREE.Vector3): void {
    this.sunDir.copy(d);
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Keep both cascades around the view target; re-renders only what moved, at most one map of each a frame. */
  follow(target: THREE.Vector3, now = performance.now()): void {
    // changed casters alone wait a little, so a burst of tile swaps costs one re-render
    if (this.dirty && now - this.lastDirtyRender >= DIRTY_MIN_MS) {
      this.lastDirtyRender = now;
      this.dirty = false;
      for (const k of this.cascades) k.maps[0].stale = k.maps[1].stale = true;
    }
    for (let i = 0; i < 2; i++) {
      const k = this.cascades[i]!;
      this.at.set(
        Math.round(target.x / k.step) * k.step,
        Math.round(target.y / k.step) * k.step,
        Math.round(target.z / k.step) * k.step,
      );
      // a set sun casts no shadow: its maps rest until it rises
      const up = this.sunDir.y > -0.02;
      const angle = up ? this.sunDir.angleTo(k.maps[k.latest].sunDir) : 0;
      let share = k.share;
      if (k.turn === 0) share = 1;
      else if (k.jump) share = Math.min((now - k.since) / JUMP_MS, 1);
      else if (up) share = Math.min(angle / k.turn, 1);
      if (Number.isNaN(k.maps[k.latest].centre.x)) {
        // the first picture
        this.draw(k, k.maps[k.latest], this.sunDir);
      } else if (share >= 1 && angle > (k.turn > 0 && !k.jump ? 0 : SUN_STEP[i]!)) {
        // arrived: the older map is drawn for the sun as it stands now, and the picture sets off towards it
        const pace = angle / Math.max(now - k.since, 1);
        k.latest = k.latest ? 0 : 1;
        k.turn = Math.max(SUN_STEP[i]!, Math.min(pace * SUN_MIN_MS[i]!, TURN_MOST));
        k.jump = angle > 1.5 * k.turn;
        k.since = now;
        share = 0;
        this.draw(k, k.maps[k.latest], this.sunDir);
      } else {
        // the one that shows more first, the other in the next frame
        const first = share >= 0.5 ? k.latest : k.latest ? 0 : 1;
        const a = k.maps[first];
        const b = k.maps[first ? 0 : 1];
        if (a.stale || !a.centre.equals(this.at)) this.draw(k, a, a.sunDir);
        else if (share > 0 && share < 1 && (b.stale || !b.centre.equals(this.at))) this.draw(k, b, b.sunDir);
      }
      k.share = share;
      k.maps[k.latest].light.shadow.intensity = share;
      k.maps[k.latest ? 0 : 1].light.shadow.intensity = 1 - share;
    }
    // the light itself turns with the sun in every frame (a map's own matrix is made when it is drawn)
    const sun = this.cascades[0]!.maps[0].light;
    if (!sun.shadow.needsUpdate) this.towards(this.sunDir, sun.target.position, sun.position);
  }

  /** The light's place for a sun direction round `centre`, into `out`; a sun near the horizon is held a little up. */
  private towards(sunDir: THREE.Vector3, centre: THREE.Vector3, out: THREE.Vector3): void {
    out.set(sunDir.x, Math.max(sunDir.y, 0.06), sunDir.z).normalize().multiplyScalar(DISTANCE).add(centre);
  }

  /** Has map m of cascade k drawn in this frame, round the target, for a sun direction. */
  private draw(k: Cascade, m: ShadowMap, sunDir: THREE.Vector3): void {
    m.centre.copy(this.at);
    m.sunDir.copy(sunDir);
    m.stale = false;
    const { x: sx, y: sy, z: sz } = this.at;
    const dir = this.c.set(sunDir.x, Math.max(sunDir.y, 0.06), sunDir.z).normalize();
    // light-space axes as three's lookAt builds them (z = towards the light, up = +y)
    this.x.set(0, 1, 0).cross(dir).normalize();
    this.y.copy(dir).cross(this.x).normalize();
    // snap the centre to whole texels on the light's x and y axes
    const texel = (2 * k.extent) / k.size;
    const u = sx * this.x.x + sy * this.x.y + sz * this.x.z;
    const v = sx * this.y.x + sy * this.y.y + sz * this.y.z;
    const du = Math.round(u / texel) * texel - u;
    const dv = Math.round(v / texel) * texel - v;
    m.light.target.position.set(
      sx + du * this.x.x + dv * this.y.x,
      sy + du * this.x.y + dv * this.y.y,
      sz + du * this.x.z + dv * this.y.z,
    );
    m.light.target.updateMatrixWorld();
    this.towards(sunDir, m.light.target.position, m.light.position);
    m.light.shadow.needsUpdate = true;
    this.renders++;
  }
}
