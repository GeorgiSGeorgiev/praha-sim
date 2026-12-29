// What the card of an enclosure (or of one of its animals) says; the card itself is ui/ZooCard.tsx.
import { areaOf, type SpeciesRow, type ZooFile } from './data';
import type { Doing } from './herd';
import type { Wildlife } from './wildlife';

export interface ZooCardNow {
  id: string;
  cs: string;
  en: string;
  area: number;
  /** Kinds of its barriers, and `moat`, `water`. */
  barriers: string[];
  species: { id: string; row: SpeciesRow; n: number; chosen: boolean }[];
  /** The animal that was clicked. */
  one: { sex: 'male' | 'female' | 'young'; doing: Doing } | null;
  out: number;
  all: number;
  fact: { cs: string; en: string } | null;
  fedAt: string | null;
  closed: boolean;
  estimated: string[];
  sure: boolean;
  source: string;
}

export function cardOf(zoo: ZooFile, wild: Wildlife, id: string): ZooCardNow | null {
  const [, name, which] = id.split(':');
  const e = zoo.enclosures.find((q) => q.id === name);
  if (!e) return null;
  const animals = wild.herds.find((h) => h.e === e)?.herd.animals ?? [];
  const a = which === undefined ? undefined : animals[Number(which)];
  const species = e.animals.map((g) => ({
    id: g.s,
    row: zoo.species[g.s]!,
    n: g.n[0] + g.n[1] + g.n[2],
    chosen: a?.species === g.s,
  }));
  species.sort((p, q) => Number(q.chosen) - Number(p.chosen));
  const barriers = new Set<string>(e.lines.map((l) => l[0]));
  if (e.holes.some((h) => !h[1])) barriers.add('moat');
  if (e.holes.some((h) => h[1])) barriers.add('water');
  return {
    id: e.id,
    cs: e.cs,
    en: e.en,
    area: areaOf(e.ring),
    barriers: [...barriers],
    species,
    one: a
      ? { sex: a.young ? 'young' : a.male ? 'male' : 'female', doing: a.inside ? 'is inside' : a.doing }
      : null,
    out: animals.filter((q) => !q.inside).length,
    all: animals.length,
    fact: e.fact ?? null,
    fedAt: zoo.talks.talks.find((t) => t.enclosure === e.id)?.at ?? null,
    closed: !!e.has.closed,
    estimated: e.est.map((q) =>
      q.startsWith('outline') ? 'outline' : q === 'barrier heights' ? 'heights' : q,
    ),
    sure: e.conf === 'high' || e.conf === 'medium',
    source: e.src,
  };
}
