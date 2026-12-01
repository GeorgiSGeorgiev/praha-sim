import { describe, expect, it } from 'vitest';
import { builtText, Content, pick, type ContentFile, type ContentRecord } from '../../src/data/content';
import { buildIndex, KIND, search } from '../../src/data/search';

const rec = (id: string, type: ContentRecord['type'], extra: Partial<ContentRecord> = {}): ContentRecord => ({
  id,
  type,
  name: { cs: `${id} cs`, en: `${id} en` },
  x: 10,
  z: -20,
  y: 190,
  inArea: true,
  buildings: [],
  district: 'Praha 1',
  summary: { en: 'en', cs: 'cs' },
  sources: [{ url: 'https://example.org', title: 'x' }],
  verified: '2026-12-01',
  confidence: 'high',
  estimate: false,
  image: null,
  osm: null,
  wikidata: null,
  ...extra,
});

const file = (records: ContentRecord[], byBuilding: Record<string, string[]> = {}): ContentFile => ({
  version: 1,
  area: 'pilot',
  records,
  byBuilding,
  meta: { checks: {}, verified: null, counts: {} },
});

describe('content', () => {
  it('finds the records of a building by link, notable id and landmark id, landmark first', () => {
    const c = new Content(
      file([rec('cafe', 'company'), rec('tyn', 'notable'), rec('tower', 'landmark')], { '5': ['cafe'] }),
    );
    expect(c.forBuilding(5, 'tyn', 'tower').map((r) => r.id)).toEqual(['tower', 'tyn', 'cafe']);
    expect(c.forBuilding(6, null, undefined)).toEqual([]);
  });

  it('keeps hidden places out of search until found, and places outside the area', () => {
    const c = new Content(
      file([
        rec('tyn', 'landmark', { buildings: [42] }),
        rec('vent', 'curiosity'),
        rec('far', 'landmark', { inArea: false }),
      ]),
    );
    const none = c.searchEntries(() => false);
    expect(none.map((e) => e[8])).toEqual(['tyn', 'tyn']); // cs and en names
    expect(none[0]![1]).toBe(KIND.place);
    expect(none[0]![5]).toBe(42);
    expect(c.searchEntries((r) => r.id === 'vent').some((e) => e[8] === 'vent')).toBe(true);
  });

  it('ranks a curated place before a street of the same name', () => {
    const idx = buildIndex([
      ['Karlův most', KIND.street, 0, 0, 0, 0],
      ['Karlův most', KIND.place, 0, 0, 0, 7, 0, 'type.landmark', 'charles-bridge'],
    ]);
    expect(search(idx, 'karluv')[0]![1]).toBe(KIND.place);
  });

  it('formats dates and picks the language', () => {
    expect(builtText([1344, 1929])).toBe('1344–1929');
    expect(builtText([1906, 1906])).toBe('1906');
    expect(builtText(1338)).toBe('1338');
    expect(builtText(undefined)).toBeNull();
    expect(pick({ en: 'Dancing House', cs: 'Tančící dům' }, 'cs')).toBe('Tančící dům');
    expect(pick(null, 'en')).toBe('');
  });
});
