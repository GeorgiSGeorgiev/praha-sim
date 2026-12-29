// Protests, marches, parades, gatherings and film sets (city_events.json version 3, laid out by the pipeline's
// pack/gatherings.py and pack/film_sets.py), and how a column walks its way. Shared by the simulation, which shuts the
// streets, by the drawing and by the panels; no three.js, no DOM.
import type { FightRow, Player, ShotRow } from './acting/bake';
import type { Step } from './film-take';
import { pragueParts } from './clock';
import type { Schedule } from './fairs';
import { seasonOfMonth, type Season } from './season';
import { sunAt } from './sun';

export type StreetKind = 'protest' | 'march' | 'parade' | 'gathering' | 'film' | 'chase';
export type StreetTheme =
  | 'space'
  | 'pride'
  | 'mikulas'
  | 'kings'
  | 'masks'
  | 'witches'
  | 'baroque'
  | 'martin'
  | 'lanterns'
  | 'candles'
  | 'couples'
  | 'party'
  | 'remembrance'
  | 'fansRed'
  | 'fansGreen'
  | 'fog'
  | 'gala'
  | 'cold'
  | 'stunt'
  | 'duel'
  | 'neon';

interface Text {
  cs: string;
  en: string;
}

/** Someone of a film: what they play, or what they did (published credits). */
export interface Credit {
  name: string;
  role?: string;
  job?: Text;
  /** 1 a woman, 0 a man (data/curated/film_people.yaml); left out: not known. */
  woman?: 0 | 1;
}

/** What is played on a film set (pipeline pack/film_scripts.py), in scene metres. */
export interface FilmScene {
  key: string;
  title?: Text;
  /** What happens, step by step; what is known of the shoot. */
  beats?: Text[];
  facts?: Text[];
  /** In reality this was shot inside the building. */
  inside?: boolean;
  /** The frame of the scene: x, z, the way its front looks. */
  at?: [number, number, number];
  /** Seconds from "action" to the end. */
  len?: number;
  acts?: Player[];
  /** Moves of a fight, shots (core/acting/bake.ts). */
  fights?: FightRow[];
  shots?: ShotRow[];
  /** Steps over the street: x, z, down which way, long, wide, one step deep (m). */
  stairs?: [number, number, number, number, number, number][];
  /** Rails one slides on: from x, z to x, z, their top over the ground. */
  rails?: [number, number, number, number, number][];
  /** Things that move: piece, colour, steps; `hit`: run into at (s), the damage (agents/batch.ts), rocks to this side; `roll`: from – to (s) it goes over onto its roof, to its right (1) or left. */
  movers?: {
    name: string;
    color: number;
    steps: Step[];
    hit?: [number, number, number];
    roll?: [number, number, number];
    /** There only from – to (s); it lies on the ground as this other piece does (a door hangs on its car). */
    seen?: [number, number];
    part?: string;
  }[];
  /** seconds, what, x, z, height, how long; "window": which one, instead of x. */
  cues?: [number, string, number, number, number, number][];
  /** seconds, before, after, x, z, direction. */
  swaps?: [number, string | null, string | null, number, number, number][];
  director?: { at: [number, number]; to: [number, number]; act: number; card: number } | null;
  camera?: [number, number, number];
  /** Where one sees it best: x, z, y of the eye, then of what it looks at. */
  view?: number[];
  /** Light of its own: kind (render/street/glow.ts), x, z, y, wide, high, colour, strength, direction, flicker. */
  lights?: number[][];
  /** Ways of those who carry things: x, z – x, z. */
  walks?: [number, number, number, number][];
}

/** What a shoot waits for: it never changes the city's weather or clock when it begins by itself. */
export interface FilmNeeds {
  /** 1 at night, 0 by day. */
  night?: 0 | 1;
  weather?: 'fog' | 'snow' | 'rain';
  season?: Season;
}

/** The city now, as far as a shoot asks for it; `umbrellas` 0–1: how many put them up. */
export interface CityNow {
  time: number;
  fog: number;
  snowCm: number;
  umbrellas: number;
}

const NIGHT_DEG = -5;
/** Dark enough for a night shoot. */
export const nightAt = (time: number): boolean => sunAt(new Date(time)).altitudeDeg < NIGHT_DEG;

/** What of its needs is not there yet. */
export function missing(n: FilmNeeds | undefined, c: CityNow): (keyof FilmNeeds)[] {
  const out: (keyof FilmNeeds)[] = [];
  if (!n) return out;
  if (n.season && seasonOfMonth(pragueParts(c.time).month) !== n.season) out.push('season');
  if (
    n.weather === 'fog' ? c.fog < 0.35 : n.weather === 'snow' ? c.snowCm < 1 : n.weather && c.umbrellas < 0.2
  )
    out.push('weather');
  if (n.night !== undefined && nightAt(c.time) !== !!n.night) out.push('night');
  return out;
}

