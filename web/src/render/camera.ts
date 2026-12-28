// Camera rig: MapControls with bounds, a minimum height above the loaded terrain, keyboard control
// (only while the canvas has focus) and fly-to (instant when reduced motion is on).
import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { CamState } from '../core/url-state';

const DEG = Math.PI / 180;
const MIN_DISTANCE = 30;
const MAX_DISTANCE = 6000;
const MIN_CLEARANCE = 12; // metres above terrain
const BOUNDS_MARGIN = 300;
/** Near plane (m): this close at street level; moves out once the eye is above every roof but the TV tower. */
const NEAR_M = 2;
const NEAR_FAR_M = 20;
const NEAR_HELD_M = 0.6;
const ROOFS_M = 110;
/** As flat as the view gets by hand (rad from straight up). */
const MOST_POLAR = 86 * DEG;
/** The ground may be grasped this many times as far as what is looked at. */
const GRASP = 14;
/** The camera is given back over this long (s). */
const SOFT_S = 2.5;

export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

interface Flight {
  from: { target: THREE.Vector3; pos: THREE.Vector3 };
  to: { target: THREE.Vector3; pos: THREE.Vector3 };
  t: number;
  start: number; // performance.now() at take-off: the flight is wall-clock timed, not frame-counted
  dur: number;
  /** Counts take-offs (see CameraRig.lastFlight). */
  seq: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: MapControls;
  reducedMotion = false;
  private readonly keys = new Set<string>();
  private flight: Flight | null = null;
  /** The latest fly-to, kept after it lands (see lastFlight). */
  private last: Flight | null = null;
  private flightSeq = 0;
  /** Dev street view (window.__praha.eye): the camera at eye height, clamps off until the user moves. */
  private eyeMode = false;
  held = false;
  /** Tells who holds the camera that somebody else takes it. */
  private taken: (() => void) | null = null;
  /** What is left of the motion after `release` (m/s). */
  private readonly drift = new THREE.Vector3();
  private clearance = MIN_CLEARANCE;
  /** 0 – 1 since it was given back. */
  private soft = 1;
  /** Nearer and lower than usual until the user moves (see `close`). */
  private near = false;
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  private readonly spherical = new THREE.Spherical();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly bounds: Bounds,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly fallbackGround: number,
  ) {
    this.camera = new THREE.PerspectiveCamera(50, 1, NEAR_M, 40000);
    this.controls = new MapControls(this.camera, canvas);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.screenSpacePanning = false;
    c.minDistance = MIN_DISTANCE;
    c.maxDistance = MAX_DISTANCE;
    c.maxPolarAngle = MOST_POLAR;
    c.zoomToCursor = true;
    c.addEventListener('start', () => {
      this.leaveEye();
      this.near = false;
    });
    canvas.addEventListener('pointerdown', this.onGrasp, true);
    canvas.addEventListener('pointermove', this.onDrag, true);
    canvas.addEventListener('keydown', this.onKey);
    canvas.addEventListener('keyup', this.onKeyUp);
    canvas.addEventListener('blur', () => this.keys.clear());
  }

  /** How far along the view the ground under the pointer is, against what is looked at; Infinity: the sky. */
  private grasp(e: PointerEvent): number {
    const r = this.canvas.getBoundingClientRect();
    const c = this.camera;
    const at = this.tmp.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5).unproject(c); // prettier-ignore
    const down = -at.sub(c.position).normalize().y;
    const high = c.position.y - this.controls.target.y;
    if (down <= 1e-3 || high <= 0) return Infinity;
    return high / down / Math.max(1, c.position.distanceTo(this.controls.target));
  }

  /**
   * Whoever takes hold of the sky turns the view. (To pull the ground the controls look for the point under the pointer;
   * over the horizon there is none, and the camera flew off across the city: user 2026-12-28.)
   */
  private readonly onGrasp = (e: PointerEvent): void => {
    if (this.held) return;
    this.turns = this.grasp(e) > GRASP;
    const c = this.controls;
    c.mouseButtons.LEFT = this.turns ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    c.touches.ONE = this.turns ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN;
  };
  private turns = false;
  private readonly onDrag = (e: PointerEvent): void => {
    if (this.held || this.turns || !(e.buttons & 1) || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (this.grasp(e) > GRASP) e.stopImmediatePropagation();
  };

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.controls.enableDamping = !on;
  }

  private ground(x: number, z: number): number {
    const h = this.groundAt(x, z);
    return Number.isFinite(h) ? h : this.fallbackGround;
  }

  /** Place the camera looking at (x, z) on the ground from `distance` with heading/pitch in degrees. */
  look(x: number, z: number, distance: number, heading: number, pitch: number, animate = false): void {
    this.letGo();
    this.near = false;
    const target = new THREE.Vector3(x, this.ground(x, z), z);
    const p = pitch * DEG;
    const h = heading * DEG;
    // view direction (compass heading h: 0 = north = -z, 90 = east = +x); camera sits behind the target
    const dir = new THREE.Vector3(Math.sin(h) * Math.cos(p), -Math.sin(p), -Math.cos(h) * Math.cos(p));
    const pos = target.clone().addScaledVector(dir, -distance);
    this.moveTo(target, pos, animate);
  }

  /**
   * Dev street view: the eye `eyeH` m above `base` (default: the ground) at (x, z), looking along compass `heading` and
   * `pitch` degrees down. The minimum distance and the 12 m clearance are off until the user moves the
   * camera, which hands back an ordinary view (tests/e2e/tools/street.mjs).
   */
  eye(x: number, z: number, eyeH: number, heading: number, pitch: number, base?: number): void {
    this.letGo();
    const p = pitch * DEG;
    const h = heading * DEG;
    const pos = new THREE.Vector3(x, (base ?? this.ground(x, z)) + eyeH, z);
    const dir = new THREE.Vector3(Math.sin(h) * Math.cos(p), -Math.sin(p), -Math.cos(h) * Math.cos(p));
    this.flight = null;
    this.eyeMode = true;
    this.camera.position.copy(pos);
    this.controls.target.copy(pos).addScaledVector(dir, 50);
    this.camera.lookAt(this.controls.target);
  }

  private leaveEye(): void {
    if (!this.eyeMode) return;
    this.eyeMode = false;
    const s = this.state();
    this.look(this.controls.target.x, this.controls.target.z, 120, s.heading, 30);
  }

  /** Goes to `pos` and looks at `at`, nearer and lower than usual (the view of a film camera), and stays until moved. */
  close(pos: readonly [number, number, number], at: readonly [number, number, number], animate = true): void {
    this.letGo();
    this.eyeMode = false;
    const [p, t] = [new THREE.Vector3(...pos), new THREE.Vector3(...at)];
    this.near = true;
    this.controls.minDistance = Math.min(MIN_DISTANCE, p.distanceTo(t));
    this.clearance = Math.min(MIN_CLEARANCE, Math.max(1, p.y - this.ground(p.x, p.z) - 0.1));
    this.moveTo(t, p, animate);
  }

  /** Apply a URL bookmark (camera position + heading + pitch). */
  fromState(s: CamState): void {
    this.letGo();
    const p = Math.max(s.pitch, 5) * DEG;
    const h = s.heading * DEG;
    const dir = new THREE.Vector3(Math.sin(h) * Math.cos(p), -Math.sin(p), -Math.cos(h) * Math.cos(p));
    const pos = new THREE.Vector3(s.x, s.y, s.z);
    const g = this.ground(s.x, s.z);
    const dist = Math.max((s.y - g) / Math.sin(p), MIN_DISTANCE);
    this.moveTo(pos.clone().addScaledVector(dir, dist), pos, false);
  }

  state(): CamState {
    const c = this.camera.position;
    const d = this.tmp.subVectors(this.controls.target, c).normalize();
    const heading = (Math.atan2(d.x, -d.z) / DEG + 360) % 360;
    const pitch = -Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) / DEG;
    return { x: c.x, y: c.y, z: c.z, heading, pitch };
  }

  private moveTo(target: THREE.Vector3, pos: THREE.Vector3, animate: boolean): void {
    if (!animate || this.reducedMotion) {
      this.flight = null;
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.controls.update();
      return;
    }
    this.flight = {
      from: { target: this.controls.target.clone(), pos: this.camera.position.clone() },
      to: { target, pos },
      t: 0,
      start: performance.now(),
      dur: 1.4,
      seq: ++this.flightSeq,
    };
    this.last = this.flight;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    this.leaveEye();
    this.near = false;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const handled = [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'w',
      'a',
      's',
      'd',
      'q',
      'e',
      'r',
      'f',
      '+',
      '=',
      '-',
      'PageUp',
      'PageDown',
    ];
    if (handled.includes(k)) {
      this.keys.add(k);
      e.preventDefault();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    this.keys.delete(k);
  };

  private applyKeys(dt: number): void {
    if (!this.keys.size) return;
    const c = this.controls;
    const offset = this.tmp.subVectors(this.camera.position, c.target);
    const dist = offset.length();
    const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
    // pan on the ground plane, speed proportional to distance
    const fwd = this.tmp2.set(-offset.x, 0, -offset.z).normalize();
    const speed = dist * 0.9 * dt;
    const ahead = (has('ArrowUp', 'w') ? 1 : 0) - (has('ArrowDown', 's') ? 1 : 0);
    const right = (has('ArrowRight', 'd') ? 1 : 0) - (has('ArrowLeft', 'a') ? 1 : 0);
    const px = ahead * fwd.x - right * fwd.z;
    const pz = ahead * fwd.z + right * fwd.x;
    if (px || pz) {
      const l = Math.hypot(px, pz);
      c.target.x += (px / l) * speed;
      c.target.z += (pz / l) * speed;
      this.camera.position.x += (px / l) * speed;
      this.camera.position.z += (pz / l) * speed;
    }
    // rotate (Q/E), tilt (R/F), zoom (+/-, PageUp/PageDown)
    this.spherical.setFromVector3(offset);
    if (has('q')) this.spherical.theta += 1.2 * dt;
    if (has('e')) this.spherical.theta -= 1.2 * dt;
    if (has('r')) this.spherical.phi -= 0.8 * dt;
    if (has('f')) this.spherical.phi += 0.8 * dt;
    if (has('+', '=', 'PageUp')) this.spherical.radius *= 1 - 1.5 * dt;
    if (has('-', 'PageDown')) this.spherical.radius *= 1 + 1.5 * dt;
    this.spherical.phi = THREE.MathUtils.clamp(this.spherical.phi, 0.05, c.maxPolarAngle);
    this.spherical.radius = THREE.MathUtils.clamp(this.spherical.radius, MIN_DISTANCE, MAX_DISTANCE);
    offset.setFromSpherical(this.spherical);
    this.camera.position.copy(c.target).add(offset);
  }

  /** True while a fly-to animation runs. */
  get flying(): boolean {
    return this.flight !== null;
  }

  /**
   * The latest fly-to, also after it has landed. The flight is wall-clock timed, so a frame stall
   * longer than it (SwiftShader on CI) lands it inside the first frame: a caller that only watched
   * for a flight in progress would never see it (CI pan test: 45–56 agents shown unfaded after such a jump).
   * Compare `seq` to see every take-off.
   */
  lastFlight(): Readonly<Flight> | null {
    return this.last;
  }

  /**
   * Something else moves the camera from now on (render/follow, flyovers): where it is and looks now. `taken`: called
   * when another one takes it, or a view is asked for (search, a button); it then lets go.
   */
  hold(taken: () => void): { x: number; y: number; z: number; tx: number; ty: number; tz: number } {
    this.letGo();
    this.taken = taken;
    this.held = true;
    this.eyeMode = false;
    this.flight = null;
    this.keys.clear();
    this.controls.enabled = false;
    const { position: p } = this.camera;
    const { target: t } = this.controls;
    return { x: p.x, y: p.y, z: p.z, tx: t.x, ty: t.y, tz: t.z };
  }

  private letGo(): void {
    const f = this.taken;
    this.taken = null;
    if (this.held) f?.();
  }

  /** The camera at `pos` looking at `at`, while it is held. */
  place(pos: readonly [number, number, number], at: readonly [number, number, number]): void {
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.controls.target.set(at[0], at[1], at[2]);
    this.camera.lookAt(this.controls.target);
  }

  /** Back into the user's hand, from right here: nearer and lower than usual if need be, then easing out of it. */
  release(vx = 0, vz = 0): void {
    if (!this.held) return;
    this.taken = null;
    this.drift.set(vx, 0, vz);
    this.held = false;
    this.controls.enabled = true;
    const { position: p } = this.camera;
    // (somebody may look up: the view comes down from there, not at once)
    const far = p.distanceTo(this.controls.target);
    this.controls.maxPolarAngle = Math.max(
      MOST_POLAR,
      Math.acos((p.y - this.controls.target.y) / far) + 1e-3,
    );
    this.soft = 0;
    this.controls.minDistance = Math.min(MIN_DISTANCE, p.distanceTo(this.controls.target));
    this.clearance = Math.min(MIN_CLEARANCE, Math.max(1, p.y - this.ground(p.x, p.z)));
    this.controls.update();
  }

  /** How near and how low the camera may be grows back to the usual after `release`. */
  private widen(dt: number): void {
    const c = this.controls;
    // it runs out softly
    if (this.drift.lengthSq() > 1e-4) {
      if (this.flight) this.drift.set(0, 0, 0);
      this.camera.position.addScaledVector(this.drift, dt);
      c.target.addScaledVector(this.drift, dt);
      this.drift.multiplyScalar(Math.exp(-4 * dt));
    }
    this.soft = Math.min(1, this.soft + dt / SOFT_S);
    if (c.maxPolarAngle > MOST_POLAR)
      c.maxPolarAngle = Math.max(MOST_POLAR, c.maxPolarAngle - 0.5 * this.soft * dt);
    if (this.near) return;
    if (c.minDistance < MIN_DISTANCE)
      c.minDistance = Math.min(MIN_DISTANCE, c.minDistance + 9 * this.soft * dt);
    if (this.clearance < MIN_CLEARANCE)
      this.clearance = Math.min(MIN_CLEARANCE, this.clearance + 4 * this.soft * dt);
  }

  update(dt: number): void {
    if (this.eyeMode || this.held) return;
    this.widen(dt);
    const c = this.controls;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min((performance.now() - f.start) / 1000 / f.dur, 1);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      c.target.lerpVectors(f.from.target, f.to.target, e);
      this.camera.position.lerpVectors(f.from.pos, f.to.pos, e);
      // arc up mid-flight so long jumps don't skim the roofs
      this.camera.position.y +=
        Math.sin(Math.PI * e) * Math.min(f.from.pos.distanceTo(f.to.pos) * 0.25, 1500);
      if (f.t >= 1) this.flight = null;
    } else {
      this.applyKeys(dt);
    }
    c.update();
    // bounds: keep the target over the area (+ margin), keep the target on the ground
    const b = this.bounds;
    const tx = THREE.MathUtils.clamp(c.target.x, b.minX - BOUNDS_MARGIN, b.maxX + BOUNDS_MARGIN);
    const tz = THREE.MathUtils.clamp(c.target.z, b.minZ - BOUNDS_MARGIN, b.maxZ + BOUNDS_MARGIN);
    const dx = tx - c.target.x;
    const dz = tz - c.target.z;
    const gy = this.ground(tx, tz);
    const dy = this.flight || this.near ? 0 : (gy - c.target.y) * 0.25 * this.soft ** 3;
    if (dx || dz || dy) {
      c.target.x += dx;
      c.target.z += dz;
      c.target.y += dy;
      this.camera.position.x += dx;
      this.camera.position.z += dz;
      this.camera.position.y += dy;
    }
    const floor = this.ground(this.camera.position.x, this.camera.position.z) + this.clearance;
    if (this.camera.position.y < floor) this.camera.position.y = floor;
  }

  /**
   * From high up nothing is close, so the near plane moves out: depth gets up to ten times finer, and windows
   * a few centimetres in front of a far wall stop fighting with it. `falling`: rain or snow round the eye.
   */
  nearPlane(falling: boolean): void {
    const c = this.camera;
    const above = c.position.y - this.ground(c.position.x, c.position.z) - ROOFS_M;
    // (held close to somebody, it may stand right beside a wall)
    const least = this.held || this.clearance < MIN_CLEARANCE ? NEAR_HELD_M : NEAR_M;
    const near = falling ? least : THREE.MathUtils.clamp(0.08 * above, least, NEAR_FAR_M);
    if (Math.abs(near - c.near) < 0.02 * c.near) return;
    c.near = near;
    c.updateProjectionMatrix();
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onGrasp, true);
    this.canvas.removeEventListener('pointermove', this.onDrag, true);
    this.canvas.removeEventListener('keydown', this.onKey);
    this.canvas.removeEventListener('keyup', this.onKeyUp);
    this.controls.dispose();
  }
}
