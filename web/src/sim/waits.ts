// Who waits, for what and for whom (M9 round 1, traffic step 1): one row per vehicle that stands and per person
// who waits, for the debug view (render/waits-view.ts, ?waits=1), the tests and the tools (query 'waits').
import type { SimWorld } from './world';

/** Why something waits. 1 to 16 are the WHY_* of traffic/vehicles.ts. */
export const WAIT = {
  leader: 1,
  signal: 2,
  yield: 3,
  right: 4,
  junction: 5,
  box: 6,
  merge: 7,
  person: 8,
  transit: 9,
  car: 10,
  crosser: 11,
  ahead: 12,
  park: 13,
  next: 14,
  hold: 15,
  closed: 16,
  /** On a plan out of a jam, or standing by until the other is past. */
  plan: 17,
  // trams, buses, trains (transit/hold.ts holdWhy + TRANSIT0)
  body: 21,
  tramRed: 22,
  track: 23,
  braking: 24,
  tramBox: 25,
  keepClear: 26,
  // people
  pedRed: 41,
  pedBody: 42,
  pedComes: 43,
  pedTram: 44,
  pedPress: 45,
  pedBlue: 46,
  /** Held up on the way by a vehicle. */
  pedSide: 47,
} as const;
export const TRANSIT0 = 20;

/** What a vehicle is doing: driving its lane, or a manoeuvre out of a jam. */
export const MAN = { none: 0, go: 1, aside: 2, back: 3, other: 4, standBy: 5, escape: 6 } as const;

/** Columns of a row. */
export const WR = {
  slot: 0,
  x: 1,
  z: 2,
  kind: 3,
  secs: 4,
  why: 5,
  by: 6,
  bx: 7,
  bz: 8,
  man: 9,
  id: 10,
} as const;

/** Appends the row of agent `slot`, waiting for agent `by` (-1: nobody, a light or a rule). */
export function waitRow(
  w: SimWorld,
  out: number[][],
  slot: number,
  secs: number,
  why: number,
  by: number,
  man = 0,
): void {
  const A = w.agents;
  const r = (v: number): number => Math.round(v * 10) / 10;
  const has = by >= 0 && A.id[by]! > 0;
  out.push([
    slot,
    r(A.pos[slot * 4]!),
    r(A.pos[slot * 4 + 2]!),
    A.kind[slot]!,
    r(secs),
    why,
    has ? by : -1,
    has ? r(A.pos[by * 4]!) : 0,
    has ? r(A.pos[by * 4 + 2]!) : 0,
    man,
    A.id[slot]!,
  ]);
}

/** A system whose agents can wait. */
export interface Waiting {
  waits?(w: SimWorld, out: number[][]): void;
}

export function waitRows(w: SimWorld, systems: readonly Waiting[]): number[][] {
  const out: number[][] = [];
  for (const s of systems) s.waits?.(w, out);
  return out;
}
