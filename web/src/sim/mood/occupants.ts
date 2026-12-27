// Who sits in a car, van or lorry (M9 part 3): invented, first names only, from the same names and ages as the
// people on the streets (people.ts). The vehicle's id decides, so the same car always has the same people in it.
// Of children only that they are there. In service vehicles, taxis' passengers and on trams nobody is named.
import { isCarKind, KIND } from '../kinds';
import type { HomesFile } from './model';
import { personAt } from './people';

export interface Occupant {
  /** '' for a child or a passenger of whom nothing is told. */
  name: string;
  age: number;
  role: 'driver' | 'rider' | 'passenger' | 'child';
}

/** People in a car: one, two, three, four (estimate: about 1.35 on average). */
const IN_CAR = [0.73, 0.2, 0.05, 0.02];
/** A second person in a van or lorry; somebody riding in a taxi; a child among a car's passengers (estimates). */
const MATE = 0.25;
const FARE = 0.6;
const CHILD = 0.4;

const PRIVATE = new Set<number>([KIND.motorcycle, KIND.moped, KIND.bicycle, KIND.escooter]);
const WORK = new Set<number>([KIND.van, KIND.taxi, KIND.truck, KIND.truck35, KIND.truck18, KIND.tractor]);

/** Even numbers in [0, 1) from a vehicle's id and a counter. */
export function idDice(id: number, k: number): number {
  let t = Math.imul((id + 1) ^ 0x51ed27, 0x85ebca6b) + Math.imul(k + 1, 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), 1 | t);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** The people in vehicle `id`; empty where nothing is made up. */
export function occupantsOf(f: HomesFile, ids: Uint32Array, id: number, kind: number): Occupant[] {
  if (!ids.length || (!isCarKind(kind) && !PRIVATE.has(kind) && !WORK.has(kind))) return [];
  const works = WORK.has(kind);
  const grown = (k: number, role: Occupant['role']): Occupant | null => {
    for (let q = 0; q < 12; q++) {
      const home = Math.floor(idDice(id, 100 * k + 2 * q) * ids.length);
      const p = personAt(f, ids, home, 1 + Math.floor(idDice(id, 100 * k + 2 * q + 1) * 2 ** 31));
      if (p && p.age <= (works ? 64 : 79)) return { name: p.name, age: p.age, role };
    }
    return null;
  };
  const wheels = kind >= KIND.motorcycle && kind <= KIND.escooter;
  const first = grown(1, wheels ? 'rider' : 'driver');
  if (!first) return [];
  const out = [first];
  if (kind === KIND.taxi) {
    if (idDice(id, 1) < FARE) out.push({ name: '', age: 0, role: 'passenger' });
  } else if (works) {
    const mate = idDice(id, 1) < MATE ? grown(2, 'passenger') : null;
    if (mate) out.push(mate);
  } else if (kind === KIND.roadster) {
    // (two seats, and both are seen)
    out.push(grown(2, 'passenger') ?? { name: '', age: 0, role: 'passenger' });
  } else if (isCarKind(kind)) {
    let r = idDice(id, 1);
    let more = 0;
    while (more < IN_CAR.length - 1 && (r -= IN_CAR[more]!) >= 0) more++;
    for (let k = 0; k < more; k++) {
      const p = idDice(id, 2 + k) < CHILD ? null : grown(2 + k, 'passenger');
      out.push(p ?? { name: '', age: 0, role: 'child' });
    }
  }
  return out;
}
