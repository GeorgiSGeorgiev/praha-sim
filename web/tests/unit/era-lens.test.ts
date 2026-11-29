import { describe, expect, it } from 'vitest';
import { FACADE_BYTES, FREC } from '../../src/data/tile';
import { ERA_GROUPS, eraLensValue, LENSES } from '../../src/render/lens';

function facade(records: [number, number][]): Uint8Array {
  const f = new Uint8Array(records.length * FACADE_BYTES);
  records.forEach(([era, conf], i) => {
    f[i * FACADE_BYTES + FREC.era] = era;
    f[i * FACADE_BYTES + FREC.confidence] = conf;
  });
  return f;
}

describe('era lens', () => {
  it('maps every era E01–E15 to exactly one group', () => {
    const seen = ERA_GROUPS.flatMap((g) => g.eras).sort((a, b) => a - b);
    expect(seen).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it('uses the pale tint for low confidence and grey for unset records', () => {
    const f = facade([
      [5, 90],
      [5, 30],
      [0, 0],
    ]);
    const hist = ERA_GROUPS.findIndex((g) => g.eras.includes(5));
    expect(eraLensValue(f, 0)).toBe(2 * hist);
    expect(eraLensValue(f, 1)).toBe(2 * hist + 1);
    const unset = eraLensValue(f, 2);
    expect(LENSES.era.buildingPalette[unset]).toBe('#dddddd');
    for (let i = 0; i < 2 * ERA_GROUPS.length; i++)
      expect(LENSES.era.buildingPalette[i]).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
