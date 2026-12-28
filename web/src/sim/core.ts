// The simulation without the worker shell: message handling, the fixed tick, snapshots. Tests drive
// it directly in Node; worker.ts only wires it to postMessage and a 10 Hz timer.
import type { MoodSystem } from './mood';
import type { PedSystem } from './peds';
import type { TrafficSystem } from './traffic';
import type { TransitSystem } from './transit';
import { insideRows } from './traffic/place';
import { agentRate, GAME_SECONDS_PER_REAL_SECOND, pragueParts } from '../core/clock';
import type { Moment } from '../core/life';
import {
  FLAG_JUMP,
  PROTOCOL_VERSION,
  TICK_MS,
  snapshotBytes,
  type MainToSim,
  type SimStats,
  type SimToMain,
} from './protocol';
import { vehicleBodies } from './bodies';
import type { Change } from './region/diff';
import { graft } from './region/graft';
import { waitRows, type Waiting } from './waits';
import { createWorld, type SimSystem, type SimWorld } from './world';

/** Signal heads in the simulation window at most (sim/lights.ts). */
const LIGHT_HEADS = 4096;

const STATS_EVERY = 5; // ticks
/** Changed events go out at most this often (ticks), and all of them every EVENTS_RESEND ticks. */
const EVENTS_EVERY = 5;
const EVENTS_RESEND = 50;

/** By then everything that is looked at every 50th tick has been looked at. */
const SETTLED_TICKS = 55;
/** At most so many ticks for the tables of a network without the player's streets. */
const REDRAW_TICKS = 200;

export class SimCore {
  world: SimWorld | null = null;
  /** A new time was chosen since the last tick. */
  private chosen = false;
  private systems: SimSystem[] = [];
  private readonly spare: ArrayBuffer[] = [];
  private capacity = 0;
  private tickMsEma = 0;
  private tickMsMax = 0;
  /** Per system (and the obstacle hash, last): smoothed tick time in ms, for profiling. */
  private sysMs = new Float64Array(0);
  private initDone = false;
  /** Event board revision last sent. */
  private eventsRev = 0;
  private eventsSentAny = false;

  constructor(private readonly makeSystems: () => SimSystem[]) {}

