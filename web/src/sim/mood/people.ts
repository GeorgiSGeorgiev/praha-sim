// Who a passer-by is (M8 part 8): an invented resident. First name, age, household and what they do are drawn
// from the census shares of the district they live in, the home among the real houses by the people there;
// all from the agent's id and where they came into the scene, so the same person always gives the same
// answer. A first name only, never a surname, so nobody real is meant. Names are as
// international as the city (origins.ts); where a resident comes from is not told: they live here. A visitor has a first
// name, an age and the country they are from. Of children, officers and people without a home nothing is made up.
import { ARCH } from '../peds/archetypes';
import { ROLE } from '../peds/gather';
import { womanOf } from '../../core/skin';
import type { Census, HomesFile } from './model';
import { originOf, type Country } from './origins';

export interface Person {
  name: string;
  age: number;
  /** People in the household: 1–4 (4: four or more). */
  household: number;
  does: 'studies' | 'works' | 'retired' | 'home';
  /** Building id and place of the home, its district. */
  home: number;
  homeX: number;
  homeZ: number;
  district: string;
}

/** Ages of each kind of passer-by, as they look (estimates). */
const AGES: Partial<Record<number, [number, number]>> = {
  [ARCH.student]: [16, 27],
  [ARCH.office]: [22, 64],
  [ARCH.jogger]: [16, 64],
  [ARCH.dog]: [16, 79],
  [ARCH.pram]: [22, 44],
  [ARCH.elderly]: [66, 92],
  [ARCH.shopper]: [18, 79],
  [ARCH.cyclist]: [16, 64],
  [ARCH.drunk]: [19, 60],
};
/** Who is out near home: that many homes are drawn, and the nearest is theirs. */
const NEAR: Partial<Record<number, number>> = {
  [ARCH.dog]: 40,
  [ARCH.pram]: 40,
  [ARCH.elderly]: 40,
  [ARCH.jogger]: 12,
  [ARCH.shopper]: 12,
};
const OTHERS = 3;
const OLDEST = 92;
const YEAR = 2026;

/** Even numbers in [0, 1) from an id (mulberry32). */
function dice(seed: number): () => number {
  let a = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function draw(shares: readonly number[], r: number): number {
  let sum = 0;
  for (const s of shares) sum += s;
  let at = r * sum;
  for (let i = 0; i < shares.length; i++) if ((at -= shares[i]!) < 0) return i;
  return shares.length - 1;
}

/** An age within [lo, hi], as often as the census has it. */
export function ageOf(ages: Record<string, number>, lo: number, hi: number, r1: number, r2: number): number {
  const bands = Object.entries(ages).map(([k, share]) => {
    const a = parseInt(k, 10);
    const b = k.includes('-') ? Number(k.split('-')[1]) : OLDEST;
    const [from, to] = [Math.max(a, lo), Math.min(b, hi)];
    return { from, n: Math.max(0, to - from + 1), per: share / (b - a + 1) };
  });
  const k =
    bands[
      draw(
        bands.map((b) => b.n * b.per),
        r1,
      )
    ]!;
  return k.from + Math.floor(r2 * k.n);
}

/** Running sum of the people of the houses, for drawing one by them. */
const sums = new WeakMap<HomesFile, Float64Array>();
function sumsOf(f: HomesFile): Float64Array {
  let s = sums.get(f);
  if (!s) {
    s = new Float64Array(f.people.length);
    let n = 0;
    for (let i = 0; i < s.length; i++) s[i] = n += f.people[i]!;
    sums.set(f, s);
  }
  return s;
}

function houseAt(s: Float64Array, r: number): number {
  const at = r * s[s.length - 1]!;
  let [a, b] = [0, s.length - 1];
  while (a < b) {
    const m = (a + b) >> 1;
    if (s[m]! <= at) a = m + 1;
    else b = m;
  }
  return a;
}

function doesAt(age: number, arch: number, c: Census, r: number): Person['does'] {
  if (arch === ARCH.student || age < 19) return 'studies';
  if (age >= 65) return 'retired';
  if (arch === ARCH.pram) return 'home';
  if (arch === ARCH.office) return 'works';
  const { employed = 1, other = 0 } = c.activity;
  return r * (employed + other) < employed ? 'works' : 'home';
}

export function personOf(
  f: HomesFile,
  ids: Uint32Array,
  j: { id: number; arch: number; role: number; bornX: number; bornZ: number },
): Person | null {
  if (!AGES[j.arch] || !ids.length || j.role === ROLE.officer) return null;
  const roll = dice(j.id);
  const s = sumsOf(f);
  let home = 0;
  let best = Infinity;
  for (let k = NEAR[j.arch] ?? OTHERS; k > 0; k--) {
    const h = houseAt(s, roll());
    const d = Math.hypot(f.x[h]! - j.bornX, f.z[h]! - j.bornZ);
    if (d < best) [best, home] = [d, h];
  }
  return profile(f, ids, home, j.arch, roll, j.id);
}

/** Somebody grown up who lives in house `home` (its index): the ones who write in the city feed. */
export function personAt(f: HomesFile, ids: Uint32Array, home: number, seed: number): Person | null {
  return profile(f, ids, home, ARCH.shopper, dice(seed), seed);
}

/** A visitor to Prague, as their card tells. */
export interface Visitor {
  name: string;
  age: number;
  /** ISO code: CZ for somebody from elsewhere in the country. */
  code: string;
  country: { cs: string; en: string };
}

const VISITORS = [18, 74] as const;

function nameIn(f: HomesFile, from: Country | null, born: number, woman: boolean, r: number): string {
  const g = f.names!.find((n) => born >= n.born[0] && born <= n.born[1]) ?? f.names![0]!;
  const abroad = from && (woman ? from.women : from.men);
  const list = abroad?.length ? abroad : woman ? g.women : g.men;
  return list[Math.floor(r * list.length)]!;
}

/** A second even number for person `id`. */
const evenOf = (id: number): number => dice(id ^ 0x2f6e2b1)();

/** The visitor with agent id `id`; null without data. */
export function visitorOf(f: HomesFile, id: number): Visitor | null {
  if (!f.world || !f.names?.length) return null;
  const from = originOf(f.world, id, true, evenOf(id));
  const ages = f.districts.find((d) => d.people)?.people?.ages;
  if (!from || !ages) return null;
  const roll = dice(id);
  const age = ageOf(ages, VISITORS[0], VISITORS[1], roll(), roll());
  return {
    name: nameIn(f, from, YEAR - age, womanOf(id), roll()),
    age,
    code: from.code,
    country: from.name,
  };
}

function profile(
  f: HomesFile,
  ids: Uint32Array,
  home: number,
  arch: number,
  roll: () => number,
  id: number,
): Person | null {
  const range = AGES[arch];
  if (!range || !f.names?.length) return null;
  const d = f.districts[f.district[home]!]!;
  const census = d.people;
  if (!census) return null;
  const age = ageOf(census.ages, range[0], range[1], roll(), roll());
  const born = YEAR - age;
  const from = f.world ? originOf(f.world, id, false, evenOf(id)) : null;
  const name = nameIn(f, from, born, womanOf(id), roll());
  const h = census.households;
  const pram = arch === ARCH.pram;
  const size = 1 + draw([pram ? 0 : h['1']!, h['2']!, h['3']!, h['4+']!], roll());
  return {
    name,
    age,
    household: size,
    does: doesAt(age, arch, census, roll()),
    home: ids[home]!,
    homeX: f.x[home]!,
    homeZ: f.z[home]!,
    district: d.name,
  };
}
