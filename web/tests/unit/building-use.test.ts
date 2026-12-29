// What a house is called (M9 part 2): from its registry use, its map tag, its flats and the places inside.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../src/i18n/en.json';
import cs from '../../src/i18n/cs.json';
import { isHome, usesOf } from '../../src/ui/building-use';
import { isNoHouse } from '../../src/ui/what';

const place = (cat: number, kind: string | null = null) => ['x', cat, kind];

describe('uses of a building', () => {
  it.each([
    [
      'flats over shops',
      { use: 6, flats: 8, pois: [place(17), place(15), place(17)] },
      ['flats', 'shops', 'food'],
    ],
    ['"another building" with flats', { use: 19, flats: 3, footprint: 200 }, ['flats']],
    [
      '"another building" with an office and a flat',
      { use: 19, flats: 1, pois: [place(24)] },
      ['flats', 'offices'],
    ],
    ['a church the registry calls civic', { use: 15, osmBuilding: 'church', pois: [place(13)] }, ['worship']],
    ['a school', { use: 5, osmBuilding: 'school', pois: [place(23), place(2)] }, ['school']],
    ['a hotel with a restaurant', { use: 11, pois: [place(15)] }, ['lodging', 'food']],
    ['a mall', { use: 10, pois: [place(17, 'mall'), place(17), place(15)] }, ['shops', 'mall']],
    ['a public building, nothing else known', { use: 15, footprint: 900 }, ['public']],
    ['a family house', { use: 7, population: 3, footprint: 90 }, ['house']],
    ['garages', { use: 18, osmBuilding: 'yes' }, ['garage']],
    ['a hall with one flat', { use: 19, flats: 1, footprint: 3380, floors: 1 }, ['fewFlats', 'rest']],
    ['a house of flats', { use: 19, flats: 15, footprint: 375, floors: 7 }, ['flats']],
    ['a small house nobody knows', { use: 19, footprint: 12, floors: 1 }, ['shed']],
    ['a big house nobody knows', { use: null, footprint: 700, floors: 3 }, ['none']],
  ] as const)('%s', (_, rec, uses) => {
    expect(usesOf(rec as never)).toEqual(uses);
  });

  it('has words in both languages', () => {
    const src = new Set<string>();
    for (const k of Object.keys(en)) if (k.startsWith('uses.')) src.add(k);
    expect(src.size).toBeGreaterThan(25);
    for (const k of src) expect(cs, k).toHaveProperty([k]);
    expect(en).not.toHaveProperty(['use.7']);
  });
});

describe('whose rent and way to work are shown', () => {
  it.each([
    ['a tenement', { flats: 12, population: 25 }, true],
    ['a family house', { use: 7, population: 3, flats: 1 }, true],
    ['a tenement with a police station', { flats: 9, population: 15, pois: [place(5)] }, true],
    [
      "an ambassador's residence that is a sight",
      { flats: 2, population: 4, landmark: 'petschek-villa' },
      false,
    ],
    [
      'a residence by its name',
      { flats: 3, population: 5, name: 'Velvyslanectví Bulharské republiky' },
      false,
    ],
    ['a school with a caretaker', { flats: 1, population: 2, osmBuilding: 'school' }, false],
    ['an office', { flats: 0, population: 0, use: 14 }, false],
  ] as const)('%s', (_, rec, home) => {
    expect(isHome(rec as never)).toBe(home);
  });
});

describe('buildings whose use nobody recorded (user 2026-12-29: a digestion tank called a family house)', () => {
  const tank = {
    footprint: 1639,
    floors: 1,
    population: 4,
    what: ['technical', 'tank', 2, 1, 'site_plant;lobes'],
  };
  it('a tank is a tank: no residents, no floors, no home', () => {
    expect(usesOf(tank as never)).toEqual(['guess.tank']);
    expect(isNoHouse(tank as never)).toBe(true);
    expect(isHome(tank as never)).toBe(false);
  });
  it('flats in the registry outweigh it', () => {
    expect(isNoHouse({ ...tank, flats: 6 } as never)).toBe(false);
  });
  it.each([
    [['home', '', 1, 1, 'home_land'], 'guess.home', false],
    [['uncertain', '', 0, 0, ''], 'guess.uncertain', false],
    [['outbuilding', '', 1, 1, 'small'], 'guess.shed', true],
    [['outbuilding', '', 0, 1, 'small;part_of_home'], 'guess.annex', false],
  ])('%s', (what, use, noHouse) => {
    const rec = { footprint: 90, floors: 1, what } as never;
    expect(usesOf(rec)).toEqual([use]);
    expect(isNoHouse(rec)).toBe(noHouse);
  });
  it('has words for every kind and every reason in both languages', () => {
    const rules = readFileSync('../pipeline/prague_pipeline/usage/rules.py', 'utf8');
    const signs = [...rules.matchAll(/^ {4}"([a-z_]+)": (?:"|\d)/gm)].map((m) => `why.${m[1]}`);
    const kinds = /KINDS = \((.*)\)/
      .exec(rules)![1]!
      .match(/[a-z]+/g)!
      .map((k) => `uses.guess.${k}`);
    expect(signs.length).toBeGreaterThan(15);
    for (const k of [
      ...signs.filter((s) => !/why\.(tank|silo|chimney|tower|hall)$/.test(s)),
      ...kinds,
      'why.small',
      'why.by_house',
      'why.record',
      'why.tag',
      'why.by_hand',
    ]) {
      expect(en, k).toHaveProperty([k]);
      expect(cs, k).toHaveProperty([k]);
    }
  });
});
