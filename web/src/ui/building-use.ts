// What a building is used for, in words, from all that is known of it (M9 part 2): its use in the registry (RÚIAN),
// the OpenStreetMap tag, its flats and residents, and the places inside. "Flats, shops and offices", "Church",
// "Garages". The registry's "another building" (code 19) says nothing and is not repeated to the player.
import type { BuildingAttrs } from '../data/catalog';
import { guessedUse, isNoHouse, whatOf } from './what';

/** RÚIAN's "another building". */
export const VAGUE_USE = 19;

/** RÚIAN's use codes (CE_ZPUSOB_VYUZITI_OBJEKTU) that say something by themselves. */
const BY_CODE: Record<number, string> = {
  1: 'industry',
  2: 'farm',
  4: 'farm',
  8: 'cabin',
  9: 'assembly',
  10: 'shops',
  11: 'lodging',
  12: 'industry',
  13: 'farm',
  14: 'offices',
  16: 'utility',
  17: 'transport',
  18: 'garage',
  21: 'greenhouse',
  22: 'water',
  23: 'water',
  24: 'water',
  25: 'water',
  26: 'water',
  27: 'water',
  28: 'utility',
  29: 'water',
  30: 'water',
};
const HOUSE_CODE = 7;

const tags = (use: string, ...list: string[]): [string, string][] => list.map((t) => [t, use]);
const BY_TAG = new Map<string, string>([
  ...tags('worship', 'church', 'cathedral', 'chapel', 'synagogue', 'mosque', 'religious', 'monastery'),
  ...tags('school', 'school', 'university', 'college', 'kindergarten'),
  ...tags('culture', 'museum', 'theatre', 'library'),
  ...tags('sports', 'sports_hall', 'sports_centre', 'stadium', 'grandstand'),
  ...tags('authority', 'government', 'townhall'),
  ...tags('public', 'civic', 'public'),
  ...tags('shops', 'retail', 'supermarket', 'kiosk'),
  ...tags('industry', 'industrial', 'warehouse', 'manufacture'),
  ...tags('garage', 'garage', 'garages'),
  ...tags('station', 'train_station', 'transportation'),
  ...tags('greenhouse', 'greenhouse'),
  ...tags('utility', 'service', 'transformer_tower'),
  ['hotel', 'lodging'],
  ['office', 'offices'],
  ['commercial', 'offices'],
  ['hospital', 'health'],
  ['parking', 'parking'],
]);
/** Purposes a house has as a whole: the shop in the station does not change what it is. */
const WHOLE = new Set(['worship', 'school', 'culture', 'health', 'authority', 'station', 'sports']);

/** Categories of the places inside (pipeline pois.CATEGORIES). */
const BY_PLACE: Record<number, string> = {
  2: 'school',
  3: 'health',
  4: 'shops',
  5: 'police',
  6: 'fire',
  7: 'ambulance',
  8: 'authority',
  9: 'services',
  10: 'social',
  11: 'worship',
  12: 'culture',
  13: 'sight',
  14: 'lodging',
  15: 'food',
  16: 'shops',
  17: 'shops',
  18: 'sports',
  19: 'sports',
  20: 'fuel',
  21: 'services',
  22: 'utility',
  24: 'offices',
};
/** At most so many uses are named. */
const MOST = 3;
/** A house nothing is known of, of one floor and at most this size (m²), is a shed or the like. */
const SHED_M2 = 40;
/** More floor than this for each flat (m²): the house holds something else too. */
const FLAT_M2 = 400;

type Place = [string | null, number, string | null | undefined];

/** The uses to name, most telling first: i18n keys `uses.*`. Never empty. */
export function usesOf(rec: BuildingAttrs): string[] {
  const code = typeof rec.use === 'number' ? rec.use : 0;
  const tag = typeof rec.osmBuilding === 'string' ? BY_TAG.get(rec.osmBuilding.toLowerCase()) : undefined;
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  const homes =
    num(rec.flats) > 0 || (num(rec.population) > 0 && !isNoHouse(rec)) || code === 3 || code === 6;
  const own = BY_CODE[code] ?? tag;
  const count = new Map<string, number>();
  for (const [, cat, kind] of (rec.pois as Place[] | undefined) ?? []) {
    const use = kind === 'mall' || kind === 'department_store' ? 'mall' : BY_PLACE[cat];
    if (use) count.set(use, (count.get(use) ?? 0) + (use === 'mall' ? 1000 : 1));
  }
  const inside = [...count].sort((a, b) => b[1] - a[1]).map(([use]) => use);
  // (a church, a school: what the map calls the whole house says more than the registry's general word)
  const whole = tag && WHOLE.has(tag) ? tag : undefined;
  const out: string[] = [];
  const add = (use: string | undefined) => {
    if (use && !out.includes(use) && out.length < MOST) out.push(use);
  };
  if (whole && !homes) return [whole];
  if (code === HOUSE_CODE) add('house');
  else if (homes) add('flats');
  add(whole);
  if (own !== whole && !(own === 'offices' && tag === 'commercial' && inside.length)) add(own);
  for (const use of inside) {
    // the mall's shops, the hotel's restaurant
    if (out.includes('mall') && (use === 'shops' || use === 'food')) continue;
    add(use);
  }
  if (out.length === 1 && out[0] === 'flats' && code !== 6) {
    const floor = num(rec.footprint) * Math.max(1, num(rec.floors));
    if (num(rec.flats) > 0 && floor / num(rec.flats) > FLAT_M2)
      return [num(rec.flats) < 3 ? 'fewFlats' : 'flats', 'rest'];
  }
  if (!out.length) add(PUBLIC.has(code) ? 'public' : undefined);
  const what = whatOf(rec);
  if (!out.length && what) add(guessedUse(what));
  if (!out.length) add(num(rec.footprint) <= SHED_M2 && num(rec.floors) <= 1 ? 'shed' : 'none');
  return out;
}

/** The registry's general words for a public building. */
const PUBLIC = new Set([5, 15]);

/** Whole houses that are no ordinary address: the caretaker's or the ambassador's flat makes no home of them. */
const INSTITUTION = new Set([
  'school',
  'health',
  'police',
  'fire',
  'ambulance',
  'authority',
  'worship',
  'culture',
]);
const ENVOY = /velvyslan|residenc[ie] of|rezidence velv|embassy|ambassador|konzul|nunciatur/i;
/** With this many flats people live there whatever else is in the house. */
const HOUSE_OF_FLATS = 3;

/** Do ordinary residents live here? Only then do rent and the way to work mean anything (user 2026-12-29: they
 * were shown for an ambassador's residence). Curated sights, embassies, schools and the like with a flat or two
 * are not homes; a tenement with a police station on the ground floor is one. */
export function isHome(rec: BuildingAttrs): boolean {
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  if (num(rec.population) <= 0 && num(rec.flats) <= 0) return false;
  if (isNoHouse(rec)) return false;
  if (typeof rec.name === 'string' && ENVOY.test(rec.name)) return false;
  if (num(rec.flats) >= HOUSE_OF_FLATS) return true;
  if (rec.landmark) return false;
  return !usesOf(rec).some((u) => INSTITUTION.has(u));
}
