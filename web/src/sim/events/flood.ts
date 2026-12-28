// The flood (M6 Part 5; its course over time M6b Part 5). Either the user picks a flood by its peak, which
// then runs its course in game time (flood-course.ts: warning, rise, peak, fall), or sets the Vltava's
// discharge at Chuchle by hand (0–6000 m³/s). The model is precomputed in the pipeline (flood.bin: which
// cells, roads and walkways go under water at which discharge, with and without barriers); this system
// holds the state in `w.flood` for the others to map (traffic closes flooded links, people's walkways
// shut), and shows the flood on the event board.
// The mobile barriers go up section by section (data/flood-sections.ts), about 40 h in all (2013;
// flood_protection.yaml, estimate), counted in game time. Each keeps its own streets dry once it stands;
// one the water reaches first is given up until the water has gone. In a course the crews start with
// the warning and take the sections down again, in reverse order, behind the falling water.
import type { Water } from '../region/squares';
import { fetchBinary } from '../../data/decode';
import { decodeFlood, NEVER_Q, type FloodData } from '../data/flood';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';
import { floodPanels } from '../data/flood-panels';
import { builtShare, floodSections, standing, type FloodSections } from '../data/flood-sections';
import { courseQ, COURSE_H, phaseAt, PHASE } from './flood-course';
import { FloodEvac } from './flood-evac';
import { FloodMetro } from './flood-metro';

/** Full deployment of the mobile barriers (game s): 40 h, as in June 2013 (estimate). */
const DEPLOY_S = 40 * 3600;
/** Discharges are applied in steps of this (m³/s): a slider drag does not remap every tick. */
const Q_STEP = 10;
/** ... and of a course in coarser ones: at 16× it rises by thousands in a minute. */
const COURSE_STEP = 50;
/** A course is followed in steps of this many hours at most (a skip jumps many hours at once). */
const SUB_H = 0.5;
/** Hours after the warning when the crews start. */
const CREWS_H = 2;
const BOARD_EVERY = 10;
/** A section is taken down once the discharge is this far below what reaches its streets. */
const CLEAR_F = 0.85;

export class FloodSystem implements SimSystem {
  readonly name = 'flood';
  private d: FloodData | null = null;
  private id = -1;
  /** Barrier progress 0–1, its rate (per game s; < 0 taking down) and the game time last advanced. */
  private progress = 0;
  private rate = 0;
  private lastTime = NaN;
  private row: SimEvent | null = null;
  readonly metro = new FloodMetro();
  private q = 0;
  /** The course under way: its peak (0: none), hours since the warning. */
  private peak = 0;
  private hours = 0;
  private sec: FloodSections | null = null;
  private lost = 0;
  private readonly evac = new FloodEvac();
  roadsClosed = 0;
  walksClosed = 0;

  async init(w: SimWorld): Promise<void> {
    this.water = await w.source.water();
    if (this.water) Object.assign(w.flood, this.water);
    // (as with fires: a part of the city reads it when the water rises)
    else await this.load(w);
  }

  /** What closes the streets held; the flood's own file has it for the whole area. */
  private water: Water | null = null;
  private loading: Promise<void> | null = null;
  private load(w: SimWorld): Promise<void> {
    return (this.loading ??= this.read(w));
  }

  before(w: SimWorld, cmd: MainToSim): Promise<void> | void {
    if (this.d) return;
    if (cmd.t === 'flood' || (cmd.t === 'random' && cmd.perDay > 0)) return this.load(w);
  }

  /** The streets that come lie behind barriers of their own. */
  regrow(w: SimWorld): () => void {
    return () => w.flood.unmap();
  }

  private async read(w: SimWorld): Promise<void> {
    if (!w.data.flood) return;
    try {
      const none = new Uint16Array(0);
      const d = decodeFlood(await fetchBinary(w.data.flood));
      // (the numbers of the streets in the whole area say nothing here)
      if (this.water) d.roadQ = d.roadQBar = d.walkQ = d.walkQBar = none;
      this.setData(w, d);
    } catch (err) {
      console.warn('flood data not loaded', err);
    }
  }

