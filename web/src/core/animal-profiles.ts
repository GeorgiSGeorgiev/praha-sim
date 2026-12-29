// Who an animal is (M9 part 8): a name, a character and a favourite thing, all invented, always the same for the
// same animal. A kind of animal is one entry of SORTS, so the zoo's animals only need theirs. The words are in the i18n files:
// animal.trait.N, animal.likes.<sort>.N, animal.kind.<species>, animal.do.<doing>.
import { Rng } from './rng';

export type AnimalDoing =
  | 'flies' | 'glides' | 'takesOff' | 'dries' | 'swims' | 'stands' | 'pecks'
  | 'nibbles' | 'climbs' | 'rests' | 'runs' | 'listens' | 'trots' | 'sniffs'; // prettier-ignore

export interface AnimalNow {
  species: string;
  x: number;
  y: number;
  z: number;
  doing: AnimalDoing;
  /** Others of its flock there now. */
  others: number;
}

export type AnimalSort = 'waterbird' | 'townbird' | 'squirrel' | 'coypu' | 'dog';
export const SORTS: Readonly<Record<string, AnimalSort>> = {
  gull: 'waterbird', swan: 'waterbird', mallard: 'waterbird', coot: 'waterbird', cormorant: 'waterbird', heron: 'waterbird',
  pigeon: 'townbird', rook: 'townbird', jackdaw: 'townbird', swift: 'townbird', martin: 'townbird', kestrel: 'townbird', blackbird: 'townbird',
  squirrel: 'squirrel', coypu: 'coypu', dog: 'dog',
}; // prettier-ignore

/** Pet names a Czech would give; the same in both languages. */
const NAMES: Readonly<Record<AnimalSort, readonly string[]>> = {
  waterbird: ['Kačenka', 'Vodník', 'Šplouch', 'Bublina', 'Admirál', 'Perla', 'Kormidelník', 'Žofinka', 'Rákosníček', 'Vltavan', 'Princezna', 'Kapitán', 'Vlnka', 'Mokrouš'],
  townbird: ['Drobeček', 'Kulička', 'Pírko', 'Radní', 'Rohlík', 'Poštorka', 'Komíníček', 'Šedivák', 'Vrkal', 'Baronka', 'Houska', 'Věžník', 'Pan Hrabě', 'Mourek'],
  squirrel: ['Zrzka', 'Oříšek', 'Lískulka', 'Rezavec', 'Žalud', 'Bukvička', 'Hopsalka', 'Šiška', 'Blesk', 'Chlupáč'],
  coypu: ['Bobík', 'Nutrie Naďa', 'Zubatka', 'Mrkvička', 'Pan Řízek', 'Potápník', 'Oranžáda', 'Vodouch'],
  dog: ['Ben', 'Rek', 'Bára', 'Max', 'Azor', 'Bety', 'Fík', 'Punťa', 'Rocky', 'Maja', 'Brok', 'Žeryk', 'Falco', 'Daisy', 'Alík', 'Sára'],
}; // prettier-ignore
export const TRAITS = 16;
/** Favourite things per sort. */
export const LIKES = 6;

export interface AnimalProfile {
  sort: AnimalSort;
  name: string;
  /** Two different numbers of animal.trait.N, one of animal.likes.<sort>.N. */
  traits: [number, number];
  likes: number;
}

export function animalProfile(id: string, species: string): AnimalProfile {
  let seed = 11;
  for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  const r = new Rng(seed);
  const sort = SORTS[species] ?? 'townbird';
  const names = NAMES[sort];
  const a = r.int(0, TRAITS);
  return {
    sort,
    name: names[r.int(0, names.length)]!,
    traits: [a, (a + r.int(1, TRAITS)) % TRAITS],
    likes: r.int(0, LIKES),
  };
}
