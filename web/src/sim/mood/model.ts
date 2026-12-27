// How happy the people of a house are, 0–100 (M8 part 6): a base, and what each cause adds or takes. The
// weights and the few other numbers come from homes.json (data/curated/mood_factors.M1.yaml, pipeline
// content/homes.py), all of them estimates. A game value, not a survey. Pure functions, no state.

export const FACTORS = [
  'noise',
  'air',
  'jam',
  'green',
  'stop',
  'transit',
  'school',
  'doctor',
  'rent',
  'flood',
  'event',
  'site',
  'finished',
] as const;
export type FactorId = (typeof FACTORS)[number];
export const F = Object.fromEntries(FACTORS.map((f, i) => [f, i])) as Record<FactorId, number>;

export interface Text {
  en: string;
  cs: string;
}

export interface Factor {
  name: Text;
  none_at: number;
  full_at: number;
  points: number;
  sources: { url: string; title: string }[];
}

export interface MoodModel {
  base: number;
  /** Share of a flood that living where the hundred-year flood comes counts for: open, behind barriers. */
  risk_open: number;
  risk_kept: number;
  q100: number;
  /** Way on foot over the straight line. */
  detour: number;
  commute_min: number;
  delay_share: number;
  queue_max_min: number;
}

/** Shares of a district's residents by age ('0-5' … '80+'), household size ('1' … '4+') and what they do. */
export interface Census {
  ages: Record<string, number>;
  households: Record<string, number>;
  activity: Record<string, number>;
}

/** Countries of visitors and of the people of the city, with first names there (data/curated/world_people.yaml). */
export interface World {
  elsewhere: number;
  home: { share: number; tones: [number, number] };
  countries: {
    code: string;
    name: { cs: string; en: string };
    visits: number;
    lives: number;
    tones: [number, number];
    women: string[];
    men: string[];
  }[];
}

/** homes.json. */
export interface HomesFile {
  version: number;
  districts: { name: string; rent: number; own: boolean; share: number; people?: Census }[];
  /** First names by the years their bearers were born in (people.ts). */
  names?: { born: [number, number]; women: string[]; men: string[] }[];
  /** Where people come from (origins.ts). */
  world?: World;
  /** Building ids (tile attrs), each as the step from the one before. */
  id: number[];
  x: number[];
  z: number[];
  people: number[];
  district: number[];
  school: number[];
  doctor: number[];
  green: number[];
  /** Flow of the river (m³/s) that wets the house, without and with the barriers; 65535: none does. */
  wet: number[];
  wetBar: number[];
  model: MoodModel;
  factors: Record<string, Factor>;
}

/** Points for a measured value: none at `none_at`, all at `full_at` (which may lie below), linear between. */
export function points(f: Pick<Factor, 'none_at' | 'full_at' | 'points'>, value: number): number {
  const t = (value - f.none_at) / (f.full_at - f.none_at);
  return f.points * (t <= 0 ? 0 : t >= 1 ? 1 : t);
}

export function ids(file: HomesFile): Uint32Array {
  const out = new Uint32Array(file.id.length);
  let a = 0;
  for (let i = 0; i < out.length; i++) out[i] = a += file.id[i]!;
  return out;
}

/** Minutes one way to work: without delay, stretched by the streets around (delay ≥ 1), and queues. */
export function commute(m: MoodModel, delay: number, queue: number): number {
  return m.commute_min * (1 + m.delay_share * (delay - 1)) + Math.min(m.queue_max_min, queue);
}

/** 1 in the water; a share of it for a home the hundred-year flood would reach, less behind barriers. */
export function floodValue(m: MoodModel, wet: number, wetBar: number, underWater: boolean): number {
  if (underWater) return 1;
  return wetBar <= m.q100 ? m.risk_open : wet <= m.q100 ? m.risk_kept : 0;
}
