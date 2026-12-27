import { describe, expect, it } from 'vitest';
import { CITY_TONES, lookOf, LOOKS, toneOf, TONES, VISITOR_TONES } from '../../src/core/skin';
import { originOf, tonesOf } from '../../src/sim/mood/origins';
import { visitorOf } from '../../src/sim/mood/people';
import type { HomesFile } from '../../src/sim/mood/model';
import { pilotGlobal } from './pilot';

const homes = pilotGlobal<HomesFile>('homes');

describe('how people look and where they are from', () => {
  it('gives everybody one look, by the shares of the tones', () => {
    for (const [T, visitor] of [
      [VISITOR_TONES, true],
      [CITY_TONES, false],
    ] as const) {
      expect(T.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      const n = new Array<number>(TONES).fill(0);
      for (let id = 1; id <= 20_000; id++) {
        n[toneOf(id, visitor)]!++;
        const l = lookOf(id, visitor);
        expect(LOOKS[l]).toBeDefined();
        expect(lookOf(id, visitor)).toBe(l);
      }
      T.forEach((s, t) => expect(Math.abs(n[t]! / 20_000 - s)).toBeLessThan(0.012));
    }
  });

  it.runIf(homes?.world)('the picture and the cards have the same shares', () => {
    const w = homes!.world!;
    tonesOf(w, true).forEach((s, t) => expect(s, `visitors, tone ${t}`).toBeCloseTo(VISITOR_TONES[t]!, 2));
    tonesOf(w, false).forEach((s, t) => expect(s, `city, tone ${t}`).toBeCloseTo(CITY_TONES[t]!, 2));
  });

  it.runIf(homes?.world)(
    'visitors come from the countries as often as the guests do, always the same person',
    () => {
      const w = homes!.world!;
      const all = w.countries.reduce((s, c) => s + c.visits, 0);
      const n = new Map<string, number>();
      for (let id = 1; id <= 20_000; id++) {
        const v = visitorOf(homes!, id)!;
        expect(v.name.length).toBeGreaterThan(1);
        n.set(v.code, (n.get(v.code) ?? 0) + 1);
      }
      for (const c of w.countries)
        expect(Math.abs((n.get(c.code) ?? 0) / 20_000 - c.visits / all), c.code).toBeLessThan(0.015);
      expect(visitorOf(homes!, 77)).toEqual(visitorOf(homes!, 77));
      // a name from here with every look, and names from abroad with every look
      for (let t = 0; t < TONES; t++) {
        const of = [];
        for (let id = 1; id < 200_000 && of.length < 300; id++)
          if (toneOf(id, false) === t) of.push(originOf(w, id, false, (id * 0.6180339887) % 1));
        expect(of.some((c) => c === null)).toBe(true);
        expect(of.some((c) => c !== null)).toBe(true);
      }
    },
  );
});
