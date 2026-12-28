// Flyovers (M9 part 9): the city from the air for its own sake. "Now" circles changing places in the present light,
// "long" is one flight without a cut, "year" the same with the seasons and the hours going by. The interface hides; any
// key or press ends it, and the light, season and weather of the user are back.
import { Circle, Flight, FlightPath } from '../../core/flight-path';
import { LOOP, SCENES, SIGHTS, type Scene } from '../../core/flight-route';
import { YEAR_S, yearTime, yearWeather } from '../../core/flight-year';
import { Rng } from '../../core/rng';
import type { WeatherChoice } from '../../core/weather-climate';
import type { CameraRig } from '../camera';
import type { RoofField } from './roof-field';
import type { Veil } from './veil';

export const FLYOVERS = ['now', 'long', 'year'] as const;
export type FlyoverMode = (typeof FLYOVERS)[number];
export interface FlyoverState {
  mode: FlyoverMode | null;
  /** The place shown ("now" only): a landmark's id or a place's. */
  place: string | null;
}

/** Metres a second of the long flights. */
const SPEED = 21;
const START_S = 5;
/** A place is shown this long (s), and one picture melts into the next in this time. */
const PLACE_S = 26;
const MELT_S = 3.2;
/** Reduced motion: still views, this long each, so far apart on the long way. */
const STILL_S = 11;
const STILL_M = 430;
/** The next place's houses are loaded this long before (s). */
const SOON_S = 9;

export interface FlyoverHost {
  rig: CameraRig;
  roofs: RoofField;
  ground: (x: number, z: number) => number;
  veil: Veil;
  time: () => number;
  weather: () => WeatherChoice;
  setWeather: (c: WeatherChoice) => void;
  /** Without the markers of the interface in the scene. */
  bare: (on: boolean) => void;
  /** The flight through the year is over: the whole city at once as it was at `time`. */
  home: (time: number) => void;
  /** Loads the tiles as if the camera were here too (null: no more). */
  soon: (p: readonly [number, number, number] | null) => void;
  /** The people and vehicles are wanted at the new view at once. */
  land: () => void;
}

export class Flyover {
  state: FlyoverState = { mode: null, place: null };
  reducedMotion = false;
  /** The moment the light and the seasons show (epoch ms); null: the clock's. */
  look: number | null = null;
  private readonly listeners: ((s: FlyoverState) => void)[] = [];
  private path: FlightPath | null = null;
  private flight: Flight | null = null;
  private circle: Circle | null = null;
  private next: Circle | null = null;
  private order: Scene[] = [];
  private rng = new Rng(1);
  private t = 0;
  private since = 0;
  private begun = 0;
  private chosen: WeatherChoice = 'auto';
  /** To do right after the next picture is drawn, so the veil can keep it. */
  private after: (() => void) | null = null;

  constructor(private readonly h: FlyoverHost) {}

  /** Tells `cb` now and at every change; returns how to end that. */
  onChange(cb: (s: FlyoverState) => void): () => void {
    this.listeners.push(cb);
    cb(this.state);
    return () => void this.listeners.splice(this.listeners.indexOf(cb), 1);
  }
  get on(): boolean {
    return this.state.mode !== null;
  }
  /** The camera's turning (rad/s; checks). */
  get turning(): number {
    return this.flight?.turning ?? 0;
  }

  private tell(s: FlyoverState): void {
    this.state = s;
    for (const cb of this.listeners) cb(s);
  }

  private readonly ground = (x: number, z: number): number => {
    const g = this.h.ground(x, z);
    return Number.isFinite(g) ? g : 190;
  };

  start(mode: FlyoverMode): void {
    if (this.on) this.stop();
    const { h } = this;
    const at = h.rig.hold(() => this.stop());
    this.t = this.since = 0;
    this.begun = h.time();
    this.rng = new Rng(Math.floor(this.begun / 1000));
    this.chosen = h.weather();
    this.after = () => {
      h.bare(true);
      if (mode === 'now') this.turnTo(this.pickNext());
      else {
        const path = (this.path ??= new FlightPath(LOOP, h.roofs.at, this.ground));
        path.forget();
        this.flight = new Flight(path, SIGHTS, h.roofs.at, this.ground, path.nearest(at.tx, at.tz), SPEED);
      }
      this.place();
      h.land();
    };
    this.tell({ mode, place: null });
  }

