// The happiness of every house (M8 part 6), for its card, the map views, people and the city feed. What
// stands still about a house comes from homes.json; what moves is worked out here, a slice of the houses
// per tick: noise and air of the streets, the rush hour and queues around, what leaves the stops, the
// flood, incidents, building sites and finished projects. Weights: model.ts.
import { StreetField } from '../../core/air-noise';
import { fetchJson } from '../../data/decode';
import { REASON } from '../closures';
import type { NetworkData } from '../data/network';
import type { TransitData } from '../data/transit';
import { EVENT, STAGE, type MainToSim, type ProjectPlaces } from '../protocol';
import type { MacroFlows } from '../traffic/demand';
import type { Vehicles } from '../traffic/vehicles';
import type { SimSystem, SimWorld } from '../world';
import { rushDelay } from './delay';
import { commute, F, FACTORS, floodValue, ids, points, type Factor, type HomesFile } from './model';
import { FAR, NearMap, QueueMap } from './near';
import { personOf, visitorOf, type Person, type Visitor } from './people';
import { ARCH } from '../peds/archetypes';
import { ROLE } from '../peds/gather';
import { occupantsOf, type Occupant } from './occupants';
import { StopService } from './service';

/** Every house is looked at again once in this many ticks. */
const ROUND_TICKS = 100;
/** Streets a tick whose noise and exhaust are spread over the grid: the first time, and after a change. */
const EDGES_FIRST = 40;
const EDGES_AGAIN = 6;
/** What a house feels follows what is there with this share a round. */
const EASE = 0.35;
/** Traffic is looked at every so many ticks; its queues are a mean over about QUEUE_S of agent time. */
const LOOK_TICKS = 10;
const QUEUE_S = 90;
/** Standing longer than a red light holds a car (s). */
const LONG_S = 100;
/** A car squeezing past over the pavement, people stepping aside for it, weighs like this many standing ones. */
const ASIDE = 2;
/** The house front is this far from the middle, for the noise in front of it (m). */
const FRONT_M = 14;
/** Yearly mean: neither summer nor winter, usual weather. */
const MEAN_MONTH = 4;
const EVENT_REACH_M = 600;
/** Trains of a new metro line, minutes apart (estimate). */
const METRO_WAIT = 3;
const NF = FACTORS.length;

/** What the other systems lend it. */
export interface MoodSources {
  transit: () => TransitData | null;
  service: () => { newLines: boolean; cutFrom: (shape: number) => number; cuts: number };
  roads: () => { net: NetworkData; macro: MacroFlows } | null;
  vehicles: () => Vehicles | null;
}

export interface HomeMood {
  value: number;
  district: string;
  people: number;
  /** Every cause that counts here now, the strongest first: what was measured and the points. */
  reasons: { factor: string; value: number; points: number }[];
}

export interface DistrictMood {
  name: string;
  people: number;
  value: number;
  reasons: { factor: string; points: number }[];
}

export class MoodSystem implements SimSystem {
  readonly name = 'mood';
  file: HomesFile | null = null;
  private id: Uint32Array = new Uint32Array(0);
  /** Per house and factor: what was measured, and its points. */
  private val = new Float32Array(0);
  private pts = new Float32Array(0);
  /** Happiness 0–100, eased; NaN until the house was looked at. */
  value = new Float32Array(0);
  private factors: Factor[] = [];
  private delay: Float32Array | null = null;
  private field: StreetField | null = null;
  private stops: StopService | null = null;
  private queue: QueueMap | null = null;
  private events: NearMap | null = null;
  private places: Partial<ProjectPlaces> = {};
  /** Per house: flood section that keeps it dry (-1: none). */
  private section = new Int8Array(0);
  /** Per house: the state of the noise and air field it has taken in. */
  private heard = new Uint32Array(0);
  private next = 0;
  private tickN = 0;
  private agentS = 0;
  private lastTick = 0;
  private eventsKey = '';
  private serviceKey = '';
  /** Per factor: whether the data behind it is there (it counts for nothing until then). */
  private readonly ready = new Uint8Array(NF).fill(1);
  private readonly two = new Float32Array(2);
  rounds = 0;

