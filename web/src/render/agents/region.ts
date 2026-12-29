// Which part of the city the simulation holds (M9 round 2): it begins with the squares around the camera, so the
// first visit and the start do not grow with the city, and grows ahead of the camera and in quiet moments. A helper
// (sim/region/grow-worker.ts) works out what more squares change and hands it straight to the simulation.
import type { DataIndex } from '../../data/catalog';
import { squareCorner } from '../../sim/region/squares';
import type { GrowOrder } from '../../sim/region/grow';
import { bufferRadius } from '../../sim/lod-window';
import type { MainToSim } from '../../sim/protocol';

type Init = Extract<MainToSim, { t: 'init' }>;

/** Beyond the farthest agent, the streets it may come from (m). */
const MARGIN_M = 250;
/** A step of growth reaches this much farther than it must, so that it lasts (m). */
const AHEAD_M = 700;
const CHECK_MS = 500;
/** With nothing to do, so many squares are held in the end, added so many at a time, each after a quiet while. */
const QUIET_SQUARES = 64;
const QUIET_STEP = 20;
const QUIET_MS = 6000;
/** The helper goes (and its memory) after so long without work. */
const IDLE_MS = 30_000;
/** Commands that change the tables for good: the helper must know them as the simulation does. */
const LASTING: ReadonlySet<string> = new Set(['projects', 'built']);

export class RegionKeeper {
  private readonly all: { q: number; x: number; z: number }[];
  private readonly need: number;
  readonly held: number[][];
  private readonly has = new Set<number>();
  /** The last of each lasting command, and how many there were in all. */
  private readonly said = new Map<string, MainToSim>();
  private saidN = 0;
  private helper: Worker | null = null;
  /** The squares being added now. */
  private adding: number[] | null = null;
  private lastCheck = 0;
  private restSince = 0;
  private failed = 0;
  /** Steps of growth taken over, for tests and tools. */
  grown = 0;
  /** The city can be used: before that no square is taken ahead (it would only keep the first picture waiting). */
  usable = false;

  constructor(
    squares: NonNullable<DataIndex['squares']>,
    draw: number,
    /** Also squares that the camera is nowhere near (not on small devices: the helper needs memory). */
    private readonly ahead: boolean,
    private readonly post: (m: MainToSim, transfer?: Transferable[]) => void,
    x: number,
    z: number,
  ) {
    const half = squares.size / 2;
    this.all = Object.keys(squares.bytes).map((k) => {
      const [cx, cz] = squareCorner(Number(k));
      return { q: Number(k), x: cx + half, z: cz + half };
    });
    this.half = half;
    this.need = bufferRadius(draw) + MARGIN_M;
    this.held = [this.missing(x, z, this.need + AHEAD_M / 2)];
    // (a camera far from every street)
    if (!this.held[0]!.length) this.held[0] = this.nearest(x, z, 4);
    for (const q of this.held[0]!) this.has.add(q);
  }
  private readonly half: number;
  init: Init | null = null;

  /** Squares not held that reach into r m round (x, z). */
  private missing(x: number, z: number, r: number): number[] {
    const out: number[] = [];
    for (const s of this.all) {
      const dx = Math.max(0, Math.abs(s.x - x) - this.half);
      const dz = Math.max(0, Math.abs(s.z - z) - this.half);
      if (!this.has.has(s.q) && dx * dx + dz * dz < r * r) out.push(s.q);
    }
    return out;
  }

  private nearest(x: number, z: number, n: number): number[] {
    const d = (s: { x: number; z: number }): number => (s.x - x) ** 2 + (s.z - z) ** 2;
    return this.all
      .filter((s) => !this.has.has(s.q))
      .sort((a, b) => d(a) - d(b))
      .slice(0, n)
      .map((s) => s.q);
  }

  /** Every command that goes to the simulation passes here. */
  hear(m: MainToSim): void {
    if (m.t === 'init') this.init = m;
    if (!LASTING.has(m.t)) return;
    this.said.set(m.t, m);
    this.saidN++;
  }

  /** The camera is at (x, z) now, or will be there in a moment (`soon`: a flight began). */
  look(now: number, x: number, z: number, soon = false): void {
    if (!soon && now - this.lastCheck < CHECK_MS) return;
    this.lastCheck = now;
    if (this.adding) return;
    if (this.missing(x, z, this.need).length) return this.grow(this.missing(x, z, this.need + AHEAD_M));
    this.restSince ||= now;
    const rest = now - this.restSince;
    if (this.ahead && !this.usable) return;
    if (this.ahead && this.has.size < QUIET_SQUARES && this.has.size < this.all.length) {
      if (rest > QUIET_MS) this.grow(this.nearest(x, z, Math.min(QUIET_STEP, QUIET_SQUARES - this.has.size)));
    } else if (rest > IDLE_MS && this.helper) {
      this.helper.terminate();
      this.helper = null;
    }
  }

  private grow(add: number[]): void {
    if (!add.length || !this.init || this.failed > 2) return;
    if (!this.helper) {
      this.helper = new Worker(new URL('../../sim/region/grow-worker.ts', import.meta.url), {
        type: 'module',
      });
      const { port1, port2 } = new MessageChannel();
      this.helper.postMessage({ port: port1 }, [port1]);
      this.post({ t: 'grow-port', port: port2 }, [port2]);
      this.helper.onmessage = (ev: MessageEvent<{ error: string }>) => this.fail(ev.data.error);
      this.helper.onerror = (ev) => this.fail(ev.message);
    }
    this.adding = add;
    const data = { ...this.init.data, region: this.held.map((b) => [...b]) };
    const order: GrowOrder = {
      init: { ...this.init, data },
      said: [...this.said.values()],
      n: this.saidN,
      add,
    };
    this.helper.postMessage(order);
  }

  /** The simulation holds the new squares (`ok`), or a lasting command came in between: once more. */
  done(ok: boolean): void {
    if (ok && this.adding) {
      this.held.push(this.adding);
      for (const q of this.adding) this.has.add(q);
      this.grown++;
      this.failed = 0;
    }
    this.adding = null;
    this.restSince = 0;
  }

  private fail(why: string): void {
    console.error('the simulation could not take in more of the city:', why);
    this.failed++;
    this.helper?.terminate();
    this.helper = null;
    this.done(false);
  }

  dispose(): void {
    this.helper?.terminate();
    this.helper = null;
  }
}
