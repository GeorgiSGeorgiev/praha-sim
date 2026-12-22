// City events (M6 Part 6; events_calendar.yaml, packed by pack/sim_events.py into city_events.json):
// the Prague Marathon closes its Praha 1 route and a demonstration fills its square. Each street of
// the event is closed to cars, trams and buses (sim/closures.ts: cars turn round and reroute, trams
// hold and replacement buses run); people still walk there, but not on the race's own track between its
// barriers (drawn with the runners and fans by render/fx/crowd-layer.ts, which asks for the course). A crowd gathers at the venue
// (peds/gather.ts: the event's `people` people stand there, at most a few dozen drawn), and along the
// marathon route spectators stand. It lasts the curated hours (game time); then the last runners come in and
// people go (stage over), and once the barriers are down everything opens.
import { fetchJson } from '../../data/decode';
import { CLOSE_BUS, CLOSE_CAR, CLOSE_PED, CLOSE_TRAM, LEVEL, REASON } from '../closures';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';
import { COURSE_ROW, courseOf } from './course';

export interface CityEventDef {
  id: string;
  kind: 'marathon' | 'demonstration';
  name: { cs: string; en: string };
  /** Where the crowd gathers (scene x, z). */
  x: number;
  z: number;
  /** Closed streets: polylines of scene x, z pairs. */
  lines: number[][];
  /** The level of each line (closures.ts LEVEL); without it whatever lies in the band is closed. */
  levels?: number[];
  /** A race: its course from start to finish, COURSE_ROW numbers per point (course.ts) … */
  course?: (number | null)[];
  /** … and its stretches of one level: level, first point, the point after its last. */
  runs?: [number, number, number][];
  /** How long the closures last (h; curated, may be an estimate). */
  hours: number;
  /** People drawn at the venue and along the route (a few dozen; the real crowd is far larger). */
  people: number;
}

export interface CityEventsFile {
  version: 2;
  events: CityEventDef[];
}

/** Half-width of a closed street (m). */
const STREET_HW_M = 9;
const BOARD_EVERY = 10;
/** The street is this near a point of the course (m). */
const ROAD_M = 12;
/** People keep off the race between its barriers: half its width (m). */
const RACE_HW_M = 3;
/** After its end the streets stay shut this long (agent s): the last runners, the barriers, the crowd. */
const CLEAR_S = 75;

interface Running {
  def: CityEventDef;
  until: number;
  /** Agent time everything opens again, once it is over. */
  open: number;
  closures: number[];
  row: SimEvent;
}

export class CityEventSystem implements SimSystem {
  readonly name = 'cityEvents';
  private defs: CityEventDef[] = [];
  private readonly running: Running[] = [];
  started = 0;
  ended = 0;

  async init(w: SimWorld): Promise<void> {
    if (!w.data.cityEvents) return;
    try {
      this.setData(await fetchJson<CityEventsFile>(w.data.cityEvents));
    } catch (err) {
      console.warn('city events not loaded', err);
    }
  }

  setData(f: CityEventsFile): void {
    this.defs = f.version === 2 ? f.events : [];
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'cityEvent') return;
    const on = this.running.find((r) => r.def.id === cmd.id);
    if (cmd.end) {
      if (on) this.finish(w, on);
      return;
    }
    if (on && on.open === Infinity) return;
    if (on) this.stop(w, on);
    const def = this.defs.find((d) => d.id === cmd.id);
    if (!def) return;
    const closures: number[] = [];
    const shut = (line: number[], modes: number, hw: number, level: number): void => {
      if (line.length >= 2)
        closures.push(w.closures.add(this.reason(def), modes, line, hw, w.calls.now, level));
    };
    const race = def.course ? runsOf(def.course, def.runs ?? []) : [];
    const all = def.lines
      .map((line, k): [number[], number] => [line, def.levels?.[k] ?? LEVEL.any])
      .concat(race);
    for (const [line, level] of all) shut(line, CLOSE_CAR | CLOSE_TRAM | CLOSE_BUS, STREET_HW_M, level);
    if (def.kind === 'marathon')
      for (const [line, level] of race.length ? race : all) shut(line, CLOSE_PED, RACE_HW_M, level);
    const id = w.events.newId();
    const row: SimEvent = {
      id,
      kind: def.kind === 'marathon' ? EVENT.marathon : EVENT.demonstration,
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
    };
    this.running.push({
      def,
      until: w.time + (cmd.durationS ?? def.hours * 3600) * 1000,
      open: Infinity,
      closures,
      row,
    });
    this.started++;
    this.board(w, this.running[this.running.length - 1]!);
  }

  /** The course of running event `id` for the drawing (course.ts), or null. */
  course(w: SimWorld, id: number): (number | null)[][] | null {
    const r = this.running.find((q) => q.row.id === id);
    if (r?.def.course) return [r.def.course];
    return r
      ? courseOf(r.def.lines, w.nearestRoad && ((x, z, out) => w.nearestRoad!(x, z, ROAD_M, out)))
      : null;
  }

  private reason(def: CityEventDef): number {
    return def.kind === 'marathon' ? REASON.marathon : REASON.demonstration;
  }

  tick(w: SimWorld): void {
    for (let k = this.running.length - 1; k >= 0; k--) {
      const r = this.running[k]!;
      if (r.open === Infinity && w.time >= r.until) this.finish(w, r);
      if (w.calls.now >= r.open) this.stop(w, r);
      else if (w.tick % BOARD_EVERY === 0) this.board(w, r);
    }
  }

  /** It is over: nobody new comes, and the streets open once they are clear. */
  private finish(w: SimWorld, r: Running): void {
    if (r.open !== Infinity) return;
    r.open = w.calls.now + CLEAR_S;
    r.until = Math.min(r.until, w.time);
    r.row.stage = STAGE.over;
    r.row.people = 0;
    this.board(w, r);
  }

  private stop(w: SimWorld, r: Running): void {
    for (const id of r.closures) w.closures.remove(id);
    w.events.remove(r.row.id);
    this.running.splice(this.running.indexOf(r), 1);
    this.ended++;
  }

  /** Items: seconds left, then the route's points the spectators stand at (x, z pairs, up to 6). */
  private board(w: SimWorld, r: Running): void {
    const row = r.row;
    row.age = Math.max(0, Math.round((r.until - w.time) / 1000));
    row.items.length = 0;
    row.items.push(row.age);
    const lines = r.def.lines;
    for (let k = 0; k < Math.min(6, lines.length); k++) {
      const line = lines[Math.floor((k * lines.length) / Math.min(6, lines.length))]!;
      const m = (line.length >> 2) << 1;
      row.items.push(line[m]!, line[m + 1]!);
    }
    w.events.set(row);
  }

  stats(): Record<string, number> {
    return { defs: this.defs.length, running: this.running.length, started: this.started, ended: this.ended };
  }

  query(): unknown {
    return {
      defs: this.defs.map((d) => ({ id: d.id, kind: d.kind, lines: d.lines.length, hours: d.hours })),
      running: this.running.map((r) => ({ id: r.def.id, closures: r.closures.length, event: r.row.id })),
    };
  }
}

/** The course as closed lines (x, z pairs), one per stretch of a level; each reaches to the next one. */
function runsOf(
  course: readonly (number | null)[],
  runs: readonly (readonly [number, number, number])[],
): [number[], number][] {
  const n = course.length / COURSE_ROW;
  return runs.map(([level, a, b]) => {
    const line: number[] = [];
    for (let k = a; k < Math.min(b + 1, n); k++)
      line.push(course[k * COURSE_ROW]!, course[k * COURSE_ROW + 1]!);
    return [line, level];
  });
}
