import { describe, expect, it } from 'vitest';
import { animalProfile, LIKES, SORTS, TRAITS } from '../../src/core/animal-profiles';
import { SPECIES } from '../../src/core/birds';
import cs from '../../src/i18n/cs.json';
import en from '../../src/i18n/en.json';

describe('profiles of animals', () => {
  it('are always the same for the same animal, and differ between animals', () => {
    expect(animalProfile('bird:3:7', 'gull')).toEqual(animalProfile('bird:3:7', 'gull'));
    const all = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const p = animalProfile(`bird:0:${i}`, 'gull');
      expect(p.traits[0]).not.toBe(p.traits[1]);
      all.add(JSON.stringify(p));
    }
    expect(all.size).toBeGreaterThan(35);
  });

  it('have words in both languages for every kind', () => {
    const keys = [...Array.from({ length: TRAITS }, (_, i) => `animal.trait.${i}`)];
    for (const s of SPECIES) expect(SORTS[s], s).toBeDefined();
    for (const [species, sort] of Object.entries(SORTS)) {
      keys.push(`animal.kind.${species}`);
      for (let i = 0; i < LIKES; i++) keys.push(`animal.likes.${sort}.${i}`);
    }
    for (const k of keys) for (const f of [en, cs] as Record<string, string>[]) expect(f[k], k).toBeTruthy();
  });
});
