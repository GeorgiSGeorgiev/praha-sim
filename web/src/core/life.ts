// A person's own small life for their card (user 2026-12-28): what they do for a living, who waits at home, what they
// like, why they are out right now and what their day has been like. All invented from the person's own number, so the
// same person always tells the same story, and only when their card is open: the simulation knows nothing of it and it
// costs nothing per frame. It never contradicts what is seen: the errand follows the place they really walk to, the
// work their age and the hour, the weather the sky. Everyday things only, no drama. Words: i18n keys `life.*`.
import { ARCH } from '../sim/peds/archetypes';

/** The hour, the kind of day and the weather outside. */
export interface Moment {
  hour: number;
  weekend: boolean;
  /** Pleasant enough to sit outside; rain or snow falls. */
  fine: boolean;
  wet: boolean;
}

export interface LifeAsk extends Moment {
  id: number;
  arch: number;
  age: number;
  /** Residents: people in the household (1–4) and what they do; visitors: none. */
  household?: number;
  does?: 'studies' | 'works' | 'retired' | 'home';
  /** Kind of place they go to (SPOT), or -1 while they stay. */
  goal: number;
  doing: string;
}

export interface Life {
  /** i18n keys after `life.`; null: nothing to tell. */
  work: string | null;
  home: string | null;
  likes: string;
  errand: string | null;
  later: string | null;
  /** What made the day better or worse, with points on the 0–100 scale of happiness. */
  day: { key: string; points: number }[];
}

const range = (what: string, n: number): string[] => Array.from({ length: n }, (_, k) => `${what}.${k}`);
/** How many of each there are in en.json and cs.json (tests/unit/life.test.ts checks). */
export const LIFE_COUNTS = {
  job: 32,
  school: 4,
  uni: 12,
  'likes.any': 20,
  'likes.old': 6,
  'likes.guest': 8,
  'good.any': 10,
  'bad.any': 8,
  'good.guest': 5,
  'bad.guest': 3,
  'later.any': 8,
  'later.guest': 5,
  'go.0': 5,
  'go.1': 5,
  'go.2': 6,
  'go.3': 3,
  'go.4': 4,
  'go.5': 4,
  'go.6': 3,
  'go.7': 4,
  'go.8': 4,
  'go.9': 3,
  'go.10': 4,
  'guest.0': 3,
  'guest.1': 4,
  'guest.2': 3,
  'guest.5': 5,
  'guest.8': 2,
  'child.go': 3,
} as const;
type Pool = keyof typeof LIFE_COUNTS;
export const lifeKeys = (): string[] =>
  Object.entries(LIFE_COUNTS).flatMap(([k, n]) => range(k, n)).concat([
    'home.alone', 'home.flatmates', 'home.partner', 'home.child1', 'home.child2', 'home.parents', 'home.parent1', 'home.family',
    'go.dog', 'go.run', 'go.pram', 'go.work', 'go.fromWork', 'go.class', 'go.drunk', 'go.sit', 'go.photo',
    'day.fine', 'day.wet',
  ]); // prettier-ignore

/** An even number in [0, 1) from a person's number and what is asked about them (mulberry32). */
function chance(id: number, about: string): number {
  let a = Math.imul(id ^ 0x5bd1e995, 0x9e3779b1);
  for (let k = 0; k < about.length; k++) a = Math.imul(a ^ about.charCodeAt(k), 0x01000193);
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function one(id: number, pool: Pool, salt = ''): string {
  return `${pool}.${Math.floor(chance(id, pool + salt) * LIFE_COUNTS[pool])}`;
}

function homeOf(a: LifeAsk): string | null {
  const n = a.household;
  if (!n) return null;
  if (n === 1) return 'home.alone';
  const young = a.age < 26;
  const r = chance(a.id, 'home');
  if (a.arch === ARCH.pram) return n < 3 ? 'home.parent1' : n === 3 ? 'home.child1' : 'home.child2';
  if (young && a.does === 'studies') return a.age < 19 || r < 0.5 ? 'home.parents' : 'home.flatmates';
  if (n === 2) return a.age < 60 && r < 0.12 ? 'home.parent1' : 'home.partner';
  if (a.age < 24) return 'home.parents';
  if (a.age > 58) return 'home.family';
  return n === 3 ? 'home.child1' : 'home.child2';
}

function workOf(a: LifeAsk): string | null {
  if (a.does === 'studies') return a.age < 19 ? one(a.id, 'school') : one(a.id, 'uni');
  if (a.does === 'works' || a.does === 'retired') return one(a.id, 'job');
  return null;
}

function errandOf(a: LifeAsk, guest: boolean): string | null {
  const { id, arch } = a;
  if (a.doing === 'sit') return 'go.sit';
  if (a.doing === 'photo') return 'go.photo';
  if (arch === ARCH.dog) return 'go.dog';
  if (arch === ARCH.jogger) return 'go.run';
  if (arch === ARCH.drunk) return 'go.drunk';
  if (a.goal < 0) return null;
  const at = `${a.goal}`;
  if (guest) return `guest.${at}` in LIFE_COUNTS ? one(id, `guest.${at}` as Pool) : one(id, 'guest.0');
  if (arch === ARCH.pram) return chance(id, at) < 0.6 ? one(id, 'child.go') : 'go.pram';
  if (!a.weekend && a.does === 'works') {
    if (a.hour >= 6 && a.hour < 9.5 && (a.goal === 4 || a.goal === 8 || a.goal === 10)) return 'go.work';
    if (a.hour >= 15.5 && a.hour < 19 && (a.goal === 8 || a.goal === 10)) return 'go.fromWork';
  }
  if (a.does === 'studies' && a.goal === 3) return 'go.class';
  const pool = `go.${at}`;
  return one(id, (pool in LIFE_COUNTS ? pool : 'go.0') as Pool, at);
}

export function lifeOf(a: LifeAsk): Life {
  const guest = a.does === undefined;
  const { id } = a;
  const day: Life['day'] = [];
  // one everyday thing, pleasant twice as often as not; one in four has nothing to tell
  const r = chance(id, 'day');
  if (r < 0.5) day.push({ key: one(id, guest ? 'good.guest' : 'good.any'), points: 3 + Math.floor(chance(id, 'p') * 5) }); // prettier-ignore
  else if (r < 0.75) day.push({ key: one(id, guest ? 'bad.guest' : 'bad.any'), points: -2 - Math.floor(chance(id, 'p') * 5) }); // prettier-ignore
  if (a.wet) day.push({ key: 'day.wet', points: guest ? -4 : -2 });
  else if (a.fine && a.hour >= 8 && a.hour < 20) day.push({ key: 'day.fine', points: 3 });
  const old = a.age >= 66 && chance(id, 'old') < 0.6;
  return {
    work: guest ? null : workOf(a),
    home: homeOf(a),
    likes: one(id, guest ? 'likes.guest' : old ? 'likes.old' : 'likes.any'),
    errand: errandOf(a, guest),
    later: a.hour < 19 ? one(id, guest ? 'later.guest' : 'later.any') : null,
    day,
  };
}
