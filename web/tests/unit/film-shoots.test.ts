// The menu of the film shoots: the conditions a start by hand sets, the stages of a shoot, the start and the end in the
// simulation, and the shoots that begin by themselves.
import { describe, expect, it } from 'vitest';
import { firstTalk, newTake, PHASE, READY_S, shootAt, takeStart, TALK_S } from '../../src/core/film-take';
import type { Fair } from '../../src/core/fairs';
import { conditionsFor, waitsFor } from '../../src/core/shoot-conditions';
import { missing, type StreetEventDef } from '../../src/core/street-events';
import { Rng } from '../../src/core/rng';
import { AutoShoots } from '../../src/sim/events/shoots';

const def = (over: Partial<StreetEventDef> = {}): StreetEventDef => ({
  id: 'film-a@b',
  kind: 'film',
  pool: 'film',
  name: { cs: 'A', en: 'A' },
  x: 0,
  z: 0,
  lines: [],
  hours: 4,
  people: 10,
  scene: { key: 'x', len: 20, at: [0, 0, 0], acts: [{ card: 0, look: 'suit', steps: [[0, 0, 0, 0, 0], [6, 9, 0, null, 1]] }] }, // prettier-ignore
  ...over,
});
const NOW = Date.UTC(2026, 11, 20, 11);
const city = (time: number, weather: string) => ({
  time,
  fog: weather === 'fog' ? 0.8 : 0,
  snowCm: weather === 'snow' ? 6 : 0,
  umbrellas: weather === 'rain' ? 0.5 : 0,
});

describe('conditions of a film shoot', () => {
  it('sets what each scene needs, and nothing is missing then', () => {
    for (const needs of [
      { night: 1, weather: 'fog' },
      { weather: 'snow', season: 'winter' },
      { night: 1, season: 'winter' },
      { night: 1, weather: 'rain', season: 'summer' },
      { night: 0 },
      undefined,
    ] as StreetEventDef['needs'][])
      for (const from of [NOW, NOW + 11 * 3_600_000, Date.UTC(2026, 5, 21, 2)]) {
        const c = conditionsFor(def({ needs }), from, []);
        expect(missing(needs, city(c.time, c.weather)), JSON.stringify(needs)).toEqual([]);
      }
  });

  it('leaves the clock where it is when it fits, and moves off a market', () => {
    expect(conditionsFor(def({ needs: { night: 0 } }), NOW, []).time).toBe(NOW);
    const fair = { id: 'xmas', kind: 'xmas', name: { cs: '', en: '' }, x: 0, z: 0, crowd: 10, from: '11-28', to: '01-06', hours: [10, 22] } as Fair; // prettier-ignore
    const c = conditionsFor(def({ needs: { night: 1 }, clash: ['xmas'] }), NOW, [fair]);
    // (a day in January, when it is gone)
    expect(new Date(c.time).toISOString().slice(5, 10)).toBe('01-15');
  });

  it('tells what a shoot waits for', () => {
    const d = def({ needs: { night: 1, weather: 'fog' } });
    expect(waitsFor(d, city(NOW, 'clear'))).toEqual(['fog', 'night']);
  });
});

describe('stages of a film shoot', () => {
  it('rehearses once, then talks, and a take begins again at the slate', () => {
    const d = def();
    const k = newTake();
    expect(shootAt(d, READY_S + 1, k).phase).toBe(PHASE.rehearse);
    expect(shootAt(d, firstTalk(d) + 1, k).phase).toBe(PHASE.talk);
    expect(k.n).toBe(1);
    for (const s of [2, TALK_S + 8, TALK_S + 30, 100, 150]) {
      const t = firstTalk(d) + s;
      const n = shootAt(d, t, newTake()).n;
      const again = shootAt(d, takeStart(d, t) + 0.01, k);
      expect([again.phase, again.n]).toEqual([PHASE.slate, n]);
    }
  });
});

describe('shoots that begin by themselves', () => {
  const run = (defs: StreetEventDef[], on: boolean, hours: number): string[] => {
    const a = new AutoShoots();
    a.on = on;
    const rng = new Rng(5);
    const out: string[] = [];
    for (let h = 0; h < hours; h += 0.1) {
      const d = a.next(360_000, defs, rng, () => true);
      if (d) out.push(d.id);
    }
    return out;
  };
  const all = [def({ id: 'film-xxx@a' }), def({ id: 'film-mission-impossible-1996@b' })];
  it('is off until it is switched on, then about two in a day, the easter eggs less often', () => {
    expect(run(all, false, 240)).toEqual([]);
    const got = run(all, true, 24 * 60);
    expect(got.length / 60).toBeGreaterThan(1.3);
    expect(got.length / 60).toBeLessThan(3.5);
    const rare = got.filter((i) => i.includes('mission')).length;
    expect(rare).toBeGreaterThan(5);
    expect(rare).toBeLessThan(got.length / 2);
  });
});
