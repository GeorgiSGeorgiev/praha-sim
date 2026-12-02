import { describe, expect, it } from 'vitest';
import { buildIndex, fold, mergePlaces, search, type SearchEntry } from '../../src/data/search';
import { LENSES, populationBin } from '../../src/render/lens';
import en from '../../src/i18n/en.json';
import cs from '../../src/i18n/cs.json';

const entries: SearchEntry[] = [
  ['Praha 2', 0, 0, 0, 0, 0],
  ['Václavské náměstí', 3, 10, 10, 0, 0],
  ['Na Václavce', 3, 50, 50, 0, 0],
  ['Café Václav', 4, 20, 20, 15, 77],
  ['Václavské náměstí', 3, 12, 11, 0, 0], // same street split in two pieces nearby: shown once
  ['Nové Město', 1, 5, 5, 0, 0],
];

describe('search', () => {
  it('folds diacritics and case', () => {
    expect(fold('Václavské NÁMĚSTÍ')).toBe('vaclavske namesti');
  });

  it('ranks prefix before word prefix before substring and dedupes nearby duplicates', () => {
    const idx = buildIndex(entries);
    const r = search(idx, 'vaclav');
    expect(r.map((e) => e[0])).toEqual(['Václavské náměstí', 'Na Václavce', 'Café Václav']);
    expect(search(idx, 'mesto')[0]![0]).toBe('Nové Město');
    expect(search(idx, 'v')).toEqual([]);
  });

  it('drops OSM places that repeat a curated place nearby or in its building', () => {
    const places: SearchEntry[] = [
      ['Všeobecná fakultní nemocnice v Praze', 5, 100, 100, 0, 9, 0, 'type.service', 'vfn'],
    ];
    const osm: SearchEntry[] = [
      ['Všeobecná fakultní nemocnice', 4, 180, 120, 3, 0], // near, contained name
      ['Všeobecná fakultní nemocnice', 4, 900, 900, 3, 0], // far away: another branch stays
      ['Lékárna VFN', 4, 110, 100, 4, 9], // same building, different name: stays
      ['Všeobecná fakultní nemocnice v Praze', 3, 100, 100, 0, 0], // a street, not a place: stays
    ];
    const r = mergePlaces(places, osm);
    expect(r.length).toBe(4);
    expect(r.filter((e) => e[1] === 4).map((e) => e[2])).toEqual([900, 110]);
  });
});

describe('lenses', () => {
  it('bins population and keeps every legend label translated', () => {
    expect([0, 1, 9, 10, 99, 100, 400, 2000].map(populationBin)).toEqual([0, 1, 1, 2, 4, 5, 7, 7]);
    for (const lens of Object.values(LENSES)) {
      for (const item of lens.legend) {
        expect(en).toHaveProperty([item.label]);
        expect(cs).toHaveProperty([item.label]);
      }
    }
  });

  it('has the same keys in English and Czech', () => {
    expect(Object.keys(cs).sort()).toEqual(Object.keys(en).sort());
  });
});
