// A power outage as one sees it (user 2026-12-22: "power outage, yet the lights are still on"): inside the
// area the windows and shop fronts of every building go dark, after a few flickers, and only here and there
// a candle or a torch is left; by day the shops stand dark behind their glass. When the power returns the
// lights flicker on again. Vehicles keep their own lights; signals are dark in the simulation already
// (sim/events/outage.ts). Four numbers per outage in a uniform the building shader reads: no draws.
import { EVENT, type SimEvent } from '../../sim/protocol';
import { FILM_DARK, MAX_OUTAGES, shared } from '../materials';

/** Seconds of flickering before the lights are out (or on again). */
const FLICKER_S = 1.6;

interface Cut {
  id: number;
  slot: number;
  on: boolean;
  /** Seconds since it failed or returned. */
  t: number;
}

export class PowerLayer {
  private readonly cuts: Cut[] = [];
  private rev = -1;

  update(dt: number, events: readonly SimEvent[], rev: number): void {
    if (rev !== this.rev) {
      this.rev = rev;
      this.read(events);
    }
    for (let k = this.cuts.length - 1; k >= 0; k--) {
      const c = this.cuts[k]!;
      c.t += dt;
      const v = shared.uOutage.value[c.slot]!;
      const u = Math.min(1, c.t / FLICKER_S);
      // how dark: on and off unevenly at first, then for good
      const beat = Math.sin(c.t * 23) * Math.sin(c.t * 9.1 + 1) > 0.1 ? 1 : 0;
      const dark = u >= 1 ? 1 : Math.max(beat * 0.9, u > 0.8 ? 0.8 : 0);
      v.w = c.on ? dark : u >= 1 ? 0 : 1 - dark;
      if (!c.on && u >= 1) this.cuts.splice(k, 1);
    }
  }

  private read(events: readonly SimEvent[]): void {
    for (const c of this.cuts)
      if (c.on && !events.some((e) => e.id === c.id && e.kind === EVENT.outage)) {
        c.on = false;
        c.t = 0;
      }
    for (const e of events) {
      if (e.kind !== EVENT.outage || this.cuts.some((c) => c.id === e.id)) continue;
      let slot = 0;
      while (this.cuts.some((c) => c.slot === slot)) slot++;
      if (slot >= MAX_OUTAGES - FILM_DARK) continue;
      shared.uOutage.value[slot]!.set(e.x, e.z, e.items[0] ?? 0, 0);
      this.cuts.push({ id: e.id, slot, on: true, t: 0 });
    }
  }

  dispose(): void {
    for (const v of shared.uOutage.value) v.w = 0;
  }
}
