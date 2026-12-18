// Fire events (M6, docs/m6-plan.md Part 4): a fire starts in a building (a command, later random
// events), grows and may spread through shared walls (fire-model.ts). It opens an emergency call
// (alarm level I: 2 engines + a ladder + police, an ambulance when people live there; estimates from
// emergency_rules.yaml) that traffic answers with units dispatched by travel time, driving with blue
// lights; the police close the street once they are on site. Engines on site fight the fire after
// laying hose lines; when every building of the event is out and the scene is cleared, the units leave
// and the street opens. The buildings stay damaged (a charred tint, smoke for a while) until repaired
// days later in game time. Active fires go to the event board (events/board.ts) for the event list,
// the flames and smoke and the tint.
import { fetchBinary } from '../../data/decode';
import { CALL_FIRE, type Call } from '../emergency/calls';
import { decodeFire, fireIndex, fireNearest, FIRE_RESIDENTIAL, type FireData } from '../data/fire';
import { KIND } from '../kinds';
import { EVENT, STAGE, type MainToSim, type SimEvent } from '../protocol';
import type { SimSystem, SimWorld } from '../world';
import { FireModel, FS } from './fire-model';

/** Engines fight the fire this long after arriving (hose lines laid; s, estimate). */
const SETUP_S = 120;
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

interface FireEvent {
  id: number;
  /** Building indices, in the order they caught fire. */
  bs: number[];
  call: Call;
  /** Agent time (s) it started, the last building went out, NaN while burning. */
  t0: number;
  outT: number;
  /** Game time (ms) it is repaired; NaN until out. */
  repairAt: number;
  repairS: number;
  row: SimEvent;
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
    if (!w.data.fire) return;
    try {
      this.setData(decodeFire(await fetchBinary(w.data.fire)));
    } catch (err) {
      console.warn('fire data not loaded', err);
    }
  }

  setData(d: FireData): void {
    this.d = d;
    this.model = new FireModel(d);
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
    if (d.flags[b]! & FIRE_RESIDENTIAL) kinds.push(KIND.ambulance);
    const call = w.calls.open(CALL_FIRE, d.x[b]!, d.z[b]!, kinds, w.calls.now);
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
      // residents: about one per 35 m² of floor (floors from the height; estimate)
      people:
        d.flags[b]! & FIRE_RESIDENTIAL
          ? Math.max(1, Math.round((d.area[b]! * Math.max(1, Math.floor(d.height[b]! / 3.2))) / 35))
          : 0,
    };
    const f: FireEvent = { id, bs: [b], call, t0: this.t, outT: NaN, repairAt: NaN, repairS, row };
    this.fires.push(f);
    this.byId.set(id, f);
    this.started++;
    this.board(w, f);
    return true;
  }

  tick(w: SimWorld, dt: number): void {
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
    for (const b of f.bs) {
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
      );
    }
    r.level = round2(level);
    r.onSite = f.call.onSite;
    r.stage = out ? STAGE.over : f.call.onSite > 0 ? STAGE.onSite : STAGE.reported;
    r.age = Math.round(this.t - f.t0);
    w.events.set(r);
  }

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
      },
    }));
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
