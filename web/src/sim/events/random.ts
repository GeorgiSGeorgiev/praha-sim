// Random disasters (M6b Part 6), off until the user turns them on: now and then one of the ticked kinds
// strikes, at the chosen pace (events per game day are gameplay estimates). It only draws when and where;
// the disaster itself starts by the same command the drawer sends, so it runs and shows like any other.
// Own seeded random stream: the rest of the city draws the same numbers with this on or off.
import { Rng } from '../../core/rng';
import type { MainToSim } from '../protocol';
import type { SimSystem, SimWorld } from '../world';

export const RANDOM_KINDS = [
  'fire',
  'crash',
  'waterMain',
  'tramBreakdown',
  'outage',
  'flood',
  'cityEvent',
] as const;
export type RandomKind = (typeof RANDOM_KINDS)[number];

/** Expected disasters per game day (24 real minutes at 1×). */
export const PER_DAY = { rare: 2, normal: 5, often: 12 } as const;
export type RandomPace = keyof typeof PER_DAY;

/** No new one while this many events run. */
const MAX_RUNNING = 4;
/** The clock counts at most this much per tick (h): a skip or a season change brings no salvo. */
const MAX_STEP_H = 0.25;
/** The first one comes at least this long after another (h). */
const GAP_H = 0.4;
/** How far from the view they happen (m): crashes and trams need vehicles being driven there. */
const NEAR_M = 400;
const FAR_M = 1400;
const FLOOD_PEAKS = [1500, 2230, 2720, 3440, 4020];
/** (Pools: one of the protests, of the film sets; events/gatherings.ts.) */
const CITY_EVENTS = ['event-prague-marathon', 'protest', 'protest', 'film'];

export class RandomDisasters implements SimSystem {
  readonly name = 'random';
  private rng: Rng | null = null;
  private perDay = 0;
  private kinds: RandomKind[] = [];
  /** Game hours until the next one. */
  private wait = Infinity;
  private last = NaN;
  private started = 0;
  private lastKind = -1;
  private readonly pt = new Float64Array(4);

  /** `start` hands a command to every system, as one from the main thread would be. */
  constructor(private readonly start: (w: SimWorld, cmd: MainToSim) => void) {}

  init(w: SimWorld): void {
    this.rng = w.rng.fork('random-disasters');
  }

  onCommand(_w: SimWorld, cmd: MainToSim): void {
    if (cmd.t !== 'random') return;
    this.kinds = RANDOM_KINDS.filter((k) => cmd.kinds.includes(k));
    this.perDay = this.kinds.length ? Math.max(0, cmd.perDay) : 0;
    this.wait = this.draw();
  }

  /** Hours to the next one: exponential, after the least gap. */
  private draw(): number {
    if (!this.perDay || !this.rng) return Infinity;
    const mean = Math.max(0.1, 24 / this.perDay - GAP_H);
    return GAP_H - Math.log(1 - this.rng.next()) * mean;
  }

  tick(w: SimWorld): void {
    const h = Number.isNaN(this.last) ? 0 : (w.time - this.last) / 3_600_000;
    this.last = w.time;
    if (!this.perDay) return;
    this.wait -= Math.min(MAX_STEP_H, Math.max(0, h));
    if (this.wait > 0 || w.events.size >= MAX_RUNNING) return;
    this.wait = this.draw();
    const kind = this.rng!.pick(this.kinds);
    const cmd = this.command(w, kind);
    if (!cmd) return;
    this.started++;
    this.lastKind = RANDOM_KINDS.indexOf(kind);
    this.start(w, cmd);
  }

  private command(w: SimWorld, kind: RandomKind): MainToSim | null {
    const rng = this.rng!;
    if (kind === 'flood')
      // one flood at a time, and none over one the user set by hand
      return w.flood.q > 0 ? null : { t: 'flood', course: rng.pick(FLOOD_PEAKS) };
    if (kind === 'cityEvent') return { t: 'cityEvent', id: rng.pick(CITY_EVENTS) };
    const moving = kind === 'crash' || kind === 'tramBreakdown';
    if (!this.place(w, moving ? NEAR_M : FAR_M)) return null;
    const x = this.pt[0]!;
    const z = this.pt[1]!;
    if (kind === 'fire') return { t: 'fire', x, z };
    if (kind === 'crash') return { t: 'accident', x, z };
    if (kind === 'waterMain') return { t: 'waterMain', x, z };
    if (kind === 'outage') return { t: 'outage', x, z };
    return { t: 'tramBreakdown', x, z };
  }

  /** A home within r of the view, the fuller of two (more people, more goes wrong); else a street. */
  private place(w: SimWorld, r: number): boolean {
    const rng = this.rng!;
    const cx = w.window.camX;
    const cz = w.window.camZ;
    const homes = w.flood.homes;
    let best = -1;
    for (let t = 0, n = 0; homes && homes.x.length && t < 400 && n < 2; t++) {
      const b = rng.int(0, homes.x.length);
      if (!homes.people[b] || Math.hypot(homes.x[b]! - cx, homes.z[b]! - cz) > r) continue;
      n++;
      if (best < 0 || homes.people[b]! > homes.people[best]!) best = b;
    }
    if (best >= 0) {
      this.pt[0] = homes!.x[best]!;
      this.pt[1] = homes!.z[best]!;
      return true;
    }
    const a = rng.next() * Math.PI * 2;
    const d = Math.sqrt(rng.next()) * r;
    return !!w.nearestRoad?.(cx + Math.cos(a) * d, cz + Math.sin(a) * d, r, this.pt);
  }

  stats(): Record<string, number> {
    return { on: this.perDay ? 1 : 0, started: this.started, lastKind: this.lastKind };
  }
}
