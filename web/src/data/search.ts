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
  /** Subtype label (poi.kind.*), e.g. "mall"; empty for none. */
  label?: string,
];

export interface SearchIndex {
  entries: SearchEntry[];
  folded: string[];
}

export const KIND = { momc: 0, ku: 1, zsj: 2, street: 3, poi: 4 } as const;

/** Lower case without diacritics ("Václavské náměstí" -> "vaclavske namesti"). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function buildIndex(entries: SearchEntry[]): SearchIndex {
  return { entries, folded: entries.map((e) => fold(e[0])) };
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
    scored.push({ e, s: tier * 1e6 + e[1] * 1e4 + f.length - (e[6] ? 5000 : 0) });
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
  return [3200, 2200, 1000, 450, 260][kind] ?? 500;
}
