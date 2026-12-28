// The invented lives on the cards: always the same for the same person, true to what is seen of them, told in both
// languages, and not one drama among them.
import { describe, expect, it } from 'vitest';
import { lifeKeys, lifeOf, type LifeAsk } from '../../src/core/life';
import cs from '../../src/i18n/cs.json';
import en from '../../src/i18n/en.json';
import { ARCH } from '../../src/sim/peds/archetypes';

const ask = (o: Partial<LifeAsk>): LifeAsk => ({
  id: 7, arch: ARCH.office, age: 40, household: 3, does: 'works', goal: 2, doing: 'walk', hour: 14, weekend: false, fine: false, wet: false, ...o,
}); // prettier-ignore
const many = (o: Partial<LifeAsk>) => Array.from({ length: 400 }, (_, id) => lifeOf(ask({ ...o, id })));

describe('lives', () => {
  it('has words for everything in both languages', () => {
    for (const k of lifeKeys()) {
      expect(en, k).toHaveProperty([`life.${k}`]);
      expect(cs, k).toHaveProperty([`life.${k}`]);
    }
  });
  it('tells the same person’s story the same way, and different people different ones', () => {
    expect(lifeOf(ask({}))).toEqual(lifeOf(ask({})));
    expect(new Set(many({}).map((l) => `${l.work}${l.likes}${l.errand}`)).size).toBeGreaterThan(300);
  });
  it('fits the place they go to, the hour and the age', () => {
    expect(many({ goal: 1 }).every((l) => l.errand!.startsWith('go.1.'))).toBe(true);
    expect(many({ goal: 8, hour: 8 }).every((l) => l.errand === 'go.work')).toBe(true);
    expect(many({ goal: 8, hour: 8, weekend: true }).some((l) => l.errand === 'go.work')).toBe(false);
    expect(many({ age: 17, does: 'studies' }).every((l) => l.work!.startsWith('school.') && l.home === 'home.parents')).toBe(true); // prettier-ignore
    expect(many({ household: 1 }).every((l) => l.home === 'home.alone')).toBe(true);
    const guests = many({ does: undefined, household: undefined, goal: 5 });
    expect(guests.every((l) => !l.work && !l.home && l.errand!.startsWith('guest.5'))).toBe(true);
  });
  it('keeps the days ordinary: small ups and downs, more ups', () => {
    const points = many({}).flatMap((l) => l.day.map((d) => d.points));
    expect(Math.max(...points.map(Math.abs))).toBeLessThanOrEqual(8);
    expect(points.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});
