// Traffic violations besides the lorry zones (M5 part 6): speeding and red-light running.
// Each new car, taxi, van or 3.5 t box truck is assessed once on its own random stream: with the
// per-trip probabilities of logistics.json (enforcement.yaml; estimates) its driver speeds (drives
// SPEEDER_V0F… over the limit for the whole trip) or runs a red light that has just turned (the
// stepper lets it through within RED_GRACE_S of the red, and on amber). The curated fixed cameras
// (logistics_sites speed_camera / red_light_camera) fine those they catch: a speed camera every
// vehicle passing it over the limit plus the tolerance, a red-light camera every red run on the links
// within CAMERA_R_M of it. No directions are mapped for the cameras, so both directions count (an
// estimate). At night a few have been drinking: they weave in their lane (place.ts), crash more often and are
// stopped by the police when noticed (enforcement.ts). Speeding also raises a vehicle's crash risk (accidents.ts, SPEED_RISK).
import { hashString, Rng } from '../../core/rng';
import type { NetworkData } from '../data/network';
import type { Site } from '../data/logistics';
import { isCarKind, KIND } from '../kinds';
import type { SimWorld } from '../world';
import { linkXZ, type Links } from './links';
import { RULE_DRUNK, RULE_RAN, RULE_RUNNER, RULE_SEEN, RULE_SPEEDER, type Vehicles } from './vehicles';

/** A speeder's v0 factor: SPEEDER_V0F + up to SPEEDER_SPAN (15–30 % over the limit; estimate). */
export const SPEEDER_V0F = 1.15;
const SPEEDER_SPAN = 0.15;
/** Speed cameras fine above the limit plus this (m/s; the 3 km/h measuring tolerance, estimate). */
const SPEED_TOL_MPS = 3 / 3.6;
/** A camera watches the links within this of it (m). */
const CAMERA_R_M = 25;
/** Sampling step along a link when the cameras are snapped (m). */
const SNAP_STEP_M = 5;
/** Violations are looked at every this many ticks. */
const SCAN_TICKS = 2;
/** Per-trip probabilities without logistics.json (enforcement.yaml values). */
const DEFAULT_SPEEDING = 0.1;
const DEFAULT_RED_RUN = 0.001;
const DEFAULT_DRUNK = 0.003;
/** They drive between these factors of the usual speed (estimate). */
const DRUNK_V0F = [0.8, 1.15] as const;

function assessed(kind: number): boolean {
  return isCarKind(kind) || kind === KIND.taxi || kind === KIND.van || kind === KIND.truck35;
}

export class Violations {
  speedingP = DEFAULT_SPEEDING;
  redRunP = DEFAULT_RED_RUN;
  /** Share of the night's trips with a driver who has been drinking. */
  drunkP = DEFAULT_DRUNK;
  /** Trips from 22 to 5 (index.ts sets it). */
  night = false;
  drunks = 0;
  speeders = 0;
  runners = 0;
  redRuns = 0;
  speedFines = 0;
  redFines = 0;
  cameraPasses = 0;
  /** Per link: the speed camera's s on it, or NaN; and whether a red-light camera watches it. */
  private camS: Float32Array;
  private redCam: Uint8Array;
  cameras = 0;
  private readonly rng = new Rng(hashString('violations'));
  private readonly pt = new Float64Array(8);

  constructor(
    private readonly net: NetworkData,
    private readonly L: Links,
  ) {
    this.camS = new Float32Array(L.n).fill(Number.NaN);
    this.redCam = new Uint8Array(L.n);
  }

  /** Probabilities and the fixed cameras from logistics.json. */
  setData(values: Record<string, number> | undefined, sites: Site[]): void {
    this.speedingP = values?.speeding ?? DEFAULT_SPEEDING;
    this.redRunP = values?.red_light_run ?? DEFAULT_RED_RUN;
    this.drunkP = values?.drink_driving_night ?? DEFAULT_DRUNK;
    this.camS.fill(Number.NaN);
    this.redCam.fill(0);
    this.cameras = 0;
    for (const s of sites) {
      if (s.type === 'speed_camera') this.snap(s.x, s.z, false);
      else if (s.type === 'red_light_camera') this.snap(s.x, s.z, true);
    }
  }

  /** Marks the links passing within CAMERA_R_M of (x, z) (setup only). */
  private snap(x: number, z: number, red: boolean): void {
    const { net, L } = this;
    const reach = CAMERA_R_M + 2000;
    let hit = false;
    for (let l = 0; l < L.n; l++) {
      const len = L.length[l]!;
      if (!(len > 0) || !L.lanes[l]) continue;
      const a = L.from[l]!;
      if (Math.abs(net.nodeX[a]! - x) > reach || Math.abs(net.nodeZ[a]! - z) > reach) continue;
      let best = Infinity;
      let bestS = 0;
      for (let s = 0; s <= len; s += SNAP_STEP_M) {
        linkXZ(net, L, l, Math.min(s, len), 0, this.pt);
        const d = Math.hypot(this.pt[0]! - x, this.pt[2]! - z);
        if (d < best) {
          best = d;
          bestS = s;
        }
      }
      if (best > CAMERA_R_M) continue;
      hit = true;
      if (red) this.redCam[l] = 1;
      else this.camS[l] = Math.min(bestS, len);
    }
    if (hit) this.cameras++;
  }

  tick(w: SimWorld, V: Vehicles, dt: number): void {
    if (w.tick % SCAN_TICKS !== 0) return;
    const L = this.L;
    const span = dt * SCAN_TICKS;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      let r = V.rule[i]!;
      if (!(r & RULE_SEEN)) {
        r |= RULE_SEEN;
        if (assessed(V.kind[i]!)) {
          if (this.rng.next() < this.speedingP) {
            r |= RULE_SPEEDER;
            V.v0f[i] = SPEEDER_V0F + this.rng.next() * SPEEDER_SPAN;
            this.speeders++;
          }
          if (this.rng.next() < this.redRunP) {
            r |= RULE_RUNNER;
            this.runners++;
          }
          if (this.night && this.rng.next() < this.drunkP) {
            r |= RULE_DRUNK;
            V.v0f[i] = DRUNK_V0F[0] + this.rng.next() * (DRUNK_V0F[1] - DRUNK_V0F[0]);
            this.drunks++;
          }
        }
      }
      const l = V.link[i]!;
      if (r & RULE_RAN) {
        // the stepper let it through a red on this link: a camera there sees it cross
        r &= ~RULE_RAN;
        this.redRuns++;
        if (this.redCam[l]) this.redFines++;
      }
      V.rule[i] = r;
      const cs = this.camS[l]!;
      if (cs === cs) {
        const s = V.s[i]!;
        const v = V.v[i]!;
        if (s >= cs && s < cs + v * span + 0.5) {
          this.cameraPasses++;
          if (v > L.speed[l]! + SPEED_TOL_MPS) this.speedFines++;
        }
      }
    }
  }

  stats(): Record<string, number> {
    return {
      drunkDrivers: this.drunks,
      speeders: this.speeders,
      redRunners: this.runners,
      redRuns: this.redRuns,
      speedFines: this.speedFines,
      redLightFines: this.redFines,
      cameraPasses: this.cameraPasses,
      cameras: this.cameras,
    };
  }
}