  /** Handle a main-thread message; returns messages to post (ready). */
  async handle(msg: MainToSim): Promise<SimToMain[]> {
    if (msg.t === 'init') {
      if (msg.v !== PROTOCOL_VERSION)
        return [{ t: 'error', message: `protocol ${msg.v} ≠ ${PROTOCOL_VERSION}` }];
      // capacity: vehicles + pedestrians + transit sections (one tram = 3 sections) + signal heads
      this.capacity = msg.budget.vehicles + msg.budget.peds + (msg.budget.parked ?? 0) + 4096 + LIGHT_HEADS;
      const w = createWorld(msg.seed, msg.budget, msg.data, this.capacity);
      w.time = msg.time;
      w.speed = msg.speed;
      this.world = w;
      this.systems = this.makeSystems();
      for (let i = 0; i < this.systems.length; i++) await this.systems[i]!.init(w, i);
      this.initDone = true;
      return [
        {
          t: 'ready',
          v: PROTOCOL_VERSION,
          systems: this.systems.map((s) => s.name),
          capacity: this.capacity,
        },
      ];
    }
    const w = this.world;
    if (!w) return [];
    if (msg.t === 'query') {
      const asked = /^(mood|feed):/.exec(msg.what);
      if (asked) {
        const sys = this.systems.find((s) => s.name === asked[1]) as { ask?: (what: string) => unknown };
        return [{ t: 'query', id: msg.id, result: sys?.ask?.(msg.what) ?? null }];
      }
      if (msg.what.startsWith('who:')) {
        const find = (n: string): unknown => this.systems.find((s) => s.name === n);
        const j = (find('peds') as PedSystem | undefined)?.journey(w, Number(msg.what.slice(4)));
        const mood = find('mood') as MoodSystem | undefined;
        const who = j && (mood?.person(j) ?? null);
        const guest = j && (mood?.visitor(j) ?? null);
        return [{ t: 'query', id: msg.id, result: j ? { ...j, who, guest, now: momentOf(w) } : null }];
      }
      if (msg.what.startsWith('folk:')) {
        const [, id, guest, x, z] = msg.what.split(':').map(Number) as [
          number,
          number,
          number,
          number,
          number,
        ];
        const mood = this.systems.find((s) => s.name === 'mood') as MoodSystem | undefined;
        return [{ t: 'query', id: msg.id, result: mood?.folk(id, guest === 1, x, z) ?? null }];
      }
      if (msg.what.startsWith('vehicle:')) {
        const find = (n: string): unknown => this.systems.find((s) => s.name === n);
        const at = Number(msg.what.slice(8));
        const line = (find('transit') as TransitSystem | undefined)?.profile(w, at);
        const road = line ? null : (find('traffic') as TrafficSystem | undefined)?.profile(w, at);
        const mood = find('mood') as MoodSystem | undefined;
        const who = road && road.doing !== 'parked' ? (mood?.occupants(road.id, road.kind) ?? []) : [];
        return [{ t: 'query', id: msg.id, result: line ?? (road ? { ...road, who } : null) }];
      }
      if (msg.what === 'window') return [{ t: 'query', id: msg.id, result: w.window.debug() }];
      if (msg.what === 'signals') {
        return [{ t: 'query', id: msg.id, result: w.signals?.audit() ?? null }];
      }
      if (msg.what === 'waits')
        return [{ t: 'query', id: msg.id, result: waitRows(w, this.systems as Waiting[]) }];
      if (msg.what === 'inside') return [{ t: 'query', id: msg.id, result: insideRows }];
      if (msg.what === 'incidents') return [{ t: 'query', id: msg.id, result: w.incidents.rows() }];
      if (msg.what === 'closures') return [{ t: 'query', id: msg.id, result: w.closures.rows() }];
      if (msg.what === 'events') return [{ t: 'query', id: msg.id, result: w.events.list() }];
      if (msg.what === 'calls') return [{ t: 'query', id: msg.id, result: w.calls.list }];
      // who drives with blue lights on (their sirens, audio/world.ts): agent ids
      if (msg.what === 'blue')
        return [{ t: 'query', id: msg.id, result: Array.from(w.calls.blueId.subarray(0, w.calls.blueN)) }];
      // which trams and trains close their doors in a moment (audio/world.ts)
      if (msg.what === 'doors') {
        const tr = this.systems.find((s) => s.name === 'transit') as
          { leaving?: (w: SimWorld) => number[] } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.leaving?.(w) ?? [] }];
      }
      if (msg.what === 'scenes') {
        const tr = this.systems.find((s) => s.name === 'traffic') as { scenes?: () => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.scenes?.() ?? null }];
      }
      if (msg.what === 'units') {
        const tr = this.systems.find((s) => s.name === 'traffic') as { units?: () => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.units?.() ?? null }];
      }
      if (msg.what === 'lorries') {
        const tr = this.systems.find((s) => s.name === 'traffic') as { lorries?: () => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.lorries?.() ?? null }];
      }
      if (msg.what === 'lane-arrows') {
        const tr = this.systems.find((s) => s.name === 'traffic') as
          { laneArrows?: () => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.laneArrows?.() ?? null }];
      }
      if (msg.what.startsWith('course:')) {
        const ev = this.systems.find((s) => s.name === 'cityEvents') as
          { course?: (w: SimWorld, id: number) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: ev?.course?.(w, Number(msg.what.slice(7))) ?? null }];
      }
      if (msg.what === 'gatherings') {
        const ev = this.systems.find((s) => s.name === 'gatherings') as
          { query?: (w: SimWorld) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: ev?.query?.(w) ?? null }];
      }
      if (msg.what === 'bodies') return [{ t: 'query', id: msg.id, result: vehicleBodies(w) }];
      if (msg.what.startsWith('links-near:')) {
        const tr = this.systems.find((s) => s.name === 'traffic') as
          { linksNear?: (x: number, z: number, r: number) => unknown } | undefined;
        const [x, z, r] = msg.what.slice(11).split(',').map(Number);
        return [{ t: 'query', id: msg.id, result: tr?.linksNear?.(x!, z!, r ?? 20) ?? null }];
      }
      if (msg.what.startsWith('verts-near:')) {
        const tr = this.systems.find((s) => s.name === 'traffic') as
          { vertsNear?: (x: number, z: number, r: number) => unknown } | undefined;
        const [x, z, r] = msg.what.slice(11).split(',').map(Number);
        return [{ t: 'query', id: msg.id, result: tr?.vertsNear?.(x!, z!, r ?? 20) ?? null }];
      }
      if (msg.what.startsWith('ped-near:')) {
        const pd = this.systems.find((s) => s.name === 'peds') as
          { edgesNear?: (x: number, z: number, r: number) => unknown } | undefined;
        const [x, z, r] = msg.what.slice(9).split(',').map(Number);
        return [{ t: 'query', id: msg.id, result: pd?.edgesNear?.(x!, z!, r ?? 20) ?? null }];
      }
      if (msg.what.startsWith('agent:')) {
        const tr = this.systems.find((s) => s.name === 'transit') as
          { agentInfo?: (w: SimWorld, id: number) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.agentInfo?.(w, Number(msg.what.slice(6))) ?? null }];
      }
      if (msg.what === 'train-ways') {
        const tr = this.systems.find((s) => s.name === 'transit') as
          { trainWays?: (w: SimWorld) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.trainWays?.(w) ?? [] }];
      }
      if (msg.what.startsWith('ride:')) {
        const tr = this.systems.find((s) => s.name === 'transit') as
          { rideInfo?: (w: SimWorld, id: number) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.rideInfo?.(w, Number(msg.what.slice(5))) ?? null }];
      }
      if (msg.what.startsWith('shape-near:')) {
        const tr = this.systems.find((s) => s.name === 'transit') as
          { shapeNear?: (x: number, z: number, r: number, only?: number) => unknown } | undefined;
        // 'shape-near:x,z,r[,shape]'
        const [x, z, r, only] = msg.what.slice(11).split(',').map(Number);
        return [{ t: 'query', id: msg.id, result: tr?.shapeNear?.(x!, z!, r ?? 30, only ?? -1) ?? null }];
      }
      if (msg.what.startsWith('kinks')) {
        // zig-zags in transit shapes (tools): 'kinks' trams, 'kinks:<mode>' another mode
        const tr = this.systems.find((s) => s.name === 'transit') as
          { kinks?: (m: number) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.kinks?.(Number(msg.what.split(':')[1] ?? 0)) ?? null }];
      }
      if (msg.what.startsWith('link:')) {
        // a road link's ends and the links leaving its end node (tools: why a car stops or vanishes)
        const tr = this.systems.find((s) => s.name === 'traffic') as
          { linkInfo?: (l: number) => unknown } | undefined;
        return [{ t: 'query', id: msg.id, result: tr?.linkInfo?.(Number(msg.what.slice(5))) ?? null }];
      }
      const sys = this.systems.find((s) => s.name === msg.what);
      return [{ t: 'query', id: msg.id, result: sys?.query?.(w) ?? null }];
    }
    for (const s of this.systems) {
      const loads = s.before?.(w, msg);
      if (loads) await loads; // (else the command counts at once)
    }
    if (msg.t === 'projects' || msg.t === 'built') this.lasting++;
    switch (msg.t) {
      case 'clock':
        // (a time chosen in the same tick stays chosen)
        if (!msg.drift) this.chosen = true;
        w.time = msg.time;
        w.speed = msg.speed;
        w.look = msg.look ?? null;
        break;
      case 'weather':
        w.weather.set(msg.sky);
        break;
      case 'window':
        w.window.set(msg.view);
        break;
      case 'jump':
        w.window.set(msg.view);
        w.jumped = true;
        break;
      case 'close':
        w.closures.add(msg.reason, msg.modes, msg.line, msg.hw, w.time / 1000);
        break;
      case 'built':
        w.built.rings = msg.rings;
        w.built.rev++;
        break;
      case 'reopen':
        w.closures.remove(msg.id);
        break;
      case 'recycle':
        if (msg.buf.byteLength === snapshotBytes(this.capacity)) this.spare.push(msg.buf);
        break;
    }
    for (const s of this.systems) s.onCommand?.(w, msg);
    return [];
  }

  /** Lasting commands so far (projects, new houses): what the helper knew must be the same (region/grow.ts). */
  lasting = 0;

  /** Every table is worked out: the region can grow. */
  settled(): boolean {
    const w = this.world;
    return !!w && w.tick >= SETTLED_TICKS && this.systems.every((s) => s.laidOut?.(w) ?? true);
  }

  /** The world and its systems, as region/diff.ts and region/graft.ts look at them. */
  root(): object {
    return { w: this.world, s: Object.fromEntries(this.systems.map((s) => [s.name, s])) };
  }

  /** Takes over a larger region between two ticks (region/grow.ts); returns the places it could not find. */
  grow(changes: readonly Change[]): string[] {
    const w = this.world!;
    // streets the player has drawn are numbered after the published ones: they come off first and are laid again
    const traffic = this.systems.find((s) => s.name === 'traffic') as TrafficSystem | undefined;
    const drawn = traffic?.drawn ?? null;
    if (drawn) {
      traffic!.onCommand(w, { t: 'edits', lines: [] });
      for (let n = 0; n < 10 || (!this.settled() && n < REDRAW_TICKS); n++) this.quiet();
    }
    const after = this.systems.map((s) => s.regrow?.(w));
    const { lost } = graft(this.root(), changes);
    for (const f of after) f?.();
    // what is shut or flooded is laid over the new streets too
    w.closures.rev++;
    w.flood.rev++;
    w.flood.panelRev++;
    w.built.rev++;
    if (drawn) traffic!.onCommand(w, { t: 'edits', lines: [...drawn] });
    return lost;
  }

  /** A tick in which no time passes and nothing is sent. */
  private quiet(): void {
    const w = this.world!;
    const speed = w.speed;
    w.speed = 0;
    const out = this.step(0);
    w.speed = speed;
    if (out?.t === 'snap') this.spare.push(out.buf);
  }

  /** One fixed tick. `elapsedMs` is real time since the last tick (only advances the clock). */
  step(elapsedMs = TICK_MS, now: () => number = () => 0): SimToMain | null {
    const w = this.world;
    if (!w || !this.initDone) return null;
    const t0 = now();
    w.tick++;
    // the main thread's clock messages correct the extrapolated time at 10 Hz
    w.time += elapsedMs * GAME_SECONDS_PER_REAL_SECOND * w.speed;
    w.drifted = !this.chosen; // (a late tick is no choice either)
    this.chosen = false;
    w.dt = (TICK_MS / 1000) * agentRate(w.speed);
    if (this.sysMs.length !== this.systems.length + 1) this.sysMs = new Float64Array(this.systems.length + 1);
    const sm = this.sysMs;
    let ts = now();
    w.obstacles.rebuild();
    let te = now();
    sm[this.systems.length] = sm[this.systems.length]! * 0.9 + (te - ts) * 0.1;
    for (let i = 0; i < this.systems.length; i++) {
      ts = te;
      this.systems[i]!.tick(w, w.dt);
      te = now();
      sm[i] = sm[i]! * 0.9 + (te - ts) * 0.1;
    }
    w.jumped = false;
    w.window.endTick();
    const buf = this.spare.pop() ?? new ArrayBuffer(snapshotBytes(this.capacity));
    const count = w.agents.write(buf);
    w.agents.endTick(FLAG_JUMP);
    const ms = now() - t0;
    this.tickMsEma = this.tickMsEma ? this.tickMsEma * 0.9 + ms * 0.1 : ms;
    this.tickMsMax = Math.max(this.tickMsMax * 0.995, ms);
    const stats = w.tick % STATS_EVERY === 0 ? this.stats() : null;
    // changed events go out at once (at most every EVENTS_EVERY ticks), and the whole list again every
    // EVENTS_RESEND ticks while there are any: a client that missed one (a restart) catches up
    const resend = w.tick % EVENTS_RESEND === 0 && (w.events.size > 0 || this.eventsSentAny);
    if ((w.events.rev !== this.eventsRev && w.tick % EVENTS_EVERY === 0) || resend) {
      this.eventsSentAny = w.events.size > 0;
      this.eventsRev = w.events.rev;
      return { t: 'snap', tick: w.tick, time: w.time, count, buf, stats, events: w.events.list() };
    }
    return { t: 'snap', tick: w.tick, time: w.time, count, buf, stats };
  }

  stats(): SimStats {
    const w = this.world!;
    const systems: Record<string, Record<string, number>> = {};
    this.systems.forEach((s, i) => (systems[s.name] = { ...(s.stats?.() ?? {}), ms: this.sysMs[i] ?? 0 }));
    systems.obstacles = { ms: this.sysMs[this.systems.length] ?? 0 };
    return {
      tick: w.tick,
      tickMs: this.tickMsEma,
      tickMsMax: this.tickMsMax,
      agents: w.agents.live,
      systems,
    };
  }
}

/** What the card of a person tells of the hour and the weather (core/life.ts). */
function momentOf(w: SimWorld): Moment {
  const p = pragueParts(w.time);
  const day = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  const { seating, umbrella, peds } = w.weather;
  return {
    hour: p.hours,
    weekend: day === 0 || day === 6,
    fine: seating >= 0.95,
    wet: umbrella > 0.1 || peds < 0.8,
  };
}
