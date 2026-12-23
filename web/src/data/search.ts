// Place search over search.json.gz (districts, streets, POIs): diacritic-insensitive and ranked.

export type SearchEntry = [
  name: string,
  kind: number,
  x: number,
  z: number,
  category: number,
  building: number,
  /** Area (m²) of a place mapped as an area, 0 for points: ranks a mall above a shop named after it. */
  area?: number,
  /** Subtype label (poi.kind.*), e.g. "mall"; empty for none. Curated places: "type.<type>". */
  label?: string,
  /** Curated place id (content.json), for KIND.place entries. */
  place?: string,
];

export interface SearchIndex {
  entries: SearchEntry[];
  folded: string[];
}

/** point = coordinates typed in (point-query.ts); place = a curated record from content.json (landmarks, government, companies …). */
export const KIND = { momc: 0, ku: 1, zsj: 2, street: 3, poi: 4, place: 5, point: 6 } as const;

/** Lower case without diacritics ("Václavské náměstí" -> "vaclavske namesti"). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function buildIndex(entries: SearchEntry[]): SearchIndex {
  return { entries, folded: entries.map((e) => fold(e[0])) };
}

const SAME_PLACE_M = 200;

/**
 * Curated places plus the OSM entries, minus each OSM place (kind poi) that repeats a curated one: in
 * the same building, or within 200 m with one name containing the other (diacritics and case folded;
 * "Všeobecná fakultní nemocnice" vs the curated "… v Praze"). The curated record has the facts.
 */
export function mergePlaces(places: SearchEntry[], entries: SearchEntry[]): SearchEntry[] {
  if (!places.length) return entries;
  const folded = places.map((p) => fold(p[0]));
  const buildings = new Set(places.map((p) => p[5]).filter((b) => b > 0));
  const dup = (e: SearchEntry): boolean => {
    if (e[1] !== KIND.poi) return false;
    const f = fold(e[0]);
    for (let i = 0; i < places.length; i++) {
      const p = places[i]!;
      const near = Math.hypot(p[2] - e[2], p[3] - e[3]) <= SAME_PLACE_M;
      if (!near && !(e[5] > 0 && buildings.has(e[5]) && p[5] === e[5])) continue;
      const g = folded[i]!;
      const short = f.length < g.length ? f : g;
      if (short.length >= 5 && (f.includes(g) || g.includes(f))) return true;
    }
    return false;
  };
  return [...places, ...entries.filter((e) => !dup(e))];
}

/**
 * Best matches first: whole-name prefix, then word prefix, then substring; ties by kind
 * (districts, then streets, then places), places mapped as areas, and shorter names.
 */
export function search(idx: SearchIndex, query: string, limit = 10): SearchEntry[] {
  const q = fold(query.trim());
  if (q.length < 2) return [];
  const scored: { e: SearchEntry; s: number }[] = [];
  for (let i = 0; i < idx.entries.length; i++) {
    const f = idx.folded[i]!;
    const at = f.indexOf(q);
    if (at < 0) continue;
    const e = idx.entries[i]!;
    const tier = at === 0 ? 0 : f[at - 1] === ' ' || f[at - 1] === '-' ? 1 : 2;
    // curated places rank with districts (a landmark before a street or shop of the same name)
    const kindRank = e[1] === KIND.place ? 0.5 : e[1];
    scored.push({ e, s: tier * 1e6 + kindRank * 1e4 + f.length - (e[6] ? 5000 : 0) });
  }
  scored.sort((a, b) => a.s - b.s);
  const out: SearchEntry[] = [];
  const seen = new Set<string>();
  for (const { e } of scored) {
    const key = `${e[0]}|${e[1]}|${Math.round(e[2] / 50)}|${Math.round(e[3] / 50)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** Camera distance that frames a result of this kind. */
export function frameDistance(kind: number): number {
  return [3200, 2200, 1000, 450, 260, 320, 140][kind] ?? 500;
}
