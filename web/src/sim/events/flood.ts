// The flood (M6 Part 5): the user sets the Vltava's discharge at Chuchle (a slider, 0–6000 m³/s) and
// can deploy the flood barriers. The model is precomputed in the pipeline (flood.bin: which cells, roads
// and walkways go under water at which discharge, with and without barriers); this system holds the
// state in `w.flood` for the others to map (traffic closes flooded links, people's walkways shut), and
// shows the flood on the event board: its discharge, the barriers' progress and what is closed.
// Mobile barriers take about 40 h to build in full (2013; flood_protection.yaml, estimate), counted in
// game time; they protect only once complete.
import { fetchBinary } from '../../data/decode';
import { decodeFlood, NEVER_Q, type FloodData } from '../data/flood';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';
import { FloodMetro } from './flood-metro';

/** Full deployment of the mobile barriers (game s): 40 h, as in June 2013 (estimate). */
const DEPLOY_S = 40 * 3600;
/** Discharges are applied in steps of this (m³/s): a slider drag does not remap every tick. */
const Q_STEP = 10;
const BOARD_EVERY = 10;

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
  roadsClosed = 0;
  walksClosed = 0;

  async init(w: SimWorld): Promise<void> {
    if (!w.data.flood) return;
    try {
      this.setData(w, decodeFlood(await fetchBinary(w.data.flood)));
    } catch (err) {
      console.warn('flood data not loaded', err);
    }
  }

  setData(w: SimWorld, d: FloodData): void {
    this.d = d;
    const f = w.flood;
    f.roadQ = d.roadQ;
    f.roadQBar = d.roadQBar;
    f.walkQ = d.walkQ;
    f.walkQBar = d.walkQBar;
    f.rev++;
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'flood') return;
    const f = w.flood;
    if (cmd.q !== undefined) {
      const q = Math.max(0, Math.min(6000, Math.round(cmd.q / Q_STEP) * Q_STEP));
      if (q !== f.q) {
        f.q = this.q = q;
        f.rev++;
      }
    }
    if (cmd.barriers === 'up') this.setProgress(w, 1);
    else if (cmd.barriers === 'deploy') this.rate = 1 / (cmd.deployS ?? DEPLOY_S);
    else if (cmd.barriers === 'remove') this.rate = -1 / (cmd.deployS ?? DEPLOY_S / 2);
    this.count(w);
    this.board(w);
  }

  tick(w: SimWorld): void {
    this.metro.tick(w, this.d);
    const dtGame = Number.isNaN(this.lastTime) ? 0 : (w.time - this.lastTime) / 1000;
    this.lastTime = w.time;
    if (this.rate !== 0 && dtGame > 0) {
      const p = Math.max(0, Math.min(1, this.progress + this.rate * dtGame));
      if (p === 0 || p === 1) this.rate = 0;
      this.setProgress(w, p);
    }
    if (this.row && w.tick % BOARD_EVERY === 0) this.board(w);
  }

  private setProgress(w: SimWorld, p: number): void {
    this.progress = p;
    const up = p >= 1;
    if (up !== w.flood.barriers) {
      w.flood.barriers = up;
      w.flood.rev++;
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
    if (f.q <= 0 && this.progress <= 0 && this.rate === 0) {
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
    );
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
    };
  }

  query(w: SimWorld): unknown {
    const d = this.d;
    return {
      loaded: !!d,
      q: w.flood.q,
      barriers: w.flood.barriers,
      progress: this.progress,
      roadsClosed: this.roadsClosed,
      walksClosed: this.walksClosed,
      metro: this.metro.names(w),
      steps: d ? Array.from(d.q) : [],
      cells: d ? d.index.length : 0,
      neverQ: NEVER_Q,
    };
  }
}
