// Protests, marches, parades, other gatherings and film sets (M9 parts 13 and 14; core/street-events.ts). A click on the
// protest button starts another one each time, somewhere else, never where a market stands or where
// something else goes on; yearly events begin by themselves on their day. The streets they need are shut: a
// square until the crowd has gone, the way of a march in stretches ahead of its front, and each opens again
// behind its last row. The people are only drawn (render/street); walkers of the simulation keep off them.
import { inCordon } from '../../core/cordon';
import { apart, APART_M } from '../../core/event-ground';
import { fairAt, heldOn, settle, type Fair, type FairsFile, type FairState } from '../../core/fairs';
import {
  COURSE_STEP_M,
  columnLength,
  courseLength,
  type CityNow,
  marchTime,
  missing,
  rowAt,
  rowsOf,
  streetEvents,
  type StreetEventDef,
  type StreetEventsFile,
} from '../../core/street-events';
import { pragueParts } from '../../core/clock';
import { firstTalk, takeStart } from '../../core/film-take';
import { seasonOfMonth } from '../../core/season';
import type { Rng } from '../../core/rng';
import { fetchJson } from '../../data/decode';
import { isSignalKind, isUnitKind } from '../kinds';
import { CLOSE_ALL, CLOSE_BUS, CLOSE_CAR, CLOSE_PED, CLOSE_TRAM, LEVEL, REASON } from '../closures';
import { EVENT, FLAG_DRAPE, FLAG_PARKED, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';
import { Chase, isRoadVehicle, Script } from './chase';
import { RiverScript } from './river-run';
import { AutoShoots } from './shoots';

const TRAFFIC = CLOSE_CAR | CLOSE_TRAM | CLOSE_BUS;
const EVERY = 10;
const CALENDAR_EVERY = 50;
const STREET_HW_M = 8;
/** After its end the streets stay shut this long (agent s): people go, barriers are cleared. */
const CLEAR_S = 60;
/** People come when no vehicle stands on their ground any more, and a column halts before one: at most so long (s). */
const PATIENCE_S = 150;
/** One started by hand waits this long for them (s), and a set that makes room for it is gone after so long. */
const HURRY_S = 120;
/** The ways into a film set are shut this far before its barriers (m). */
const CORDON_HW_M = 1.5;
/** The talk before the slate goes on for so long after an ambulance has passed (s). */
const PAUSE_S = 2;
const ROOM_S = 6;
const BEFORE_M = 24;
const CAR_M = 3.4;
/** A march shuts the street this far ahead of its front, in stretches of so many points. */
const AHEAD_M = 260;
const PIECE = 14;
const COLUMN_HW_M = 2.8;
const MARCH_HW_M = 6;
const GAME_S = 60;
const DAY_MS = 86_400_000;

interface Piece {
  /** Metres along the way. */
  from: number;
  to: number;
  line: number[];
  level: number;
  /** Closure ids, 0 while open: the traffic's and the walkers'. */
  cars: number;
  people: number;
  done: boolean;
}

export interface Running {
  def: StreetEventDef;
  /** Agent seconds since it began. */
  t: number;
  /** It is over at this many (Infinity: at `until`, by the clock). */
  last: number;
  until: number;
  /** Agent time everything opens again, once it is over. */
  open: number;
  closures: number[];
  pieces: Piece[];
  row: SimEvent;
  chase: Chase | null;
  /** Seconds it has waited for vehicles on its ground. */
  waited: number;
  halt: boolean;
  /** Started by hand from the menu: ready soon, goes on until it is stopped. */
  manual: boolean;
  /** The chase is to run once more. */
  again?: boolean;
}

export class GatheringSystem implements SimSystem {
  readonly name = 'gatherings';
  private defs: StreetEventDef[] = [];
  private fairs: Fair[] = [];
  readonly running: Running[] = [];
  private rng: Rng | null = null;
  /** Lately started ones of a pool, the newest last. */
  private readonly recent: string[] = [];
  /** Yearly ones begun already: id and day. */
  private readonly begun = new Set<string>();
  private readonly st: FairState = { stands: false, open: false, since: 0, left: 0 };
  private readonly city: CityNow = { time: 0, fog: 0, snowCm: 0, umbrellas: 0 };
  private owner = 0;
  private clock = 0;
  /** The shoots that begin by themselves. */
  private readonly auto = new AutoShoots();
  /** Asked for by hand, while another one still packs up on its ground. */
  private queued: StreetEventDef | null = null;
  started = 0;
  ended = 0;
  refused = 0;

  async init(w: SimWorld, owner: number): Promise<void> {
    this.owner = owner;
    this.rng = w.rng.fork('gatherings');
    try {
      if (w.data.cityEvents) this.setData(await fetchJson<StreetEventsFile>(w.data.cityEvents));
      if (!w.data.fairs) return;
      this.fairs = (await fetchJson<FairsFile>(w.data.fairs)).fairs;
      settle(this.fairs);
    } catch (err) {
      console.warn('street events not loaded', err);
    }
  }

  setData(f: StreetEventsFile, fairs: Fair[] = []): void {
    this.defs = streetEvents(f);
    this.fairs = fairs;
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t === 'shoots') this.auto.on = cmd.on;
    if (cmd.t !== 'cityEvent') return;
    if (cmd.take) {
      for (const r of this.running) if (r.def.id === cmd.id) this.again(r);
      return;
    }
    if (cmd.end) {
      if (this.queued?.id === cmd.id) this.queued = null;
      for (const r of this.running) if (r.def.id === cmd.id || r.def.pool === cmd.id) this.finish(w, r);
      return;
    }
    if (cmd.manual) {
      const d = this.defs.find((q) => q.id === cmd.id);
      if (!d || this.running.some((r) => r.def === d && r.open === Infinity)) return;
      this.queued = d;
      for (const r of this.running)
        if (r.def === d || this.inTheWay(d).includes(r)) {
          this.finish(w, r);
          r.open = Math.min(r.open, w.calls.now + ROOM_S);
        }
      return;
    }
    const def = this.choose(w, cmd.id);
    if (def) this.begin(w, def, cmd.durationS);
    else if (this.defs.some((d) => d.id === cmd.id || d.pool === cmd.id || d.id.startsWith(`${cmd.id}@`)))
      this.refused++;
  }

  /** The event of that id, or one of the pool that is not on: not one of the last few, where there is room. */
  private choose(w: SimWorld, id: string): StreetEventDef | null {
    const one = this.defs.find((d) => d.id === id);
    if (one) return this.on(one) || this.inTheWay(one).length ? null : one;
    const all = this.defs.filter((d) => (d.pool === id || d.id.startsWith(`${id}@`)) && this.may(w, d));
    if (!all.length) return null;
    // the rare ones, when their weather is there at last
    const rare = all.filter((d) => d.needs?.weather);
    const from = rare.length && this.rng!.next() < 0.6 ? rare : all;
    const keep = Math.min(this.recent.length, Math.floor(from.length * 0.6));
    const late = keep ? this.recent.slice(-keep) : [];
    const fresh = from.filter((d) => !late.includes(d.id));
    return this.rng!.pick(fresh.length ? fresh : from);
  }

  private on(d: StreetEventDef): boolean {
    return this.running.some((r) => r.def === d);
  }

  private now(w: SimWorld): CityNow {
    const c = this.city;
    c.time = w.look ?? w.time;
    c.fog = w.weather.fog;
    c.snowCm = w.weather.snowCm;
    c.umbrellas = w.weather.umbrella;
    return c;
  }

  /** Whether it can be held now: its weather, no market on its ground, nothing else close by. */
  may(w: SimWorld, d: StreetEventDef): boolean {
    if (this.on(d)) return false;
    if (missing(d.needs, this.now(w)).length) return false;
    for (const id of d.clash ?? []) {
      const f = this.fairs.find((q) => q.id === id);
      if (f && fairAt(f, w.look ?? w.time, this.st, w.look !== null).stands) return false;
    }
    return !this.inTheWay(d).length;
  }

  /** Running ones whose ground this one would touch, even partly (user 2026-12-26: two shoots never overlap). */
  private inTheWay(d: StreetEventDef): Running[] {
    return this.running.filter((r) => r.def !== d && apart(d, r.def) < APART_M);
  }

  private begin(w: SimWorld, def: StreetEventDef, durationS?: number, manual = false): void {
    const now = w.calls.now;
    const walkers = def.walkers ?? 0;
    const n = def.course ? def.course.length / 4 : 0;
    const row: SimEvent = {
      id: w.events.newId(),
      kind:
        def.kind === 'protest' || def.kind === 'march'
          ? EVENT.demonstration
          : def.kind === 'film' || def.kind === 'chase'
            ? EVENT.film
            : EVENT.festival,
      x: def.x,
      z: def.z,
      stage: STAGE.onSite,
      level: 0.5,
      units: 0,
      onSite: 0,
      age: 0,
      items: [],
      people: def.people,
      names: [def.name.cs],
      def: def.id,
    };
    const r: Running = {
      def,
      t: 0,
      last: n ? marchTime(walkers, courseLength(n)) : Infinity,
      until: w.time + (durationS ?? def.hours * 3600) * 1000,
      open: Infinity,
      closures: [],
      pieces: n ? pieces(def) : [],
      row,
      chase: null,
      waited: 0,
      halt: true,
      manual,
    };
    const shut = (line: number[], modes: number, hw: number, level: number = LEVEL.any): void => {
      r.closures.push(w.closures.add(REASON.demonstration, modes, line, hw, now, level));
    };
    if (def.track) {
      r.chase = this.chaseOf(def);
      r.last = Infinity;
      // (its streets are the film's from wall to wall, the rails too: trams wait or turn back, transit/closed.ts)
      shut(def.lines[0]!, CLOSE_ALL, STREET_HW_M);
    } else for (const line of def.lines) shut(line, TRAFFIC, STREET_HW_M);
    const s = def.stage;
    if (s && def.stand?.length) {
      // walkers go round the crowd
      let deep = 0;
      let wide = 0;
      for (let k = 0; k < def.stand.length; k += 2) {
        const dx = def.stand[k]! - s[0];
        const dz = def.stand[k + 1]! - s[1];
        deep = Math.max(deep, -(dx * Math.cos(s[2]) + dz * Math.sin(s[2])));
        wide += Math.abs(-dx * Math.sin(s[2]) + dz * Math.cos(s[2]));
      }
      wide = (wide / (def.stand.length / 2)) * 1.7;
      const far = Math.max(1, deep - wide * 0.7);
      const line = [s[0], s[1], s[0] - Math.cos(s[2]) * far, s[1] - Math.sin(s[2]) * far];
      shut(line, CLOSE_PED, Math.max(3, wide));
    }
    if (def.cordon) {
      // nobody but the cast and the crew, whatever way leads in (docs/film-shoots.md 6)
      const level = def.y === undefined ? LEVEL.ground : LEVEL.bridge;
      r.closures.push(
        w.closures.addRing(REASON.demonstration, CLOSE_ALL, def.cordon, CORDON_HW_M, now, level),
      );
    } else if (def.kind === 'film' && def.ground?.length) {
      const g = def.ground;
      let rad = 0;
      for (let k = 0; k < g.length; k += 2) rad += Math.hypot(g[k]! - def.x, g[k + 1]! - def.z);
      rad = (rad / (g.length / 2)) * 0.85;
      // (on a bridge the walkers squeeze past)
      if (def.y === undefined) shut([def.x - 1, def.z, def.x + 1, def.z], CLOSE_PED, rad);
    }
    this.running.push(r);
    this.recent.push(def.id);
    if (this.recent.length > 40) this.recent.shift();
    this.started++;
    this.roll(w, r);
    this.board(w, r);
  }

  private chaseOf(def: StreetEventDef): Chase {
    const script = def.open ? new RiverScript(def.track!, def.river ?? 0) : new Script(def.track!);
    return new Chase(script, this.owner, (w) => !this.outsiders(w, def) && !this.tramComes(w, def));
  }

  /** A tram past its last stop is still on its way through. */
  private tramComes(w: SimWorld, d: StreetEventDef): boolean {
    const r = this.running.find((q) => q.def === d);
    return !!r?.closures.some((id) => (w.closures.coming.get(id) ?? -Infinity) > w.calls.now - 1);
  }

  /** People and vehicles on a film set who do not belong to it (parked cars are towed: traffic/parked-flood.ts). */
  private outsiders(w: SimWorld, d: StreetEventDef, units = false): number {
    const A = w.agents;
    let n = 0;
    for (let s = 0; s < A.count; s++) {
      const kind = A.kind[s]!;
      if (!A.owner[s] || A.owner[s] === this.owner + 1 || A.level[s] || A.high[s]) continue;
      if (A.flags[s]! & FLAG_PARKED || isSignalKind(kind) || isUnitKind(kind) !== units) continue;
      const y = A.flags[s]! & FLAG_DRAPE ? undefined : A.pos[s * 4 + 1]!;
      if (inCordon(d, A.pos[s * 4]!, A.pos[s * 4 + 2]!, y)) n++;
    }
    return n;
  }

  /** An ambulance, an engine or the police on a call come through: everybody back to the marks until they have passed. */
  private makeWay(r: Running): void {
    if (r.open === Infinity && r.def.scene?.at) r.t = takeStart(r.def, r.t) - PAUSE_S;
  }

  /** "Once more from the start": the take that runs, from the slate; a chase from its line-up. */
  private again(r: Running): void {
    if (r.open !== Infinity) return;
    if (r.chase) r.again = true;
    else if (r.t > 0) r.t = takeStart(r.def, r.t);
  }

  tick(w: SimWorld, dt: number): void {
    if (w.tick % CALENDAR_EVERY === 0) this.calendar(w);
    if (this.queued && !this.on(this.queued) && !this.inTheWay(this.queued).length) {
      this.begin(w, this.queued, undefined, true);
      this.queued = null;
    }
    for (let k = this.running.length - 1; k >= 0; k--) {
      const r = this.running[k]!;
      if (r.halt && !r.chase && r.open === Infinity) r.waited += dt;
      else {
        // (by hand: it is ready at once, the director explains already)
        if (r.manual && r.t === 0 && r.def.scene?.at) r.t = firstTalk(r.def);
        r.t += dt;
      }
      if (r.again && r.chase) {
        r.chase.end(w);
        r.chase = this.chaseOf(r.def);
        r.again = false;
      }
      r.chase?.tick(w, dt);
      if (r.open === Infinity) {
        const through = r.chase
          ? r.chase.over
          : r.last === Infinity
            ? !r.manual && w.time >= r.until
            : r.t >= r.last;
        if (through) this.finish(w, r);
      }
      if (w.calls.now >= r.open) {
        this.stop(w, r);
        continue;
      }
      if (w.tick % EVERY !== 0) continue;
      this.roll(w, r);
      if (r.t > 0 && r.def.cordon && this.outsiders(w, r.def, true)) this.makeWay(r);
      r.halt = !r.chase && r.waited < (r.manual ? HURRY_S : PATIENCE_S) && this.inTheirWay(w, r);
      this.board(w, r);
    }
  }

  /** Whether a vehicle stands or drives where the people are about to be. */
  private inTheirWay(w: SimWorld, r: Running): boolean {
    const c = r.def.course;
    if (c) {
      // the ground it forms up on, then what lies before its front
      const front = rowAt(r.t, 0, columnLength(r.def.walkers ?? 0));
      const from = r.t > 0 ? Math.floor(front / COURSE_STEP_M) : 0;
      const to = Math.min(c.length / 4 - 1, Math.ceil((front + BEFORE_M) / COURSE_STEP_M));
      return this.vehicleNear(w, c, 4, from, to, CAR_M + 1.5);
    }
    if (r.t > 0) return false;
    if (r.def.cordon) return this.outsiders(w, r.def) > 0 || this.tramComes(w, r.def);
    const s = r.def.kind === 'film' ? r.def.ground : r.def.stand;
    return !!s && this.vehicleNear(w, s, 2, 0, s.length / 2 - 1, CAR_M);
  }

  /** A vehicle of the traffic (not a parked one) within `far` metres of a point of the list. */
  private vehicleNear(
    w: SimWorld,
    p: readonly (number | null)[],
    step: number,
    from: number,
    to: number,
    far: number,
  ): boolean {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = from; k <= to; k++) {
      x0 = Math.min(x0, p[k * step]!);
      x1 = Math.max(x1, p[k * step]!);
      z0 = Math.min(z0, p[k * step + 1]!);
      z1 = Math.max(z1, p[k * step + 1]!);
    }
    const A = w.agents;
    for (let s = 0; s < A.count; s++) {
      if (!A.owner[s] || !isRoadVehicle(A.kind[s]!) || A.flags[s]! & FLAG_PARKED) continue;
      const x = A.pos[s * 4]!;
      const z = A.pos[s * 4 + 2]!;
      if (x < x0 - far || x > x1 + far || z < z0 - far || z > z1 + far) continue;
      for (let k = from; k <= to; k++)
        if (Math.hypot(p[k * step]! - x, p[k * step + 1]! - z) < far) return true;
    }
    return false;
  }

  /** Yearly events begin on their day, at their hour, once. */
  private calendar(w: SimWorld): void {
    if (!w.time) return;
    if (w.look !== null) {
      this.clock = w.time;
      return this.otherSeason(w, w.look);
    }
    // (the clock was set back: its day comes again)
    if (w.time < this.clock - 60_000) this.begun.clear();
    const next = this.auto.next(w.time - (this.clock || w.time), this.defs, this.rng!, (d) => this.may(w, d));
    if (next && !this.queued && !this.running.some((r) => r.def.pool === 'film' || r.def.pool === 'chase'))
      this.begin(w, next);
    this.clock = w.time;
    const p = pragueParts(w.time);
    const day = Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
    for (const d of this.defs) {
      if (!d.when || p.hours < d.when.hours[0] || p.hours >= d.when.hours[1]) continue;
      if (!heldOn(d.when, p.year, day)) continue;
      const key = `${d.id}:${day}`;
      if (this.begun.has(key) || this.on(d)) continue;
      // its day is its day: what is in its way ends first, and it begins when the ground is free
      const others = this.inTheWay(d);
      if (others.length) {
        for (const r of others) this.finish(w, r);
        continue;
      }
      this.begun.add(key);
      this.begin(w, d, (d.when.hours[1] - p.hours) * 3600);
    }
  }

  /**
   * Another date is shown (the flight through the year): what belongs to a day of the calendar or to a season ends when
   * that is over, and none begins; back on the clock's day it comes again.
   */
  private otherSeason(w: SimWorld, look: number): void {
    const p = pragueParts(look);
    const day = Math.floor(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
    for (const r of this.running) {
      const { when, needs } = r.def;
      if (r.manual || r.open !== Infinity) continue;
      if (when && !heldOn(when, p.year, day)) {
        for (const key of this.begun) if (key.startsWith(`${r.def.id}:`)) this.begun.delete(key);
        this.finish(w, r);
      } else if (needs?.season && needs.season !== seasonOfMonth(p.month)) this.finish(w, r);
    }
  }

  /** The way of a march: shut ahead of it, open again behind it. */
  private roll(w: SimWorld, r: Running): void {
    if (!r.pieces.length) return;
    const rows = rowsOf(r.def.walkers ?? 0);
    const col = columnLength(r.def.walkers ?? 0);
    const front = rowAt(r.t, 0, col);
    const back = rowAt(r.t, rows - 1, col);
    for (const p of r.pieces) {
      if (p.done) continue;
      if (p.to < back - 12 || r.open !== Infinity) {
        if (p.cars) w.closures.remove(p.cars);
        if (p.people) w.closures.remove(p.people);
        p.cars = p.people = 0;
        p.done = true;
        continue;
      }
      if (!p.cars && p.from < front + AHEAD_M)
        p.cars = w.closures.add(REASON.demonstration, TRAFFIC, p.line, MARCH_HW_M, w.calls.now, p.level);
      if (!p.people && p.from < front + 25)
        p.people = w.closures.add(REASON.demonstration, CLOSE_PED, p.line, COLUMN_HW_M, w.calls.now, p.level);
    }
    // the incident is where its front is
    const c = r.def.course!;
    const k = Math.min(c.length / 4 - 1, Math.max(0, Math.round((front - col / 2) / COURSE_STEP_M)));
    r.row.x = c[k * 4]!;
    r.row.z = c[k * 4 + 1]!;
  }

  private finish(w: SimWorld, r: Running): void {
    if (r.open !== Infinity) return;
    r.open = w.calls.now + CLEAR_S;
    r.until = Math.min(r.until, w.time);
    r.row.stage = STAGE.over;
    r.row.people = 0;
    this.roll(w, r);
    this.board(w, r);
  }

  private stop(w: SimWorld, r: Running): void {
    for (const id of r.closures) w.closures.remove(id);
    for (const p of r.pieces) {
      if (p.cars) w.closures.remove(p.cars);
      if (p.people) w.closures.remove(p.people);
    }
    r.chase?.end(w);
    w.events.remove(r.row.id);
    this.running.splice(this.running.indexOf(r), 1);
    this.ended++;
  }

  /** Items: seconds of the clock left, agent seconds since it began (the drawing keeps step with it). */
  private board(w: SimWorld, r: Running): void {
    const left = r.chase ? r.chase.left() * GAME_S : (r.last - r.t) * GAME_S;
    const age = r.open !== Infinity ? 0 : Number.isFinite(left) ? left : (r.until - w.time) / 1000;
    r.row.age = Math.max(0, Math.round(age));
    r.row.halt = r.halt && r.open === Infinity;
    r.row.items.length = 0;
    r.row.items.push(r.row.age, Math.round(r.t * 10) / 10);
    if (r.chase) r.row.chase = r.chase.view();
    if (r.pieces.length) r.row.march = Math.round(Math.min(1, r.t / r.last) * 1000) / 1000;
    w.events.set(r.row);
  }

  stats(): Record<string, number> {
    return {
      defs: this.defs.length,
      running: this.running.length,
      started: this.started,
      ended: this.ended,
      refused: this.refused,
    };
  }

  query(w: SimWorld): unknown {
    return {
      defs: this.defs.map((d) => ({ id: d.id, kind: d.kind, may: this.may(w, d) })),
      running: this.running.map((r) => ({
        id: r.def.id,
        event: r.row.id,
        t: r.t,
        shut: r.closures.length + r.pieces.filter((p) => p.cars).length,
        chase: r.chase?.audit() ?? null,
      })),
    };
  }
}

/** The way cut into stretches of one level. */
function pieces(d: StreetEventDef): Piece[] {
  const c = d.course!;
  const n = c.length / 4;
  const out: Piece[] = [];
  for (const [level, a, b] of d.runs ?? [[LEVEL.any, 0, n] as [number, number, number]])
    for (let i = a; i < b; i += PIECE) {
      const e = Math.min(i + PIECE, n - 1);
      const line: number[] = [];
      for (let k = i; k <= e; k++) line.push(c[k * 4]!, c[k * 4 + 1]!);
      if (line.length >= 4)
        out.push({
          from: i * COURSE_STEP_M,
          to: e * COURSE_STEP_M,
          line,
          level,
          cars: 0,
          people: 0,
          done: false,
        });
    }
  return out;
}