export interface StreetEventDef {
  id: string;
  kind: StreetKind;
  /** Which button starts one of these at random. */
  pool?: 'protest' | 'film' | 'chase';
  theme?: StreetTheme;
  name: Text;
  note?: Text;
  x: number;
  z: number;
  /** Shut streets (x, z pairs). */
  lines: number[][];
  /** How long it lasts (h of the clock); a march, a parade and the chase last until they are through. */
  hours: number;
  /** People there (an estimate of the real number); `walkers`: drawn in the column. */
  people: number;
  walkers?: number;
  /** The speaker's place: x, z, the way the crowd looks, 1 a big stage. */
  stage?: [number, number, number, number];
  /** Where people stand (x, z), from the front to the back. */
  stand?: number[];
  police?: [number, number, number][];
  vans?: [number, number, number][];
  /** Rows of barriers across a shut street: x, z, direction, half width. */
  gates?: [number, number, number, number][];
  /** The way of a column: x, z, height or null, half width, every COURSE_STEP_M; its stretches of a level. */
  course?: (number | null)[];
  runs?: [number, number, number][];
  when?: Schedule;
  /** Markets that stand on its ground: it is not held while one of them is there. */
  clash?: string[];
  /** Only then. */
  needs?: FilmNeeds;
  /** A film set: the place, what it stood for, who is there, the things and the barriers round it. */
  place?: Text;
  year?: number;
  stands_for?: Text | null;
  cards?: Credit[];
  /** x, z, the way they look, their card (−1: one of the crew). */
  folk?: [number, number, number, number][];
  /** Piece, x, z, direction; then, where they are not plain: m above the ground, colour, look, size (−1: its own). */
  things?: [string, number, number, number, number?, number?, number?, number?][];
  fence?: [number, number, number][];
  ground?: number[];
  /** The ring (x, z) nobody else may enter while it films, and the barriers at the ways in: x, z, direction, half width. */
  cordon?: number[];
  /** Height of its ground (m): who is on a bridge over it is not on the set. */
  floor?: number;
  /** Tram rails lead through it: trams wait before it or turn back. */
  rails?: boolean;
  ways_in?: [number, number, number, number][];
  /** Height of the bridge it stands on (m). */
  y?: number;
  scene?: FilmScene;
  /** The chase: x, z, half width, every COURSE_STEP_M, round and back to the start. */
  track?: number[];
  /** ... or from one end to the other; `river`: how far beside it a boat goes (m, to its right). */
  open?: 1;
  river?: number;
}

export interface StreetEventsFile {
  version: number;
  events: (StreetEventDef | { kind: 'marathon'; id: string })[];
}

const OWN: ReadonlySet<string> = new Set(['protest', 'march', 'parade', 'gathering', 'film', 'chase']);

export const streetEvents = (f: StreetEventsFile): StreetEventDef[] =>
  f.version >= 3 ? f.events.filter((e): e is StreetEventDef => OWN.has(e.kind)) : [];

/** Its name, for a film with the place. */
export const titleOf = (d: StreetEventDef, l: 'cs' | 'en'): string =>
  d.place ? `${d.name[l]} – ${d.place[l]}` : d.name[l];

export const COURSE_STEP_M = 8;
/** A column: people beside each other, from row to row (m), how fast (m/s). */
export const ABREAST = 4;
export const ROW_M = 1.8;
export const MARCH_MPS = 1.3;
/** They come and form up in the street this long (s), then it sets off from the front (s per row later). */
export const FORM_S = 45;
export const ROW_S = 0.35;
/** The ends of the way are marked this far from its first and last point (m). */
export const GATE_M = 4;

export const rowsOf = (walkers: number): number => Math.ceil(walkers / ABREAST);
export const columnLength = (walkers: number): number => rowsOf(walkers) * ROW_M;
export const courseLength = (points: number): number => (points - 1) * COURSE_STEP_M;

/** Metres along the way of row `r` (0 the front) after `t` seconds; past the end it has arrived. */
export function rowAt(t: number, r: number, column: number): number {
  const goes = t - FORM_S - r * ROW_S;
  return GATE_M + column - r * ROW_M + (goes > 0 ? goes * MARCH_MPS : 0);
}

/** Seconds until the last row is through. */
export function marchTime(walkers: number, length: number): number {
  const rows = rowsOf(walkers);
  return FORM_S + rows * ROW_S + Math.max(0, length - GATE_M) / MARCH_MPS;
}
