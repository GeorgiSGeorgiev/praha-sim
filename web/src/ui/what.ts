// What a building is, as the pipeline worked it out (usage/rules.py): home, technical, outbuilding, other or uncertain,
// how sure that is and what speaks for it. A guess is shown as one ("home (estimated)", "use uncertain").
import type { BuildingAttrs } from '../data/catalog';

export type WhatClass = 'uncertain' | 'home' | 'technical' | 'outbuilding' | 'other';

export interface What {
  is: WhatClass;
  /** tank, silo, chimney, hall, substation, tower, structure; '' for the other classes. */
  kind: string;
  /** 0 low, 1 medium, 2 high. */
  sure: number;
  /** Worked out from signs, not read in a record. */
  estimated: boolean;
  why: string[];
}

export function whatOf(rec: BuildingAttrs): What | null {
  const w = rec.what as [WhatClass, string, number, number, string] | null | undefined;
  if (!Array.isArray(w)) return null;
  return { is: w[0], kind: w[1], sure: w[2], estimated: w[3] === 1, why: w[4].split(';').filter(Boolean) };
}

/** Nobody lives there and it has no storeys to speak of: a tank, a hall, a garage. Flats in the registry say otherwise. */
export function isNoHouse(rec: BuildingAttrs): boolean {
  const w = whatOf(rec);
  if (!w || (typeof rec.flats === 'number' && rec.flats > 0)) return false;
  return w.is === 'technical' || (w.is === 'outbuilding' && w.sure > 0);
}

/** The i18n key `uses.*` for a building whose use nobody recorded. */
export function guessedUse(w: What): string {
  if (w.is === 'technical') return `guess.${w.kind || 'structure'}`;
  if (w.is === 'outbuilding') return w.sure > 0 ? 'guess.shed' : 'guess.annex';
  return w.is === 'home' ? 'guess.home' : w.is === 'uncertain' ? 'guess.uncertain' : 'none';
}
