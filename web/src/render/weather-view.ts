// The weather on screen: follows core/weather.ts and passes it to the light, the surfaces, the trees, the
// falling rain and snow, and lightning. The day of the year the leaves are at also eases, so a new season
// or date grows and drops the leaves in a few seconds instead of swapping them.
import type * as THREE from 'three';
import type { TierName } from '../core/tier';
import { WeatherNow } from '../core/weather';
import type { Air, Stores, WeatherChoice } from '../core/weather-climate';
import { Bolt } from './fx/bolt';
import { Precipitation } from './fx/precipitation';
import { dayOfYear } from './light-state';
import { shared } from './materials';
import type { Environment } from './sky';
import { blowTrees, setTreeDay } from './tiles/tree-look';
import { SKY_WEATHER } from './weather-config';
import { setGroundYear, setSurface } from './weather-look';

const YEAR = 365;
/** Real seconds in which the leaves cover 63 % of a jump in the date. */
const LEAF_S = 1.1;
/** Where a bolt ends (m Bpv): about the level of the river, so that the houses hide its foot. */
const GROUND_M = 185;
/** A step of the leaves (days) that changes a tree's shadow: the shadow maps are drawn again. */
const SHADOW_DAYS = 2;

export class WeatherView {
  readonly now = new WeatherNow();
  reducedMotion = false;
  /** The simulation is told (agents/sim-client.ts), at most once a second while the weather moves. */
  tell: ((sky: Air & Stores) => void) | null = null;
  private told = 0;
  private unsent = true;
  private readonly fall: Precipitation;
  private day = NaN;
  private shadowDay = NaN;
  /** Lightning: seconds to the next flash, age of the current one. */
  private wait = 4;
  private age = 9;
  private readonly bolt: Bolt;

  constructor(
    scene: THREE.Scene,
    tier: TierName,
    private readonly env: Environment,
    choice: WeatherChoice,
    epochMs: number,
  ) {
    this.fall = new Precipitation(scene, tier);
    this.bolt = new Bolt(scene);
    this.now.choice = choice;
    this.now.jump(epochMs);
    env.weather = this.now;
    this.surfaces();
    this.leaves(epochMs, Infinity);
  }

  objects(): THREE.Object3D[] {
    return [...this.fall.objects(), this.bolt.mesh];
  }

  get choice(): WeatherChoice {
    return this.now.choice;
  }

  set choice(c: WeatherChoice) {
    this.now.choice = c;
  }

  /** At once, behind a picture that melts away (the end of a flight through the year). */
  jump(epochMs: number): void {
    this.now.jump(epochMs);
    this.surfaces();
    this.leaves(epochMs, Infinity);
    this.unsent = true;
  }

  private surfaces(): void {
    shared.uSnow.value = setSurface(this.now, this.now.rain, this.now.cloud);
  }

  private leaves(epochMs: number, dt: number): void {
    const aim = dayOfYear(epochMs);
    if (Math.abs(aim - this.day) < 1e-4) return;
    // the short way round the year
    let d = dt === Infinity ? 0 : (aim - this.day) % YEAR;
    if (d > YEAR / 2) d -= YEAR;
    if (d < -YEAR / 2) d += YEAR;
    // (the clock's own steps are under this; more is a jump of the date, eased)
    const eased = Math.abs(d) >= 0.02;
    this.day = !eased ? aim : (this.day + d * (1 - Math.exp(-dt / LEAF_S)) + YEAR) % YEAR;
    setTreeDay(this.day);
    setGroundYear(this.day);
    if (!(Math.abs(this.day - this.shadowDay) < SHADOW_DAYS) || (this.easing && !eased)) {
      this.shadowDay = this.day;
      this.env.invalidateShadows();
    }
    this.easing = eased;
  }

  /** The leaves still follow a jump of the date. */
  private easing = false;

  private lightning(dt: number, cam: THREE.PerspectiveCamera): number {
    if (this.now.thunder < 0.15 || this.reducedMotion) return 0;
    this.age += dt;
    this.wait -= dt * this.now.thunder;
    if (this.wait <= 0) {
      this.age = 0;
      this.bolt.strike(cam, GROUND_M, Math.random);
      const to = this.bolt.at.clone().sub(cam.position).normalize();
      this.env.sky.look.strike.set(to.x, to.y, to.z, 0);
      this.wait = SKY_WEATHER.flashEvery * (0.35 - Math.log(1 - 0.95 * Math.random()));
    }
    // one bright flash and a weaker second one, under three a second at any time
    const a = this.age;
    return a < 0.5 ? Math.exp(-a * 14) + 0.5 * Math.exp(-((a - 0.24) ** 2) * 900) : 0;
  }

  /**
   * Every frame. True when the light has to be set again. `wall`: seconds since the last frame, also when they
   * are many: the change of weather takes as long on a slow computer as on a fast one.
   */
  update(epochMs: number, dt: number, wall: number, cam: THREE.PerspectiveCamera, px: number): boolean {
    this.now.step(epochMs, wall);
    this.surfaces();
    this.leaves(epochMs, wall);
    this.told -= wall;
    if (this.told <= 0 && this.tell && (this.now.moving || this.unsent)) {
      this.told = 1;
      this.unsent = this.now.moving; // (the last value goes out once it stands still)
      this.tell(this.now.sky());
    }
    blowTrees(this.now.wind, dt, this.reducedMotion);
    this.fall.update(this.now, dt, cam, px, this.reducedMotion);
    const was = this.env.flash;
    this.env.flash = this.lightning(dt, cam);
    this.bolt.show(this.env.flash, cam, px);
    return this.now.moving || was > 0 || this.env.flash > 0;
  }

  dispose(): void {
    this.fall.dispose();
    this.bolt.dispose();
  }
}
