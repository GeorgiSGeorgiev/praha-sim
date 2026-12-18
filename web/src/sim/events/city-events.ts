// City events (M6 Part 6; events_calendar.yaml, packed by pack/sim_events.py into city_events.json):
// the Prague Marathon closes its Praha 1 route and a demonstration fills its square. Each street of
// the event is closed to cars, trams and buses (sim/closures.ts: cars turn round and reroute, trams
// hold and replacement buses run); people still walk there. A crowd gathers at the venue
// (peds/gather.ts: the event's `people` people stand there, at most a few dozen drawn), and along the
// marathon route spectators stand. It lasts the curated hours (game time), then everything opens.
import { fetchJson } from '../../data/decode';
import { CLOSE_BUS, CLOSE_CAR, CLOSE_TRAM, REASON } from '../closures';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';

export interface CityEventDef {
  id: string;
  kind: 'marathon' | 'demonstration';
  name: { cs: string; en: string };
  /** Where the crowd gathers (scene x, z). */
  x: number;
  z: number;
  /** Closed streets: polylines of scene x, z pairs. */
  lines: number[][];
  /** How long the closures last (h; curated, may be an estimate). */
  hours: number;
  /** People drawn at the venue and along the route (a few dozen; the real crowd is far larger). */
  people: number;
}

export interface CityEventsFile {
  version: 1;
  events: CityEventDef[];
}

/** Half-width of a closed street (m). */
const STREET_HW_M = 9;
const BOARD_EVERY = 10;

interface Running {
  def: CityEventDef;
  until: number;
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
    this.defs = f.version === 1 ? f.events : [];
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'cityEvent') return;
    const on = this.running.find((r) => r.def.id === cmd.id);
    if (cmd.end) {
      if (on) this.stop(w, on);
      return;
    }
    if (on) return;
    const def = this.defs.find((d) => d.id === cmd.id);
    if (!def) return;
    const closures: number[] = [];
    for (const line of def.lines)
      if (line.length >= 2)
        closures.push(
          w.closures.add(
            this.reason(def),
            CLOSE_CAR | CLOSE_TRAM | CLOSE_BUS,
            line,
            STREET_HW_M,
            w.calls.now,
          ),
        );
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
    this.running.push({ def, until: w.time + (cmd.durationS ?? def.hours * 3600) * 1000, closures, row });
    this.started++;
    this.board(w, this.running[this.running.length - 1]!);
  }

  private reason(def: CityEventDef): number {
    return def.kind === 'marathon' ? REASON.marathon : REASON.demonstration;
  }

  tick(w: SimWorld): void {
    for (let k = this.running.length - 1; k >= 0; k--) {
      const r = this.running[k]!;
      if (w.time >= r.until) this.stop(w, r);
      else if (w.tick % BOARD_EVERY === 0) this.board(w, r);
    }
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
    row.age = Math.round((r.until - w.time) / 1000);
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
