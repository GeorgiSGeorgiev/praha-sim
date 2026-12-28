// Main-thread side of the simulation worker: sends the clock and the camera window at 10 Hz,
// receives snapshots, and interpolates every slot between the last two of them per frame.
import type { Air, Stores } from '../../core/weather-climate';
import {
  FLAG_DRAPE,
  FLAG_JUMP,
  FLAG_LEAVING,
  FLAG_SOURCE,
  PROTOCOL_VERSION,
  TICK_MS,
  snapshotViews,
  type MainToSim,
  type SimBudget,
  type SimDataUrls,
  type SimEvent,
  type SimStats,
  type SimToMain,
  type SimView,
  type SnapshotViews,
} from '../../sim/protocol';
import { AGENT_FADE_S, lerpAngle } from './blend';
import { RegionKeeper } from './region';

interface Frame {
  buf: ArrayBuffer;
  v: SnapshotViews;
  count: number;
  tick: number;
  time: number;
  recv: number;
}

/** A draped agent moving more than this in one tick (m, |dx| + |dz|) is not interpolated. */
const DRAPE_STEP_M = 20;

/** Heights below this are metres over the street, not the network's (Prague lies above 170 m). */
const LIFT_MAX_M = 10;

export class SimClient {
  private readonly worker: Worker;
  capacity = 0;
  ready = false;
  systems: string[] = [];
  stats: SimStats | null = null;
  error: string | null = null;
  /** Active events (fires, floods…), as the worker last sent them; `eventsRev` counts the updates. */
  events: SimEvent[] = [];
  eventsRev = 0;
  private prev: Frame | null = null;
  private cur: Frame | null = null;
  private lastSend = -Infinity;
  private queries = new Map<number, (r: unknown) => void>();
  private nextQuery = 1;

  // interpolated agents of the current frame (slot order; id 0 = empty)
  n = 0;
  id = new Uint32Array(0);
  pos = new Float32Array(0);
  kind = new Uint8Array(0);
  flags = new Uint8Array(0);
  /** Spawn/leave presence in [0, 1] per slot. */
  presence = new Float32Array(0);
  private seen = new Uint32Array(0);
  private fadeStart = new Float64Array(0);
  private leaveStart = new Float64Array(0);