  constructor(private readonly from: MoodSources) {}

  async init(w: SimWorld): Promise<void> {
    if (!w.data.homes) return;
    try {
      this.setHomes(await fetchJson<HomesFile>(w.data.homes));
    } catch (err) {
      console.warn('homes.json not loaded (no happiness)', err);
    }
  }

  setHomes(f: HomesFile): void {
    this.file = f;
    this.id = ids(f);
    const n = this.id.length;
    this.val = new Float32Array(n * NF);
    this.pts = new Float32Array(n * NF);
    this.value = new Float32Array(n).fill(NaN);
    this.section = new Int8Array(n).fill(-1);
    this.heard = new Uint32Array(n);
    this.factors = FACTORS.map((k) => f.factors[k]!);
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      box[0] = Math.min(box[0], f.x[i]! - 100);
      box[1] = Math.min(box[1], f.z[i]! - 100);
      box[2] = Math.max(box[2], f.x[i]! + 100);
      box[3] = Math.max(box[3], f.z[i]! + 100);
    }
    this.queue = new QueueMap(box);
    this.events = new NearMap(box, EVENT_REACH_M);
    for (let i = 0; i < n; i++) {
      const v = i * NF;
      this.val[v + F.school] = f.school[i]!;
      this.val[v + F.doctor] = f.doctor[i]! / 80; // m on foot at 80 m a minute
      this.val[v + F.rent] = f.districts[f.district[i]!]!.share;
    }
    this.lay();
  }

  onCommand(_w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'projects') return;
    this.places = cmd;
    this.lay();
    // the traffic system has laid the changes over the flows already (it comes first)
    this.field?.aim(-2, true);
  }

  /** Distances to building sites, finished projects and parks: they change only with the projects. */
  private lay(): void {
    const f = this.file;
    if (!f) return;
    const { sites = [], finished = [], parks = [] } = this.places;
    for (let i = 0; i < this.id.length; i++) {
      const [x, z, v] = [f.x[i]!, f.z[i]!, i * NF];
      this.val[v + F.site] = nearest(sites, x, z);
      this.val[v + F.finished] = nearest(finished, x, z);
      this.val[v + F.green] = Math.min(f.green[i]!, nearest(parks, x, z));
    }
  }

  /** What the other systems have loaded by the first ticks. */
  private setUp(w: SimWorld): void {
    const f = this.file!;
    const roads = this.from.roads();
    if (!this.field && roads) {
      this.field = new StreetField(roads.net, roads.macro, w.data.region && w.data.area);
      this.field.aim(-2);
      this.delay = rushDelay(roads.net, roads.macro, f.x, f.z);
    }
    const t = this.from.transit();
    if (!this.stops && t) this.stops = new StopService(t, f.x, f.z, f.model.detour);
    const S = w.flood.sections;
    if (S)
      for (let i = 0; i < this.id.length; i++)
        if (f.wet[i] !== f.wetBar[i]) this.section[i] = S.nearest(f.x[i]!, f.z[i]!);
  }

  /** The noise of the new streets reaches the houses: the field is worked out again (the old one stays meanwhile). */
  regrow(): () => void {
    return () => this.field?.aim(-2, true);
  }

  tick(w: SimWorld, dt: number): void {
    if (!this.file || !this.id.length) return;
    if (this.tickN++ === 0) this.setUp(w);
    const field = this.field;
    if (field?.busy) field.work(field.rev ? EDGES_AGAIN : EDGES_FIRST);
    this.ready[F.noise] = this.ready[F.air] = field && field.rev > 0 ? 1 : 0;
    this.ready[F.stop] = this.ready[F.transit] = this.stops ? 1 : 0;
    this.agentS += dt;
    if (this.tickN % LOOK_TICKS === 0) this.look(w);
    const n = this.id.length;
    const to = Math.min(n, this.next + Math.ceil(n / ROUND_TICKS));
    for (; this.next < to; this.next++) this.house(w, this.next);
    if (this.next < n) return;
    this.next = 0;
    this.rounds++;
  }

  /** Queues, incidents and the lines that run, looked at once a second. */
  private look(w: SimWorld): void {
    const Q = this.queue!;
    const A = w.agents;
    const V = this.from.vehicles();
    if (V)
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i] || V.stopT[i]! < LONG_S) continue;
        const o = V.slot[i]! * 4;
        Q.add(A.pos[o]!, A.pos[o + 2]!);
      }
    for (let s = 0; s < A.count; s++)
      if (A.nudge[s]! > this.lastTick) Q.add(A.pos[s * 4]!, A.pos[s * 4 + 2]!, ASIDE);
    this.lastTick = w.tick;
    Q.settle(1 - Math.exp(-this.agentS / QUEUE_S));
    this.agentS = 0;
    let key = String(w.closures.rev);
    for (const e of w.events.rows()) if (counts(e.kind, e.stage)) key += `|${e.id}`;
    if (key !== this.eventsKey) {
      this.eventsKey = key;
      this.stamp(w);
    }
    const s = this.from.service();
    const f = w.flood;
    const lines = `${s.newLines}|${s.cuts}|${w.closures.rev}|${f.metroRev}`;
    if (lines !== this.serviceKey && this.stops) {
      this.serviceKey = lines;
      this.stops.update({
        newLines: s.newLines,
        cutFrom: s.cutFrom,
        metroOff: f.metroOff,
        shut: f.metroShut,
      });
    }
  }

  private stamp(w: SimWorld): void {
    const E = this.events!;
    E.clear();
    for (const e of w.events.rows()) if (counts(e.kind, e.stage)) E.add(e.x, e.z);
    for (const c of w.closures.list) if (c.reason !== REASON.flood && c.line.length) E.line(c.line, c.hw);
  }

  /** Looks at house i again. */
  private house(w: SimWorld, i: number): void {
    const f = this.file!;
    const { val, pts, field, two } = this;
    const [x, z, v] = [f.x[i]!, f.z[i]!, i * NF];
    if (field && this.heard[i] !== field.rev) {
      this.heard[i] = field.rev;
      let db = field.dbAt(x, z);
      db = Math.max(db, field.dbAt(x + FRONT_M, z), field.dbAt(x - FRONT_M, z));
      val[v + F.noise] = Math.max(db, field.dbAt(x, z + FRONT_M), field.dbAt(x, z - FRONT_M));
      val[v + F.air] = field.no2At(x, z, MEAN_MONTH, 1);
    }
    val[v + F.jam] = commute(f.model, this.delay ? this.delay[i]! : 1, this.queue!.minutes(x, z));
    if (this.stops) {
      this.stops.at(i, two);
      const metro = nearestPoint(this.places.stations, x, z) * f.model.detour;
      if (metro < two[0]!) two[0] = metro;
      if (metro <= 600) two[1] = Math.min(two[1]!, METRO_WAIT);
      val[v + F.stop] = two[0]!;
      val[v + F.transit] = two[1]!;
    }
    const s = this.section[i]!;
    const kept = s >= 0 ? (w.flood.up & (1 << s)) !== 0 : w.flood.barriers;
    const wetAt = kept ? f.wetBar[i]! : f.wet[i]!;
    val[v + F.flood] = floodValue(f.model, f.wet[i]!, f.wetBar[i]!, w.flood.q > 0 && w.flood.q >= wetAt);
    val[v + F.event] = this.events!.at(x, z);
    const ready = this.ready;
    let sum = f.model.base;
    for (let k = 0; k < NF; k++) sum += pts[v + k] = ready[k] ? points(this.factors[k]!, val[v + k]!) : 0;
    sum = Math.max(0, Math.min(100, sum));
    const old = this.value[i]!;
    this.value[i] = Number.isNaN(old) ? sum : Math.abs(sum - old) < 0.05 ? sum : old + (sum - old) * EASE;
  }

  /** Building ids of the homes. */
  get ids(): Uint32Array {
    return this.id;
  }

  /** The longest queue: vehicles standing for long and the place, to out[0..2] (0: none). */
  worstQueue(out: Float64Array): void {
    out[0] = 0;
    this.queue?.worst(out);
  }

  /** Index of a building among the homes, or -1. */
  find(building: number): number {
    let [a, b] = [0, this.id.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.id[m]! < building) a = m + 1;
      else b = m;
    }
    return this.id[a] === building ? a : -1;
  }

  home(building: number): HomeMood | null {
    const i = this.find(building);
    const f = this.file;
    if (!f || i < 0 || Number.isNaN(this.value[i]!)) return null;
    const reasons = FACTORS.map((factor, k) => ({
      factor: factor as string,
      value: this.val[i * NF + k]!,
      points: this.pts[i * NF + k]!,
    }));
    return {
      value: this.value[i]!,
      district: f.districts[f.district[i]!]!.name,
      people: f.people[i]!,
      reasons: reasons.filter((r) => Math.abs(r.points) >= 0.25).sort(byWeight),
    };
  }

  /** Who a passer-by is (people.ts); null for those of whom nothing is told. */
  person(j: { id: number; arch: number; role: number; bornX: number; bornZ: number }): Person | null {
    return this.file && personOf(this.file, this.id, j);
  }

  /** The visitor behind a tourist's id. */
  visitor(j: { id: number; arch: number; role: number }): Visitor | null {
    return this.file && j.arch === ARCH.tourist && j.role !== ROLE.officer
      ? visitorOf(this.file, j.id)
      : null;
  }

  /** Somebody at a market at (x, z), by their number: a visitor, or somebody who lives here. */
  folk(
    id: number,
    guest: boolean,
    x: number,
    z: number,
  ): { person: Person | null; guest: Visitor | null } | null {
    if (!this.file) return null;
    const j = { id, arch: ARCH.shopper, role: 0, bornX: x, bornZ: z };
    return guest
      ? { person: null, guest: visitorOf(this.file, id) }
      : { person: personOf(this.file, this.id, j), guest: null };
  }

  /** Who sits in a vehicle (occupants.ts). */
  occupants(id: number, kind: number): Occupant[] {
    return this.file ? occupantsOf(this.file, this.id, id, kind) : [];
  }

  /** Means over the people of each district, the whole area first. */
  districts(): DistrictMood[] {
    const f = this.file;
    if (!f) return [];
    const D = f.districts.length + 1;
    const people = new Float64Array(D);
    const sum = new Float64Array(D * (NF + 1));
    for (let i = 0; i < this.id.length; i++) {
      if (Number.isNaN(this.value[i]!)) continue;
      for (const d of [0, f.district[i]! + 1]) {
        const p = f.people[i]!;
        people[d] = people[d]! + p;
        const o = d * (NF + 1);
        sum[o + NF] = sum[o + NF]! + p * this.value[i]!;
        for (let k = 0; k < NF; k++) sum[o + k] = sum[o + k]! + p * this.pts[i * NF + k]!;
      }
    }
    return Array.from(people, (p, d) => ({
      name: d ? f.districts[d - 1]!.name : '',
      people: p,
      value: p ? sum[d * (NF + 1) + NF]! / p : NaN,
      reasons: FACTORS.map((factor, k) => ({ factor: factor as string, points: sum[d * (NF + 1) + k]! / p }))
        .filter((r) => Math.abs(r.points) >= 0.25)
        .sort(byWeight),
    })).filter((r) => r.people > 0);
  }

  /** Mean over the people living within r metres of (x, z), and how many there are. */
  around(x: number, z: number, r: number): { value: number; people: number } {
    const f = this.file;
    let [p, s] = [0, 0];
    if (f)
      for (let i = 0; i < this.id.length; i++) {
        if (Math.hypot(f.x[i]! - x, f.z[i]! - z) > r || Number.isNaN(this.value[i]!)) continue;
        p += f.people[i]!;
        s += f.people[i]! * this.value[i]!;
      }
    return { value: p ? s / p : NaN, people: p };
  }

  /** Per house: its id and one measured value ('happiness' or a factor's), for the map views. */
  view(what: string): { id: Uint32Array; value: Float32Array } | null {
    if (!this.file) return null;
    if (what === 'happiness') return { id: this.id, value: this.value };
    if (what === 'reach') return { id: this.id, value: this.reach() };
    const k = (FACTORS as readonly string[]).indexOf(what);
    if (k < 0) return null;
    const out = new Float32Array(this.id.length);
    for (let i = 0; i < out.length; i++) out[i] = this.val[i * NF + k]!;
    return { id: this.id, value: out };
  }

  /** Minutes until one sits in a tram, bus or train: the walk (80 m a minute) and half the time between two. */
  private reach(): Float32Array {
    const out = new Float32Array(this.id.length);
    for (let i = 0; i < out.length; i++)
      out[i] = this.val[i * NF + F.stop]! / 80 + Math.min(60, this.val[i * NF + F.transit]!) / 2;
    return out;
  }

  /** 'mood:house:<id>', 'mood:districts', 'mood:factors', 'mood:around:<x>,<z>,<r>', 'mood:view:<what>'. */
  ask(what: string): unknown {
    const [, kind, arg = ''] = what.split(':');
    if (kind === 'house') return this.home(Number(arg));
    if (kind === 'districts') return this.districts();
    if (kind === 'factors') return this.file?.factors ?? null;
    if (kind === 'view') return this.view(arg);
    const [x = 0, z = 0, r = 300] = arg.split(',').map(Number);
    return kind === 'around' ? this.around(x, z, r) : null;
  }

  query(): unknown {
    return {
      homes: this.id.length,
      rounds: this.rounds,
      field: this.field?.rev ?? 0,
      all: this.districts()[0],
    };
  }

  stats(): Record<string, number> {
    return { homes: this.id.length, rounds: this.rounds, field: this.field?.rev ?? 0 };
  }
}

