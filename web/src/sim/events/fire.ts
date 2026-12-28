// Fire events (M6, docs/m6-plan.md Part 4): a fire starts in a building (a command, later random
// events), grows and may spread through shared walls (fire-model.ts). It opens an emergency call
// (alarm level I: 2 engines + a ladder + police, an ambulance when people live there; estimates from
// emergency_rules.yaml) that traffic answers with units dispatched by travel time, driving with blue
// lights; the police close the street once they are on site. Engines on site fight the fire after
// laying hose lines; when every building of the event is out and the scene is cleared, the units leave
// and the street opens. The buildings stay damaged (a charred tint, smoke for a while) until repaired
// days later in game time. Active fires go to the event board (events/board.ts) for the event list,
// the flames and smoke and the tint.
// M6b Part 4: the people inside now (residents and workers, occupancy.yaml) leave over EVAC_S and the
// event counts them; each working engine and the ladder aim a jet at the burning building nearest them
// (the board's `jets`, drawn by render/fx/spray-layer.ts); the outlines go with the event (`shape`) for
// the window flames and the scaffolding; after the fire the repair runs (`items` repair progress).
import { pragueParts } from '../../core/clock';
import { fetchBinary } from '../../data/decode';
import { Buildings } from '../buildings';
import { CALL_FIRE, type Call } from '../emergency/calls';
import { decodeFire, fireIndex, fireNearest, FIRE_RESIDENTIAL, peopleNow, type FireData } from '../data/fire';
import { KIND } from '../kinds';
import { CREW_KINDS, EVENT, JET_HOSE, JET_MONITOR, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';
import { aimStretch, hoseSpot, MONITOR_M } from './fire-aim';
import { FireModel, FS } from './fire-model';

/** Engines fight the fire this long after arriving (from the tank at once; hoses follow; s, estimate). */
const SETUP_S = 12;
/** Effective units: an engine counts 1, a ladder half. */
const LADDER_ATTACK = 0.5;
/** After the last flame: the crews check for embers before they leave (agent s, estimate). */
const OVERHAUL_S = 300;
/** Smoke after a fire is out fades over this long (agent s). */
const SMOULDER_S = 600;
/** Default repair time (game s): three days (estimate). */
const REPAIR_S = 3 * 86400;
/** The board is refreshed this often (ticks). */
const BOARD_EVERY = 10;
/** A burning building empties over this long from its ignition (agent s; estimate). */
const EVAC_S = 300;

/** A jet of water reaches this far (m; estimate). */
const JET_REACH_M = 45;
/** ... and a raised ladder (from the turntable to the facade; ladder-layer.ts). */
const LADDER_REACH_M = 27;
/** Height of a building without one in the data (m). */
const UNKNOWN_H_M = 12;
const AIM = new Float64Array(4);
const SPOT = new Float64Array(2);

/** A unit's aim: where it stood, the item it works on, its water (JET_ROW's last six), what it can give. */
interface Aim {
  x: number;
  z: number;
  b: number;
  n: number;
  row: number[];
  can: number;
}

interface FireEvent {
  id: number;
  /** Building indices, in the order they caught fire, when each did (agent s) and its people then. */
  bs: number[];
  ign: number[];
  ppl: number[];
  call: Call;
  /** Agent time (s) it started, the last building went out, NaN while burning. */
  t0: number;
  outT: number;
  /** Game time (ms) it is repaired; NaN until out. */
  repairAt: number;
  repairS: number;
  row: SimEvent;
  /** Per unit of the call: where its water goes. */
  aims: (Aim | undefined)[];
}

export class FireSystem implements SimSystem {
  readonly name = 'fire';
  private d: FireData | null = null;
  private model: FireModel | null = null;
  private readonly fires: FireEvent[] = [];
  private byId = new Map<number, FireEvent>();
  private t = 0;
  private w: SimWorld | null = null;
  private started = 0;
  private repaired = 0;
  private misses = 0;
  private readonly spreadFn = (from: number, to: number): void => this.onSpread(from, to);
  private readonly outFn = (): void => {};

  async init(w: SimWorld): Promise<void> {
    this.w = w;
    // (the whole area at once: with everything; a part of the city: when something happens)
    if (!w.data.region) await this.load(w);
  }

  private loading: Promise<void> | null = null;
  private load(w: SimWorld): Promise<void> {
    return (this.loading ??= this.read(w));
  }

  before(w: SimWorld, cmd: MainToSim): Promise<void> | void {
    // (disasters by chance choose among the homes, a flood empties some)
    if (this.d) return;
    if (cmd.t === 'fire' || cmd.t === 'flood' || (cmd.t === 'random' && cmd.perDay > 0)) return this.load(w);
  }

  private async read(w: SimWorld): Promise<void> {
    if (!w.data.fire) return;
    try {
      const d = decodeFire(await fetchBinary(w.data.fire));
      this.setData(d);
      this.share(w, d);
      w.buildings = new Buildings(d);
    } catch (err) {
      console.warn('fire data not loaded', err);
    }
  }

  setData(d: FireData): void {
    this.d = d;
    this.model = new FireModel(d);
  }

  /** The homes a flood may empty (events/flood-evac.ts). */
  private share(w: SimWorld, d: FireData): void {
    w.flood.homes = { x: d.x, z: d.z, people: d.residents };
  }

  onCommand(w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'fire') return;
    const d = this.d;
    if (!d) {
      this.misses++;
      return;
    }
    let b = cmd.id !== undefined ? fireIndex(d, cmd.id) : -1;
    if (b < 0 && cmd.x !== undefined && cmd.z !== undefined) b = fireNearest(d, cmd.x, cmd.z);
    if (b < 0 || !this.start(w, b, cmd.repairS ?? REPAIR_S)) this.misses++;
  }

  /** Starts a fire in building b (index into the data); false when it burns already or is damaged. */
  start(w: SimWorld, b: number, repairS = REPAIR_S): boolean {
    const m = this.model;
    const d = this.d;
    if (!m || !d) return false;
    const id = w.events.newId();
    if (!m.ignite(b, id)) return false;
    const kinds: number[] = [KIND.fireEngine, KIND.fireEngine, KIND.ladder, KIND.police];
    const people = this.peopleIn(w, b);
    if (d.flags[b]! & FIRE_RESIDENTIAL || people > 0) kinds.push(KIND.ambulance);
    const call = w.calls.open(CALL_FIRE, d.x[b]!, d.z[b]!, kinds, w.calls.now);
    call.outline = this.outline(b);
    call.building = b;
    call.height = d.height[b]! || UNKNOWN_H_M;
    const row: SimEvent = {
      id,
      kind: EVENT.fire,
      x: d.x[b]!,
      z: d.z[b]!,
      stage: STAGE.reported,
      level: 0,
      units: kinds.length,
      onSite: 0,
      age: 0,
      items: [],
      people,
      evacuated: 0,
      shape: [],
      jets: [],
      crew: [],
    };
    const f: FireEvent = {
      id,
      bs: [b],
      ign: [this.t],
      ppl: [people],
      call,
      t0: this.t,
      outT: NaN,
      repairAt: NaN,
      repairS,
      row,
      aims: [],
    };
    this.fires.push(f);
    this.byId.set(id, f);
    this.started++;
    this.board(w, f);
    return true;
  }

  tick(w: SimWorld, dt: number): void {
    // (crews on their way: they stand clear of the houses)
    if (!this.loading && w.calls.list.length) void this.load(w);
    const m = this.model;
    if (!m || this.fires.length === 0) return;
    this.t += dt;
    // who is working on what: the event's effective units, shared among its burning buildings
    for (const f of this.fires) {
      let units = 0;
      const c = f.call;
      for (let k = 0; k < c.kinds.length; k++) {
        const a = c.arrived[k];
        if (a === undefined || !(w.calls.now - a >= SETUP_S)) continue;
        if (c.kinds[k] === KIND.fireEngine) units += 1;
        else if (c.kinds[k] === KIND.ladder) units += LADDER_ATTACK;
      }
      let burning = 0;
      for (const b of f.bs) if (m.state[b] === FS.burning) burning++;
      const per = burning ? units / burning : 0;
      for (const b of f.bs) m.attack[b] = per;
    }
    if (dt > 0) m.step(dt, w.rng, this.spreadFn, this.outFn);
    for (let k = this.fires.length - 1; k >= 0; k--) {
      const f = this.fires[k]!;
      let burning = false;
      for (const b of f.bs) if (m.state[b] === FS.burning) burning = true;
      if (!burning && Number.isNaN(f.outT)) {
        f.outT = this.t;
        f.repairAt = w.time + f.repairS * 1000;
      }
      if (!Number.isNaN(f.outT) && this.t - f.outT >= OVERHAUL_S) f.call.ended = true;
      if (!Number.isNaN(f.repairAt) && w.time >= f.repairAt && f.call.ended) {
        for (const b of f.bs) m.repair(b);
        this.fires.splice(k, 1);
        this.byId.delete(f.id);
        w.events.remove(f.id);
        this.repaired++;
        continue;
      }
      if (w.tick % BOARD_EVERY === 0) this.board(w, f);
    }
    w.calls.prune();
  }

  private onSpread(from: number, to: number): void {
    const m = this.model!;
    const f = this.byId.get(m.event[from]!);
    if (!f || !m.ignite(to, f.id)) return;
    f.bs.push(to);
    f.ign.push(this.t);
    f.ppl.push(this.w ? this.peopleIn(this.w, to) : 0);
    f.row.shape!.length = 0;
  }

  /** People in building b now (residents at home, workers and visitors present; estimate). */
  private peopleIn(w: SimWorld, b: number): number {
    const p = pragueParts(w.time);
    const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
    return peopleNow(this.d!, b, p.hours, dow === 0 || dow === 6);
  }

  /** Refreshes the event's board row. */
  private board(w: SimWorld, f: FireEvent): void {
    const m = this.model!;
    const d = this.d!;
    const r = f.row;
    const out = !Number.isNaN(f.outT);
    const smoulder = out ? Math.max(0, 1 - (this.t - f.outT) / SMOULDER_S) : 0;
    r.items.length = 0;
    let level = 0;
    // the repair: 0 when the fire is out, 1 when done (the scaffolding goes up part way, render)
    const repair =
      out && !Number.isNaN(f.repairAt) ? clamp01(1 - (f.repairAt - w.time) / (f.repairS * 1000)) : -1;
    let people = 0;
    let evac = 0;
    for (let k = 0; k < f.bs.length; k++) {
      const b = f.bs[k]!;
      const h = m.heat[b]!;
      if (h > level) level = h;
      const burning = m.state[b] === FS.burning;
      const smoke = burning ? Math.max(0.3, h) : 0.4 * smoulder;
      r.items.push(
        d.id[b]!,
        round2(h),
        round2(smoke),
        d.height[b]!,
        d.x[b]!,
        d.z[b]!,
        burning ? 0 : 1,
        d.area[b]!,
        round2(m.attack[b]!),
        round2(repair),
        f.ppl[k]!,
      );
      people += f.ppl[k]!;
      evac += Math.round(f.ppl[k]! * Math.min(1, (this.t - f.ign[k]!) / EVAC_S));
    }
    r.people = people;
    r.evacuated = evac;
    if (!r.shape!.length) this.shapeOf(f, r.shape!);
    this.jets(w, f, r.jets!);
    this.kindAt = (s) => w.agents.kind[s]!;
    this.now = w.calls.now;
    r.level = round2(level);
    r.onSite = f.call.onSite;
    CREW_KINDS.forEach((kind, q) => {
      let on = 0;
      let sent = 0;
      f.call.kinds.forEach((k, u) => {
        if (k !== kind) return;
        sent++;
        if (f.call.shown[u] ?? f.call.onSite === f.call.kinds.length) on++;
      });
      r.crew![2 * q] = on;
      r.crew![2 * q + 1] = sent;
    });
    r.stage = out ? STAGE.over : f.call.onSite > 0 ? STAGE.onSite : STAGE.reported;
    r.age = Math.round(this.t - f.t0);
    w.events.set(r);
  }

  private outline(b: number): number[] {
    const d = this.d!;
    const out: number[] = [];
    for (let v = d.oStart[b]!; v < d.oStart[b + 1]!; v++)
      out.push(d.x[b]! + d.oxz[2 * v]!, d.z[b]! + d.oxz[2 * v + 1]!);
    return out;
  }

  /** Outlines of the event's buildings: per building its corner count, then x, z (scene m). */
  private shapeOf(f: FireEvent, out: number[]): void {
    const d = this.d!;
    for (const b of f.bs) {
      const a = d.oStart[b]!;
      const e = d.oStart[b + 1]!;
      out.push(e - a);
      for (let v = a; v < e; v++)
        out.push(round2(d.x[b]! + d.oxz[2 * v]!), round2(d.z[b]! + d.oxz[2 * v + 1]!));
    }
  }

  /** Engines and ladders on site and where their water goes (protocol.ts JET_ROW). */
  private jets(w: SimWorld, f: FireEvent, out: number[]): void {
    out.length = 0;
    const m = this.model!;
    const c = f.call;
    const pos = w.agents.pos;
    for (let k = 0; k < c.kinds.length; k++) {
      const kind = c.kinds[k]!;
      if (kind !== KIND.fireEngine && kind !== KIND.ladder) continue;
      const a = c.arrived[k];
      const slot = c.slots[k] ?? -1;
      // (a ladder at work is drawn raised: KIND.ladderUp in its slot)
      const now = w.agents.kind[slot];
      if (slot < 0 || a === undefined || !(w.calls.now >= a)) continue;
      if (now !== kind && !(kind === KIND.ladder && now === KIND.ladderUp)) continue;
      const x = pos[slot * 4]!;
      const z = pos[slot * 4 + 2]!;
      let J = f.aims[k];
      if (!J) J = f.aims[k] = { x: NaN, z: NaN, b: -1, n: 0, row: new Array<number>(6).fill(NaN), can: 0 };
      // aimed anew when it moved, its building is out, or another one caught fire
      if (
        !(Math.hypot(J.x - x, J.z - z) < 0.5) ||
        m.state[f.bs[J.b] ?? -1] !== FS.burning ||
        J.n !== f.bs.length
      )
        this.aim(w, f, J, kind === KIND.ladder, x, z, pos[slot * 4 + 3]!);
      if (J.b < 0) continue;
      out.push(slot, kind, J.b, w.calls.now - a >= SETUP_S ? J.can : 0, ...J.row);
    }
  }

  /** The burning building a unit at (x, z), heading h works on, the nearest its water reaches (fire-aim.ts). */
  private aim(w: SimWorld, f: FireEvent, J: Aim, ladder: boolean, x: number, z: number, h: number): void {
    const m = this.model!;
    const d = this.d!;
    J.x = x;
    J.z = z;
    J.n = f.bs.length;
    J.b = -1;
    J.can = 0;
    J.row.fill(NaN);
    let bd = Infinity;
    let first = -1;
    for (let j = 0; j < f.bs.length; j++) {
      const b = f.bs[j]!;
      if (m.state[b] !== FS.burning) continue;
      if (first < 0) first = j;
      let ring = this.rings.get(b);
      if (!ring) this.rings.set(b, (ring = this.outline(b)));
      const high = d.height[b]! || UNKNOWN_H_M;
      const reach = ladder ? LADDER_REACH_M : JET_REACH_M;
      const dd = aimStretch(w.buildings, ring, b, high, x, MONITOR_M, z, reach, AIM, ladder);
      if (dd >= bd) continue;
      bd = dd;
      J.b = j;
      J.can = JET_MONITOR;
      for (let q = 0; q < 4; q++) J.row[q] = round2(AIM[q]!);
      J.row[4] = J.row[5] = NaN;
      if (!ladder && hoseSpot(w.buildings, b, high, x, z, AIM, SPOT)) {
        J.can |= JET_HOSE;
        J.row[4] = round2(SPOT[0]!);
        J.row[5] = round2(SPOT[1]!);
      }
    }
    if (J.b >= 0 || first < 0) return;
    // nothing in reach: a ladder goes up over its own cab, an engine gives no water
    J.b = first;
    J.row[0] = J.row[2] = round2(x + 9 * Math.cos(h));
    J.row[1] = J.row[3] = round2(z + 9 * Math.sin(h));
  }
  private readonly rings = new Map<number, number[]>();

  stats(): Record<string, number> {
    const m = this.model;
    return {
      fires: this.fires.length,
      burning: m?.burning.length ?? 0,
      started: this.started,
      spread: m?.spread ?? 0,
      out: m?.out ?? 0,
      repaired: this.repaired,
      misses: this.misses,
    };
  }

  /** Tools and tests: each fire with its buildings, heat, call and units. */
  query(): unknown {
    const m = this.model;
    return this.fires.map((f) => ({
      id: f.id,
      buildings: f.bs.map((b) => this.d!.id[b]),
      heat: f.bs.map((b) => m!.heat[b]),
      state: f.bs.map((b) => m!.state[b]),
      out: !Number.isNaN(f.outT),
      repairAt: f.repairAt,
      call: {
        kinds: f.call.kinds,
        posts: f.call.posts,
        travel: f.call.travel,
        bestTravel: f.call.bestTravel,
        arrived: f.call.arrived,
        onSite: f.call.onSite,
        ended: f.call.ended,
        // the units' agent slots and the kinds drawn there (-1: none), and the call clock (tools)
        slots: f.call.slots,
        slotKinds: f.call.slots.map((s) => (s >= 0 ? this.kindAt(s) : -1)),
        now: this.now,
      },
    }));
  }

  private kindAt: (slot: number) => number = () => -1;
  private now = 0;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
