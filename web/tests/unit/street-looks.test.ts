import { describe, expect, it } from 'vitest';
import { ABREAST, type StreetTheme } from '../../src/core/street-events';
import { GeoBuilder } from '../../src/render/agents/geo-builder';
import { CARRIED } from '../../src/render/street/carried';
import { COSTUMES } from '../../src/render/street/costumes';
import { crewman, dress, HEX, HOLD, items, officer, onlooker } from '../../src/render/street/looks';
import { BEASTS, OWN } from '../../src/render/street/parade-pieces';
import { FILM_PIECES } from '../../src/render/street/film/pieces';
import { SET_PIECES } from '../../src/render/street/set-pieces';

const THEMES: (StreetTheme | undefined)[] = [
  undefined,
  'space',
  'pride',
  'mikulas',
  'kings',
  'masks',
  'witches',
  'baroque',
  'martin',
  'lanterns',
  'candles',
  'couples',
  'fog',
  'gala',
  'cold',
  'stunt',
  'duel',
  'neon',
];
const ALL = { ...COSTUMES, ...CARRIED, ...OWN, ...SET_PIECES, ...FILM_PIECES };

describe('looks of the street events', () => {
  it.each(THEMES)('%s: everything worn exists and is held the way it is made for', (theme) => {
    for (let i = 0; i < 400; i++) {
      const d = dress(theme, i);
      expect(d).toEqual(dress(theme, i));
      expect(HEX[d.top], `${theme} ${i}`).toBeDefined();
      expect(HEX[d.legs]).toBeDefined();
      const held = d.worn.filter(([n]) => n in CARRIED && n !== 'drum');
      expect(held.length).toBeLessThan(2);
      if (held.length) expect(d.hold).not.toBe(HOLD.none);
      for (const [n, c] of d.worn) {
        expect(ALL[n], n).toBeDefined();
        expect(HEX[c], n).toBeDefined();
      }
    }
  });

  it('the things of a column do not stand in each other, and leave people to walk', () => {
    for (const theme of THEMES) {
      const list = items(theme, 100);
      for (const a of list) {
        expect(a.piece in ALL || a.piece in BEASTS, a.piece).toBe(true);
        for (const b of list)
          if (a !== b && a.lane === b.lane)
            expect(a.row + a.rows <= b.row || b.row + b.rows <= a.row).toBe(true);
      }
    }
    expect(ABREAST).toBe(4);
  });

  it('lookers-on, crew and police are plain people', () => {
    for (let i = 0; i < 50; i++)
      for (const d of [onlooker(i), crewman(i, true), officer(i)]) expect(d.worn).toEqual([]);
  });

  it.each(Object.keys({ ...ALL, ...BEASTS }))('%s: is built, of a size that fits', (name) => {
    const b = new GeoBuilder();
    (ALL[name] ?? BEASTS[name]![1])(b);
    const g = b.build(1, 1, 1);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    // (what stands on a film set, once each, may be as high as a house front; what is carried may not)
    expect(g.getAttribute('position').count).toBeGreaterThan(name === 'shirtfront' ? 8 : 20);
    expect(g.getAttribute('position').count, 'light enough').toBeLessThan(
      name in FILM_PIECES ? 10_000 : 4000,
    );
    expect(max.y).toBeLessThan(name in FILM_PIECES ? 14 : 5);
    // (hung up, or let into a slope: legs of the tent, steps; rails are measured from their top)
    const deep = ['rocket', 'puff', 'flake', 'cable', 'tuberail', 'tent', 'tread', 'twinrail', 'railend'];
    if (!deep.includes(name)) expect(min.y).toBeGreaterThan(-0.05);
  });
});