const byWeight = (a: { points: number }, b: { points: number }): number =>
  Math.abs(b.points) - Math.abs(a.points);

/** Incidents with a place of their own (a flood has its own factor; a race counts by the streets it shuts). */
const counts = (kind: number, stage: number): boolean =>
  stage !== STAGE.over && kind !== EVENT.flood && kind !== EVENT.marathon && kind !== EVENT.festival;

function nearestPoint(p: readonly number[] | undefined, x: number, z: number): number {
  let d = FAR;
  if (p) for (let k = 0; k < p.length; k += 2) d = Math.min(d, Math.hypot(p[k]! - x, p[k + 1]! - z));
  return d;
}

/** Metres from (x, z) to the nearest of some outlines or lines; 0 inside an outline. */
export function nearest(rings: readonly number[][], x: number, z: number): number {
  let best = FAR * FAR;
  for (const r of rings) {
    const n = r.length;
    const closed = n >= 8 && r[0] === r[n - 2] && r[1] === r[n - 1];
    let inside = false;
    for (let k = 0; k + 3 < n; k += 2) {
      const [ax, az] = [r[k]!, r[k + 1]!];
      const [ex, ez] = [r[k + 2]! - ax, r[k + 3]! - az];
      if (closed && az > z !== az + ez > z && x < ax + (ex * (z - az)) / ez) inside = !inside;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
      best = Math.min(best, (x - ax - t * ex) ** 2 + (z - az - t * ez) ** 2);
    }
    if (inside) return 0;
  }
  return Math.sqrt(best);
}