  /** Ends it: the picture melts into the same view in the user's own light. */
  stop(): void {
    if (!this.on) return;
    const { h } = this;
    // (ended before it began: nothing to melt)
    const begun = this.flight || this.circle;
    this.flight = this.circle = this.next = null;
    h.soon(null);
    if (this.look !== null) h.setWeather(this.chosen);
    h.rig.release();
    this.tell({ mode: null, place: null });
    this.after = begun
      ? () => {
          if (this.look !== null) {
            this.look = null;
            h.home(this.begun);
          }
          h.bare(false);
        }
      : null;
  }

  private pickNext(): Circle {
    if (!this.order.length) {
      this.order = [...SCENES];
      for (let k = this.order.length - 1; k > 0; k--) {
        const j = this.rng.int(0, k + 1);
        [this.order[k], this.order[j]] = [this.order[j]!, this.order[k]!];
      }
    }
    return new Circle(this.order.pop()!, this.h.roofs.at, this.ground);
  }

  private turnTo(c: Circle): void {
    // (its houses are there in full now)
    this.circle = new Circle(c.scene, this.h.roofs.at, this.ground);
    this.circle.go(0);
    this.next = null;
    this.since = 0;
    this.h.soon(null);
    if (this.on) this.tell({ mode: 'now', place: c.scene.id });
  }

  private place(): void {
    const { rig } = this.h;
    if (this.circle) return rig.place(this.circle.pos, this.circle.at);
    const f = this.flight;
    if (!f) return;
    const [x, y, z] = f.pos;
    // the point looked at is on the ground, for what is worked out around it (shadows, people, sound)
    const down = Math.tan(-Math.min(-0.06, f.pitch));
    const d = Math.min(700, Math.max(60, (y - this.ground(x, z)) / down));
    rig.place(f.pos, [x + d * Math.cos(f.yaw), y - d * down, z + d * Math.sin(f.yaw)]);
  }

  /** Every frame, before the light is set. */
  update(dt: number): void {
    const { mode } = this.state;
    this.h.veil.update(dt);
    if (!mode || this.after) return;
    const step = Math.min(dt, 0.1);
    this.t += step;
    this.since += step;
    if (mode === 'year') this.season();
    if (mode === 'now') this.circling();
    else if (this.reducedMotion) this.still();
    else {
      const u = Math.min(1, this.t / START_S);
      this.flight!.step(step, u * u * (3 - 2 * u));
      // the houses ahead are loaded early
      const s = this.flight!.s + SPEED * SOON_S;
      this.h.soon(this.path!.point(s, this.ahead));
    }
    this.place();
  }
  private readonly ahead: [number, number, number] = [0, 0, 0];

  private season(): void {
    // (still views: the time stands while one is shown)
    const s = this.reducedMotion ? this.stills * (YEAR_S / 16) : this.t;
    this.look = yearTime(this.begun, s);
    const w = yearWeather(this.look);
    if (this.h.weather() !== w) this.h.setWeather(w);
  }
  private stills = 0;

  private still(): void {
    if (this.since < STILL_S) return;
    this.since = 0;
    this.after = () => {
      this.stills++;
      const f = this.flight!;
      this.flight = new Flight(this.path!, SIGHTS, this.h.roofs.at, this.ground, f.s + STILL_M, SPEED);
      if (this.state.mode === 'year') this.season();
      this.place();
      this.h.land();
    };
  }

  private circling(): void {
    const c = this.circle!;
    if (!this.reducedMotion) c.go(Math.min(1, this.since / (PLACE_S + MELT_S)));
    if (!this.next && this.since > PLACE_S - SOON_S) {
      this.next = this.pickNext();
      this.next.go(0);
      this.h.soon(this.next.pos);
    }
    if (this.since < PLACE_S) return;
    this.after = () => {
      this.turnTo(this.next!);
      this.place();
      this.h.land();
    };
  }

  /** Right after the drawing: a cut keeps the picture that was, and melts it into the new one. */
  drawn(): void {
    const { after } = this;
    if (!after) return;
    this.after = null;
    this.h.veil.keep(MELT_S);
    after();
  }
}
