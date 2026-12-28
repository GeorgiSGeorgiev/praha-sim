import { describe, expect, it } from 'vitest';
import { crewman } from '../../src/render/street/looks';
import { asOf } from '../../src/render/street/film/crew';
import { ACC_HAT } from '../../src/render/agents/person-shape';

const card = { name: 'N. N.', role: 'director' } as unknown as Parameters<typeof asOf>[1] & object;

describe('people of a film set look like the one on their card', () => {
  it('a man is a man and a woman a woman, whatever the figure was', () => {
    for (const woman of [true, false]) {
      const d = crewman(1, woman);
      expect(asOf(d, { ...card, woman: 0 }).woman).toBe(false);
      expect(asOf(d, { ...card, woman: 1 }).woman).toBe(true);
    }
  });
  it('nothing is guessed from a name: where the data says nothing, a plain figure under a hat', () => {
    const d = asOf(crewman(1, false), card);
    expect(d.hair).toBe(0);
    expect(d.acc & ACC_HAT).toBeTruthy();
  });
  it('nobody without a card is changed', () => {
    const d = crewman(3, true);
    expect(asOf(d, undefined)).toBe(d);
  });
});
