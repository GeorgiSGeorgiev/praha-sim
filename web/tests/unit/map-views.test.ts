// The map views of M8 part 7: each has a legend, a note, a source and the "estimate" mark, in colours that
// stay apart for colour-blind people; the ramps run smoothly from the worse end to the better.
import { describe, expect, it } from 'vitest';
import cs from '../../src/i18n/cs.json';
import en from '../../src/i18n/en.json';
import { FLOOD_COLORS, RENT_COLORS, rentColor, SITE_COLORS } from '../../src/render/area-lens';
import { HOME_PALETTE, HOME_RAMPS, shadeOf, type HomeView } from '../../src/render/home-lens';
import { LENSES, type LensId } from '../../src/render/lens';

const VIEWS: LensId[] = ['happiness', 'rent', 'reach', 'green', 'floodRisk', 'sites'];
const rgb = (h: string): number[] => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
/** What people without green (deutan) or red (protan) cones see of a colour (Viénot et al. 1999), linear RGB. */
const seen = {
  usual: (c: number[]) => c,
  deutan: ([r, g, b]: number[]) => {
    const y = 0.29275 * r! + 0.70725 * g!;
    return [y, y, -0.02234 * r! + 0.02234 * g! + b!];
  },
  protan: ([r, g, b]: number[]) => {
    const y = 0.11238 * r! + 0.88762 * g!;
    return [y, y, 0.00401 * r! - 0.00401 * g! + b!];
  },
};
const apart = (a: number[], b: number[]): number => {
  const c = (v: number): number => Math.max(0, v) ** (1 / 2.2) * 255;
  return Math.hypot(...a.map((v, i) => c(v) - c(b[i]!)));
};

describe('map views', () => {
  it.each(VIEWS)('%s has a legend, a source and the mark of an estimate in both languages', (id) => {
    const l = LENSES[id];
    expect(l.legend.length).toBeGreaterThanOrEqual(4);
    expect(l.sources!.length).toBeGreaterThan(0);
    for (const k of [l.label, l.note!, l.estimate!, ...l.legend.map((i) => i.label)]) {
      expect(en).toHaveProperty([k]);
      expect(cs).toHaveProperty([k]);
    }
  });

  it.each(VIEWS)('%s keeps its colours apart for colour-blind eyes', (id) => {
    const cols = LENSES[id].legend.map((i) => rgb(i.color));
    for (const [name, eye] of Object.entries(seen))
      for (let i = 0; i < cols.length; i++)
        for (let j = 0; j < i; j++)
          expect(apart(eye(cols[i]!), eye(cols[j]!)), `${id} ${name} ${i} ${j}`).toBeGreaterThan(24);
  });

  it('shades a value smoothly, the better end last', () => {
    for (const view of Object.keys(HOME_RAMPS) as HomeView[]) {
      const s = HOME_RAMPS[view].stops;
      expect(s.map((v) => shadeOf(view, v))).toEqual([1, 26, 51, 76, 101]);
      expect(shadeOf(view, s[0] + (s[0] - s[4]))).toBe(1);
      expect(shadeOf(view, s[4] + (s[4] - s[0]) * 2)).toBe(101);
    }
    expect(shadeOf('happiness', NaN)).toBe(0);
    for (let k = 2; k <= 101; k++)
      expect(apart(rgb(HOME_PALETTE[k]!), rgb(HOME_PALETTE[k - 1]!))).toBeLessThan(8);
  });

  it('puts a rent in its class', () => {
    expect([470, 480, 495, 512].map(rentColor)).toEqual(RENT_COLORS);
    expect(new Set([...FLOOD_COLORS, ...Object.values(SITE_COLORS)]).size).toBe(7);
  });
});
