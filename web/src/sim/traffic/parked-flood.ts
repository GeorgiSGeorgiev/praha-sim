// Parked cars and the flood (M6b Part 2, user 2026-12-18: "most leave, some remain, are marked damaged
// (visually damaged) and are towed after the flood"). When a street is closed by the water, the cars
// parked on it are dealt with once: about LEAVE_SHARE of them pull out and drive off (their owners
// moved them before the water came; an estimate), the rest stay and are marked damaged (FLAG_DAMAGED:
// drawn mud-stained, lamps dark). Spaces on a flooded street are not filled again. Once the street
// reopens, the damaged cars are taken away one at a time, TOW_EVERY_S apart per street (faded where
// seen; the tow trucks themselves are not drawn: a simplification).
// The same goes for a street dug up or given to a race or a rally: its parked cars drive off, and what
// still stands there after TOW_WORKS_S is towed.
import { FLAG_DAMAGED } from '../protocol';
import type { SimWorld } from '../world';
import type { ClosedLinks } from './closed';
import type { Links } from './links';
import type { Parking } from './parking';

/** Share of the parked cars that leave before the water comes (estimate). */
const LEAVE_SHARE = 0.85;
/** One damaged car is taken away per street this often after it reopens (agent s; estimate). */
const TOW_EVERY_S = 40;
/** ... and from a street that must be free of parked cars after this long (agent s; estimate). */
const TOW_WORKS_S = 45;
/** Tries per tick to pull a leaving car out (the lane needs room). */
const LEAVE_TRIES = 8;

/** Stable 0–1 per space (no RNG draw: the same cars leave whatever the order). */
function hash01(k: number): number {
  let h = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x165667b1);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export class ParkedFlood {
  /** Per space: 0 untouched, 1 to leave, 2 damaged and staying. */
  private readonly state: Uint8Array;
  /** Per link: flooded now (spaces not filled), and when its next damaged car is towed (agent s). */
  readonly wet: Uint8Array;
  private readonly towAt: Float32Array;
  private rev = -1;
  /** Per link: flooded or closed for works (spaces not filled); the last map of the closures; when what is left is towed. */
  readonly noFill: Uint8Array;
  private maps = 0;
  private worksEnd = Infinity;
  private readonly leaving: number[] = [];
  /** Counters (stats). */
  left = 0;
  damaged = 0;
  towed = 0;

  constructor(
    private readonly L: Links,
    P: Parking,
  ) {
    this.state = new Uint8Array(P.spaces);
    this.wet = new Uint8Array(L.n);
    this.noFill = new Uint8Array(L.n);
    this.towAt = new Float32Array(L.n).fill(Infinity);
  }

  /** Cars parked on a stretch closed for works, a race or a rally leave; its spaces stay empty meanwhile. */
  private works(P: Parking, closed: ClosedLinks, t: number): void {
    for (let l = 0; l < this.L.n; l++) {
      this.noFill[l] = this.wet[l]! | closed.bare[l]!;
      if (!closed.bare[l]) continue;
      for (let k = P.spStart[l]!; k < P.spStart[l + 1]!; k++) {
        if (P.spSlot[k]! < 0 || this.state[k] || P.spS[k]! < closed.b0[l]! || P.spS[k]! > closed.b1[l]!)
          continue;
        this.state[k] = 1;
        this.leaving.push(k);
        this.worksEnd = t + TOW_WORKS_S;
      }
    }
  }

  tick(
    w: SimWorld,
    P: Parking,
    closed: ClosedLinks,
    t: number,
    launch: (k: number, l: number, slot: number) => boolean,
  ): void {
    const f = w.flood;
    if (closed.maps !== this.maps) {
      this.maps = closed.maps;
      this.works(P, closed, t);
    }
    if (this.worksEnd < t) {
      this.worksEnd = Infinity;
      for (let l = 0; l < this.L.n; l++)
        if (closed.bare[l])
          for (let k = P.spStart[l]!; k < P.spStart[l + 1]!; k++) {
            const slot = P.spSlot[k]!;
            if (slot < 0 || this.state[k] !== 1) continue;
            this.state[k] = 0;
            const o = slot * 4;
            w.agents.despawn(P.vacate(k), !w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!));
            this.towed++;
          }
    }
    if (f.rev !== this.rev) {
      this.rev = f.rev;
      this.remap(w, P, closed, t);
    }
    // the leaving ones pull out as their lane has room
    for (let n = 0; n < LEAVE_TRIES && this.leaving.length; n++) {
      const k = this.leaving[this.leaving.length - 1]!;
      const slot = P.spSlot[k]!;
      if (slot < 0 || this.state[k] !== 1) {
        this.leaving.pop();
        continue;
      }
      if (!launch(k, P.linkOf(k), slot)) {
        // (the next one tries: whoever stands beside this one may stay for long)
        this.leaving.unshift(this.leaving.pop()!);
        continue;
      }
      P.vacate(k);
      this.state[k] = 0;
      this.leaving.pop();
      this.left++;
    }
    // towing after the water: one damaged car per reopened street every TOW_EVERY_S
    if (w.tick % 10 === 0) this.tow(w, P, t);
  }

  private remap(w: SimWorld, P: Parking, closed: ClosedLinks, t: number): void {
    const L = this.L;
    const f = w.flood;
    for (let l = 0; l < L.n; l++) {
      const wet = f.q > 0 && f.roadQ !== null && l >> 1 < f.roadQ.length && f.roadClosed(l >> 1) ? 1 : 0;
      if (wet === this.wet[l]) continue;
      this.wet[l] = wet;
      this.noFill[l] = wet | closed.bare[l]!;
      const a = P.spStart[l]!;
      const b = P.spStart[l + 1]!;
      if (wet) {
        this.towAt[l] = Infinity;
        for (let k = a; k < b; k++) {
          const slot = P.spSlot[k]!;
          if (slot < 0 || this.state[k] !== 0) continue;
          if (hash01(k) < LEAVE_SHARE) {
            this.state[k] = 1;
            this.leaving.push(k);
          } else {
            this.state[k] = 2;
            w.agents.flags[slot] = w.agents.flags[slot]! | FLAG_DAMAGED;
            this.damaged++;
          }
        }
      } else this.towAt[l] = t + TOW_EVERY_S;
    }
  }

  private tow(w: SimWorld, P: Parking, t: number): void {
    const L = this.L;
    for (let l = 0; l < L.n; l++) {
      if (this.towAt[l]! > t) continue;
      const a = P.spStart[l]!;
      const b = P.spStart[l + 1]!;
      let found = false;
      for (let k = a; k < b && !found; k++) {
        if (this.state[k] !== 2) continue;
        this.state[k] = 0;
        const slot = P.spSlot[k]!;
        if (slot < 0) continue;
        found = true;
        const o = slot * 4;
        w.agents.flags[slot] = w.agents.flags[slot]! & ~FLAG_DAMAGED;
        w.agents.despawn(P.vacate(k), !w.window.hidden(w.agents.pos[o]!, w.agents.pos[o + 2]!));
        this.towed++;
      }
      this.towAt[l] = found ? t + TOW_EVERY_S : Infinity;
    }
  }

  /** A space emptied by other means (the car was dropped or drove off) is untouched again. */
  forget(k: number): void {
    this.state[k] = 0;
  }
}