  setData(w: SimWorld, d: FloodData): void {
    this.d = d;
    const f = w.flood;
    if (!this.water) {
      f.roadQ = d.roadQ;
      f.roadQBar = d.roadQBar;
      f.walkQ = d.walkQ;
      f.walkQBar = d.walkQBar;
    }
    f.sections = this.sec = floodSections(d);
    f.panels = floodPanels(d, this.sec);
    f.shares = new Float32Array(this.sec.n);
    f.rev++;
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'flood') return;
    const f = w.flood;
    if (cmd.course !== undefined) this.startCourse(w, Math.max(0, Math.min(6000, cmd.course)));
    if (cmd.q !== undefined) {
      // the slider takes over from a course where it is
      if (this.peak) this.endCourse(w);
      this.setQ(w, Math.max(0, Math.min(6000, Math.round(cmd.q / Q_STEP) * Q_STEP)));
    }
    if (cmd.barriers === 'up') {
      // at once, wherever the water is
      if (this.sec) f.up = 2 ** this.sec.n - 1;
      this.lost = 0;
      f.rev++;
      this.setProgress(w, 1);
    } else if (cmd.barriers === 'deploy') this.rate = 1 / (cmd.deployS ?? DEPLOY_S);
    else if (cmd.barriers === 'remove') this.rate = -1 / (cmd.deployS ?? DEPLOY_S / 2);
    this.count(w);
    this.board(w);
  }

  private startCourse(w: SimWorld, peak: number): void {
    this.endCourse(w);
    this.setQ(w, 0);
    this.setProgress(w, 0);
    this.rate = 0;
    if (!peak || !this.d) return;
    this.peak = peak;
    this.hours = 0;
    this.evac.plan(w, this.d, peak);
  }

  private endCourse(w: SimWorld): void {
    this.peak = 0;
    this.hours = 0;
    this.evac.clear(w);
  }

  private setQ(w: SimWorld, q: number): void {
    const f = w.flood;
    if (q === f.q) return;
    f.q = this.q = q;
    f.rev++;
    this.sections(w);
  }

  tick(w: SimWorld): void {
    let dt = Number.isNaN(this.lastTime) ? 0 : (w.time - this.lastTime) / 1000;
    this.lastTime = w.time;
    // (the clock set back: nothing runs backwards)
    if (dt < 0) dt = 0;
    if (this.peak) {
      const end = this.hours + dt / 3600;
      while (this.peak && this.hours < end - 1e-9) {
        const h = Math.min(SUB_H, end - this.hours);
        this.hours += h;
        this.follow(w);
        this.build(w, h * 3600);
      }
    } else this.build(w, dt);
    this.metro.tick(w, this.d);
    if (this.row && w.tick % BOARD_EVERY === 0) {
      this.count(w);
      this.board(w);
    }
  }

  /** The course at its present hour: the discharge, the crews, the people leaving. */
  private follow(w: SimWorld): void {
    if (this.hours >= COURSE_H) {
      this.endCourse(w);
      this.setQ(w, 0);
      this.rate = 0;
      this.setProgress(w, 0);
      return;
    }
    const phase = phaseAt(this.hours);
    const q = courseQ(this.peak, this.hours);
    this.setQ(w, phase === PHASE.peak ? q : Math.round(q / COURSE_STEP) * COURSE_STEP);
    this.evac.tick(w, this.hours);
    if (phase < PHASE.falling) {
      this.rate = this.hours >= CREWS_H && this.progress < 1 ? 1 / DEPLOY_S : 0;
      return;
    }
    // falling: the last section standing comes down once the water is well clear of what it protects
    const S = this.sec;
    if (!S || this.progress <= 0) {
      this.rate = 0;
      return;
    }
    let k = S.n - 1;
    while (k > 0 && S.from[k]! >= this.progress) k--;
    this.rate = w.flood.q < S.need[k]! * CLEAR_F ? -1 / (DEPLOY_S / 2) : 0;
  }

  /** The crews' work over dt game seconds. */
  private build(w: SimWorld, dt: number): void {
    if (this.rate === 0 || dt <= 0) return;
    const p = Math.max(0, Math.min(1, this.progress + this.rate * dt));
    if (p === 0 || p === 1) this.rate = 0;
    this.setProgress(w, p);
  }

  private setProgress(w: SimWorld, p: number): void {
    this.progress = p;
    this.sections(w);
  }

  /** Which sections stand, which the water beat, and where the crews are. */
  private sections(w: SimWorld): void {
    const S = this.sec;
    const f = w.flood;
    if (!S || !S.n) {
      const up = this.progress >= 1;
      if (up !== f.barriers) {
        f.barriers = up;
        f.rev++;
        this.count(w);
      }
      return;
    }
    for (let k = 0; k < S.n; k++) {
      const bit = 1 << k;
      if (f.q < S.need[k]!) this.lost &= ~bit;
      else if (!(f.up & bit)) this.lost |= bit;
    }
    const up = standing(S, this.progress, this.lost);
    f.barriers = up === 2 ** S.n - 1;
    for (let k = 0; k < S.n; k++) {
      // (a section the water beat keeps the panels it had)
      const built = up & (1 << k) ? 1 : builtShare(S, k, this.progress);
      const now = this.lost & (1 << k) ? Math.min(f.shares[k]!, built) : built;
      if (now === f.shares[k]) continue;
      f.shares[k] = now;
      f.panelRev++;
    }
    f.working =
      this.rate === 0
        ? []
        : [...Array(S.n).keys()].filter((k) => this.progress >= S.from[k]! && this.progress < S.to[k]!);
    if (up !== f.up) {
      f.up = up;
      f.rev++;
      this.count(w);
    }
  }

  /** Roads and walkways under water now. */
  private count(w: SimWorld): void {
    const f = w.flood;
    let r = 0;
    let p = 0;
    if (f.roadQ) for (let e = 0; e < f.roadQ.length; e++) if (f.roadClosed(e)) r++;
    if (f.walkQ) for (let e = 0; e < f.walkQ.length; e++) if (f.walkClosed(e)) p++;
    this.roadsClosed = r;
    this.walksClosed = p;
  }

  /** The flood's row on the event board: while there is water or barriers. */
  private board(w: SimWorld): void {
    const f = w.flood;
    if (f.q <= 0 && this.progress <= 0 && this.rate === 0 && !this.peak) {
      if (this.row) w.events.remove(this.row.id);
      this.row = null;
      return;
    }
    if (!this.row) {
      this.id = w.events.newId();
      const d = this.d;
      this.row = {
        id: this.id,
        kind: EVENT.flood,
        x: d ? d.chainX[d.chainX.length >> 1]! : 0,
        z: d ? d.chainZ[d.chainZ.length >> 1]! : 0,
        stage: STAGE.reported,
        level: 0,
        units: 0,
        onSite: 0,
        age: 0,
        items: [],
      };
    }
    const r = this.row;
    r.level = Math.round((f.q / 6000) * 100) / 100;
    r.stage = this.roadsClosed + this.walksClosed > 0 ? STAGE.onSite : STAGE.reported;
    r.names = this.metro.names(w);
    r.items.length = 0;
    r.items.push(
      f.q,
      Math.round(this.progress * 100) / 100,
      f.barriers ? 1 : 0,
      this.roadsClosed,
      this.walksClosed,
      this.metro.closed.length,
      f.up,
      this.lost,
      this.sec?.n ?? 0,
      this.peak,
      Math.round(this.hours * 10) / 10,
      this.peak ? phaseAt(this.hours) : 0,
      f.metroOff ? 1 : 0,
    );
    if (this.evac.people) {
      r.people = this.evac.people;
      r.evacuated = this.evac.out;
    } else {
      delete r.people;
      delete r.evacuated;
    }
    w.events.set(r);
  }

  stats(): Record<string, number> {
    return {
      q: this.q,
      loaded: this.d ? 1 : 0,
      roadsClosed: this.roadsClosed,
      walksClosed: this.walksClosed,
      barrierProgress: this.progress,
      metroClosed: this.metro.closed.length,
      metroBuses: this.metro.buses,
      evacuated: this.evac.out,
    };
  }

  query(w: SimWorld): unknown {
    const d = this.d;
    return {
      // (ready for a flood: a part of the city knows its own streets and reads the rest when the water rises)
      loaded: !!(d || this.water),
      q: w.flood.q,
      barriers: w.flood.barriers,
      progress: this.progress,
      up: w.flood.up,
      lost: this.lost,
      sections: this.sec ? Array.from(this.sec.need) : [],
      working: this.sec ? w.flood.working.map((k) => [this.sec!.x[k], this.sec!.z[k]]) : [],
      peak: this.peak,
      hours: this.hours,
      phase: this.peak ? phaseAt(this.hours) : 0,
      people: this.evac.people,
      evacuated: this.evac.out,
      metroOff: w.flood.metroOff,
      roadsClosed: this.roadsClosed,
      walksClosed: this.walksClosed,
      metro: this.metro.names(w),
      steps: d ? Array.from(d.q) : [],
      cells: d ? d.index.length : 0,
      neverQ: NEVER_Q,
    };
  }
}