  constructor(
    seed: number,
    budget: SimBudget,
    data: SimDataUrls,
    time: number,
    speed: number,
    /** Which squares of the city it holds; null: the whole area. */
    region: ((post: SimClient['post']) => RegionKeeper) | null = null,
  ) {
    this.region = region?.((m, t) => this.toWorker(m, t)) ?? null;
    if (this.region) data.region = this.region.held.map((b) => [...b]);
    this.worker = new Worker(new URL('../../sim/worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<SimToMain>) => this.receive(ev.data);
    this.worker.onerror = (ev) => {
      this.error = ev.message;
      console.error('sim worker error', ev.message);
    };
    this.post({ t: 'init', v: PROTOCOL_VERSION, seed, budget, data, time, speed });
  }

  readonly region: RegionKeeper | null;

  post(m: MainToSim, transfer: Transferable[] = []): void {
    this.region?.hear(m);
    this.toWorker(m, transfer);
  }
  private toWorker(m: MainToSim, transfer: Transferable[] = []): void {
    this.worker.postMessage(m, transfer);
  }

  private receive(m: SimToMain): void {
    if (m.t === 'ready') {
      this.capacity = m.capacity;
      this.systems = m.systems;
      this.allocate(m.capacity);
      this.ready = true;
    } else if (m.t === 'query') {
      this.queries.get(m.id)?.(m.result);
      this.queries.delete(m.id);
    } else if (m.t === 'grown') {
      this.region?.done(m.ok);
    } else if (m.t === 'error') {
      this.error = m.message;
      console.error('sim:', m.message);
    } else if (m.t === 'snap') {
      if (m.stats) this.stats = m.stats;
      if (m.events) {
        this.events = m.events;
        this.eventsRev++;
      }
      if (this.prev) this.post({ t: 'recycle', buf: this.prev.buf }, [this.prev.buf]);
      this.prev = this.cur;
      this.cur = {
        buf: m.buf,
        v: snapshotViews(m.buf, this.capacity),
        count: m.count,
        tick: m.tick,
        time: m.time,
        recv: performance.now(),
      };
    }
  }

  private allocate(c: number): void {
    this.id = new Uint32Array(c);
    this.pos = new Float32Array(c * 4);
    this.kind = new Uint8Array(c);
    this.flags = new Uint8Array(c);
    this.presence = new Float32Array(c);
    this.seen = new Uint32Array(c);
    this.fadeStart = new Float64Array(c);
    this.leaveStart = new Float64Array(c);
  }

  /** True once a tick has passed since the last send (the window goes out at 10 Hz). */
  due(now: number): boolean {
    return now - this.lastSend >= TICK_MS;
  }

  /** Clock and window to the worker. */
  send(now: number, time: number, speed: number, view: SimView, look?: number): void {
    this.lastSend = now;
    this.post({ t: 'clock', time, speed, drift: true, look });
    this.post({ t: 'window', view });
  }

  /** Clock change (time slider, speed buttons, where `drift`: the time itself was not changed): sent at once. */
  clock(time: number, speed: number, drift = false): void {
    this.post({ t: 'clock', time, speed, drift });
  }

  /** The weather changed. */
  weather(sky: Air & Stores): void {
    this.post({ t: 'weather', sky });
  }

  /** Ask a system for plain data (tests, tools). */
  query(what: string): Promise<unknown> {
    const id = this.nextQuery++;
    return new Promise((resolve) => {
      this.queries.set(id, resolve);
      this.post({ t: 'query', id, what });
    });
  }

  jump(view: SimView): void {
    this.post({ t: 'jump', view });
  }

  /** Interpolate all slots for this frame (allocation-free). */
  update(now: number): void {
    const cur = this.cur;
    if (!cur) return;
    const prev = this.prev;
    const a = Math.min(Math.max((now - cur.recv) / TICK_MS, 0), 1);
    const n = cur.count;
    const ids = cur.v.ids;
    const cp = cur.v.pos;
    const fadeMs = AGENT_FADE_S * 1000;
    for (let s = 0; s < n; s++) {
      const id = ids[s]!;
      this.id[s] = id;
      if (!id) {
        this.seen[s] = 0;
        continue;
      }
      const f = cur.v.flags[s]!;
      this.kind[s] = cur.v.kind[s]!;
      this.flags[s] = f;
      const o = s * 4;
      const pp = prev?.v.pos;
      if (
        prev &&
        pp &&
        s < prev.count &&
        prev.v.ids[s] === id &&
        !(f & FLAG_JUMP) &&
        // a draped vehicle that moved more than DRAPE_STEP_M in one tick is shown where it is now: a tram
        // catching up crossed a short tunnel within one tick, and its interpolated point, draped, stood
        // on the hill over it (Vyšehrad, Muzeum)
        !(
          (pp[o + 1] === 0 || cp[o + 1] === 0) &&
          Math.abs(cp[o]! - pp[o]!) + Math.abs(cp[o + 2]! - pp[o + 2]!) > DRAPE_STEP_M
        )
      ) {
        this.pos[o] = pp[o]! + (cp[o]! - pp[o]!) * a;
        // y 0 means "draped on the terrain". Between a draped and a height snapshot the height is not
        // interpolated (from 0 m to a deck's ~195 m it drew vehicles deep underground at every bridge
        // end, user 2026-12-09); the known height holds instead: a tram catching up on its
        // timetable moves tens of metres a tick, so at a tunnel portal its interpolated point was still
        // under the hill while the new snapshot said "draped": it was drawn on the hilltop, 25 m up
        // (Vyšehrad, user 2026-12-21). The known height is the track's by the mouth or the deck's end.
        const y0 = pp[o + 1]!;
        const y1 = cp[o + 1]!;
        // (a car lifted off the street: metres over it, protocol FLAG_WRECK)
        if ((y0 === 0) !== (y1 === 0) && Math.max(y0, y1) > LIFT_MAX_M) {
          this.pos[o + 1] = y0 === 0 ? y1 : y0;
          // (a height beside a deck, on the way to or from the open ground: both lie on the ground)
          if (y1 === 0 && !(prev.v.flags[s]! & FLAG_DRAPE)) this.flags[s] = f & ~FLAG_DRAPE;
        } else this.pos[o + 1] = y0 + (y1 - y0) * a;
        this.pos[o + 2] = pp[o + 2]! + (cp[o + 2]! - pp[o + 2]!) * a;
        this.pos[o + 3] = lerpAngle(pp[o + 3]!, cp[o + 3]!, a);
      } else {
        this.pos[o] = cp[o]!;
        this.pos[o + 1] = cp[o + 1]!;
        this.pos[o + 2] = cp[o + 2]!;
        this.pos[o + 3] = cp[o + 3]!;
      }
      if (this.seen[s] !== id) {
        // a new agent in this slot: dissolve in only if it spawned at a source (buffer spawns are
        // out of view by construction)
        this.seen[s] = id;
        this.fadeStart[s] = f & FLAG_SOURCE ? now : -Infinity;
        this.leaveStart[s] = Infinity;
      }
      if (f & FLAG_LEAVING && this.leaveStart[s] === Infinity) this.leaveStart[s] = now;
      const pin = Math.min((now - this.fadeStart[s]!) / fadeMs, 1);
      const pout = 1 - Math.min(Math.max((now - this.leaveStart[s]!) / fadeMs, 0), 1);
      this.presence[s] = Math.min(pin, pout);
    }
    this.n = n;
  }

  get tick(): number {
    return this.cur?.tick ?? 0;
  }

  dispose(): void {
    this.worker.terminate();
  }
}
