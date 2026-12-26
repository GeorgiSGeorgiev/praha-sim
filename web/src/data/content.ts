// Curated places (M3): content.json.gz from the 15_content stage (docs/schemas.md). Every record is
// sourced and coordinate-checked by the pipeline; the UI shows estimates as estimates.
import type { Lang } from '../i18n';
import type { Catalog } from './catalog';
import { KIND, type SearchEntry } from './search';

export type Bilingual = { en: string; cs: string };

export type RecordType =
  'notable' | 'landmark' | 'curiosity' | 'street_art' | 'place' | 'company' | 'office_centre';

export interface ContentRecord {
  id: string;
  type: RecordType;
  name: Bilingual;
  x: number;
  z: number;
  /** Ground elevation (absolute m), null outside the terrain. */
  y: number | null;
  /** Highest roof (absolute m) within 8 m: markers stand on it, so a wall or a house never hides them. */
  roof?: number | null;
  inArea: boolean;
  buildings: number[];
  district: string | null;
  summary: Bilingual | null;
  sources: { url: string; title: string }[];
  verified: string | null;
  confidence: 'high' | 'medium' | 'low' | null;
  estimate: boolean;
  image: { commons: string; author: string; license: string } | null;
  osm: string | null;
  wikidata: string | null;
  built?: number | [number, number] | string;
  architect?: string;
  style?: Bilingual;
  facts?: Bilingual[];
  height?: { value: number; estimate: boolean } | null;
  kind?: string;
  subtype?: string;
  hint?: Bilingual;
  radius?: number;
  artist?: string;
  year?: number;
  ephemeral?: boolean;
  legalWall?: boolean;
  link?: string;
  company?: string;
  address?: string;
  officeCentre?: string | null;
  sourceType?: 'ares' | 'official' | 'other';
  tenants?: string[];
  /** Tourism seasonality (places.T1): 12 monthly values for `year`. */
  monthlyGuests?: number[];
  monthlyNights?: number[];
}

export interface CheckSummary {
  total: number;
  ok: number;
  failed: number;
  /** Low-confidence records nothing confirmed: not shipped. */
  unchecked?: number;
  osm: number;
  wikidata: number;
  /** Confirmed by lying on a building wall (murals without OSM/Wikidata ids). */
  building?: number;
}

export interface DistrictMetric {
  value: number;
  unit: string;
  year: string | number;
  estimate: boolean;
  note: string | null;
  source: { url: string; title: string } | null;
}

/** District economics (districts_econ.yaml): every number with its unit, year and source. */
export interface DistrictEcon {
  id: string;
  name: Bilingual;
  district: string;
  summary: Bilingual | null;
  metrics: Record<string, DistrictMetric>;
  sources: { url: string; title: string }[];
  verified: string | null;
  confidence: 'high' | 'medium' | 'low' | null;
}

/** A station drivers listen to (radio_stations.yaml): its name, and a link to its own player. */
export interface RadioStation {
  id: string;
  name: string;
  genre: { en: string; cs: string };
  player: string;
  weight: number;
}

export interface ContentFile {
  version: number;
  area: string;
  records: ContentRecord[];
  byBuilding: Record<string, string[]>;
  districts?: DistrictEcon[];
  radio?: RadioStation[];
  meta: {
    checks: Record<string, CheckSummary>;
    verified: [string, string] | null;
    counts: Record<string, { total: number; inArea: number; estimate: number }>;
  };
}

/** Types hidden until the player finds them (never searchable or drawn before). */
export const HIDDEN_TYPES: ReadonlySet<RecordType> = new Set(['curiosity', 'street_art']);

export class Content {
  readonly byId = new Map<string, ContentRecord>();

  constructor(readonly file: ContentFile) {
    for (const r of file.records) this.byId.set(r.id, r);
  }

  /**
   * Records describing a building: its own links plus its notable and landmark ids. Hidden types
   * (curiosities, street art) are left out unless `isFound` says the player found them.
   */
  forBuilding(
    id: number,
    notable?: unknown,
    landmark?: unknown,
    isFound: (r: ContentRecord) => boolean = () => false,
  ): ContentRecord[] {
    const ids = new Set(this.file.byBuilding[String(id)] ?? []);
    if (typeof notable === 'string') ids.add(notable);
    if (typeof landmark === 'string') ids.add(landmark);
    const out: ContentRecord[] = [];
    for (const i of ids) {
      const r = this.byId.get(i);
      if (r && (!HIDDEN_TYPES.has(r.type) || isFound(r))) out.push(r);
    }
    // landmark facts first, then the rest by type and name
    return out.sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
  }

  /** Search entries for visible records inside the area (kind KIND.place; building = first link). */
  searchEntries(isFound: (r: ContentRecord) => boolean): SearchEntry[] {
    const out: SearchEntry[] = [];
    for (const r of this.file.records) {
      if (!r.inArea || (HIDDEN_TYPES.has(r.type) && !isFound(r))) continue;
      for (const name of new Set([r.name.cs, r.name.en])) {
        out.push([name, KIND.place, r.x, r.z, 0, r.buildings[0] ?? 0, 0, `type.${r.type}`, r.id]);
      }
    }
    return out;
  }
}

const ORDER: Record<RecordType, number> = {
  landmark: 0,
  notable: 1,
  place: 2,
  office_centre: 3,
  company: 4,
  curiosity: 5,
  street_art: 6,
};
const order = (r: ContentRecord) => ORDER[r.type];

/** The record's text in the UI language (Czech proper names stay Czech in the data). */
export function pick(b: Bilingual | null | undefined, lang: Lang): string {
  return b ? b[lang] || b.en : '';
}

/** "1338", "1344–1929" or the text as given. */
export function builtText(v: ContentRecord['built']): string | null {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) return v[0] === v[1] ? String(v[0]) : `${v[0]}–${v[1]}`;
  return String(v);
}

let loading: Promise<Content | null> | null = null;

/** The content file, or null when the data was published without it. Loaded once. */
export function loadContent(catalog: Catalog): Promise<Content | null> {
  if (!loading) {
    loading = catalog.index.globals.content
      ? catalog
          .global<ContentFile>('content')
          .then((f) => new Content(f))
          .catch((err) => {
            console.warn('content.json not loaded', err);
            return null;
          })
      : Promise.resolve(null);
  }
  return loading;
}
