// Services lens: each building coloured by the main public service inside it, from the OSM places
// listed in its attributes (08_pois categories) and the curated places (content.json). Pure data:
// the UI fills SERVICE_GROUP for the loaded tiles while the lens is on (ui/serviceLens.ts).
import type { I18nKey } from '../i18n';

/** Okabe–Ito, colour-blind safe; palette index = position + 1 (0 = no service). */
export const SERVICE_GROUPS: { key: string; cats: number[]; color: string; label: I18nKey }[] = [
  { key: 'emergency', cats: [5, 6, 7], color: '#D55E00', label: 'legend.svc.emergency' },
  { key: 'health', cats: [3, 4], color: '#009E73', label: 'legend.svc.health' },
  { key: 'government', cats: [8], color: '#CC79A7', label: 'legend.svc.government' },
  { key: 'education', cats: [2], color: '#0072B2', label: 'legend.svc.education' },
  { key: 'utility', cats: [22], color: '#E69F00', label: 'legend.svc.utility' },
  { key: 'culture', cats: [11, 12], color: '#56B4E9', label: 'legend.svc.culture' },
];
export const SERVICE_NONE = '#bdbdbd';

/** Building id → palette index (1 … 6). */
export const SERVICE_GROUP = new Map<number, number>();

const BY_CAT = new Map<number, number>();
SERVICE_GROUPS.forEach((g, i) => g.cats.forEach((c) => BY_CAT.set(c, i + 1)));
const BY_KEY = new Map(SERVICE_GROUPS.map((g, i) => [g.key, i + 1]));
/** Curated place types (places.yaml `type`) → group key. */
const PLACE_GROUP: Record<string, string> = { government: 'government', utility: 'utility' };

/** Highest-priority group (lowest index) among a building's place categories; 0 when none. */
export function groupOfCategories(cats: Iterable<number>): number {
  let best = 0;
  for (const c of cats) {
    const g = BY_CAT.get(c) ?? 0;
    if (g && (!best || g < best)) best = g;
  }
  return best;
}

/** Group of a curated place: its type, or the service subtype (hospital → health …). */
export function groupOfPlace(kind: string | undefined, subtype: string | undefined): number {
  if (kind && PLACE_GROUP[kind]) return BY_KEY.get(PLACE_GROUP[kind]!)!;
  if (kind !== 'service') return 0;
  if (subtype === 'hospital') return BY_KEY.get('health')!;
  if (subtype === 'fire-station' || subtype === 'ambulance') return BY_KEY.get('emergency')!;
  return 0;
}
