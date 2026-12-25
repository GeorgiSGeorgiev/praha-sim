// The city feed (M8 part 9): every topic has its wordings in both languages; on the built pilot data no post
// comes without its cause in the simulation, no wording twice within a day of the game, none when it is off.
import { describe, expect, it } from 'vitest';
import cs from '../../src/i18n/cs.json';
import en from '../../src/i18n/en.json';
import { weatherTopic, type FeedSystem, type Post } from '../../src/sim/feed';
import { ALL_TOPICS, EVENT_TOPIC, HOME_TOPICS, NEAR_ENOUGH, wordings } from '../../src/sim/feed/topics';
import { FACTORS } from '../../src/sim/mood/model';
import type { MoodSystem } from '../../src/sim/mood';
import { STAGE } from '../../src/sim/protocol';
import { hasPilot, pilotSim } from './pilot';

const DRY = { cloud: 0, rain: 0, snow: 0, fog: 0, wind: 2, temp: 18, thunder: 0, wet: 0, puddles: 0, ground: 0, roofs: 0, road: 0, ice: 0 }; // prettier-ignore

describe('the words of the feed', () => {
  it('has every wording in English and Czech, all different, and no others', () => {
    for (const dict of [en, cs] as Record<string, string>[]) {
      const seen = new Set<string>();
      const keys = ALL_TOPICS.flatMap((t) =>
        Array.from({ length: wordings(t) }, (_, k) => `feed.${t}.${k + 1}`),
      );
      for (const k of keys) {
        expect(dict[k], k).toBeTruthy();
        expect(seen.has(dict[k]!), k).toBe(false);
        seen.add(dict[k]!);
      }
      expect(Object.keys(dict).filter((k) => /^feed\..*\.\d+$/.test(k)).length).toBe(keys.length);
    }
    for (const h of HOME_TOPICS) expect(FACTORS as readonly string[]).toContain(h.split('.')[0]);
  });

  it('names the weather only when there is something to say', () => {
    expect(weatherTopic(DRY)).toBeNull();
    expect(weatherTopic({ ...DRY, rain: 1 })).toBe('rain');
    expect(weatherTopic({ ...DRY, rain: 8 })).toBe('downpour');
    expect(weatherTopic({ ...DRY, temp: 33 })).toBe('heat');
  });
});

describe.skipIf(!hasPilot)('the feed on the pilot', () => {
  it(
    'writes only about what happens, never the same twice a day, and can be off',
    { timeout: 300_000 },
    async () => {
      const S = await pilotSim(Date.UTC(2026, 4, 13, 9), { vehicles: 300, peds: 200, parked: 0 }, ['fire']);
      const { core, w } = S;
      const feed = S.sys('feed') as FeedSystem;
      const mood = S.sys('mood') as MoodSystem;
      w.window.set({
        poly: [-300, -300, 700, -300, 700, 700, -300, 700],
        camX: 200,
        camZ: 200,
        camY: 300,
        draw: 900,
      });
      const send = (m: object): void => void core.handle(m as Parameters<typeof core.handle>[0]);
      const all: Post[] = [];
      let done: string[] = [];
      let sky: string | null = null;
      const starts = new Map(Object.values(EVENT_TOPIC).map(([a]) => [a, true]));
      const peak = new Float64Array(3);
      const check = (p: Post): void => {
        const [kind, id] = p.cause.split(':');
        if (kind === 'event') {
          const e = w.events.get(Number(id));
          expect(!!e && e.stage !== STAGE.over, p.topic).toBe(starts.has(p.topic));
        } else if (kind === 'scene')
          expect(S.sys('traffic').sceneList.some((s: { id: number }) => s.id === Number(id))).toBe(true);
        else if (kind === 'weather') expect(p.topic).toBe(sky);
        else if (kind === 'project') expect(done.includes(id!)).toBe(p.topic === 'done');
        else if (kind === 'jam') {
          mood.worstQueue(peak);
          expect(peak[0]).toBeGreaterThan(0);
        } else if (kind === 'home') {
          const [, factor, sign] = p.topic.split('.');
          const r = mood.home(Number(id))!.reasons.find((q) => q.factor === factor)!;
          expect(Math.sign(r.points), p.topic).toBe(sign === 'up' ? 1 : -1);
          expect(Math.abs(r.points)).toBeGreaterThan(2);
          expect(Math.abs(r.value - p.n)).toBeLessThan(2);
          expect(p.n).toBeLessThanOrEqual(NEAR_ENOUGH[`${factor}.${sign}`] ?? Infinity);
          if (factor === 'jam') expect(p.does).toBe('works');
        } else expect(kind).toBe('aside');
      };
      const run = (ticks: number): void => {
        for (let k = 0; k < ticks; k++) {
          core.step(100);
          const last = all.at(-1)?.id ?? 0;
          for (const p of feed.ask(`feed:since:${last}`)) {
            check(p);
            all.push(p);
          }
        }
      };
      const topics = (from: number): string[] => all.slice(from).map((p) => p.topic);

      send({ t: 'weather', sky: DRY });
      send({ t: 'projects', done: [] });
      run(4000);
      // a quiet city: only what people say about their homes and what the traffic does
      expect(all.length).toBeGreaterThan(4);
      for (const p of topics(0)) expect(p).toMatch(/^(home\.|jam|aside|crash|stop)/);

      let n = all.length;
      sky = 'downpour';
      send({ t: 'weather', sky: { ...DRY, rain: 8 } });
      send({ t: 'fire', x: 200, z: 300, repairS: 60 });
      run(300);
      expect(topics(n)).toContain('downpour');
      expect(topics(n)).toContain('fire');
      n = all.length;
      done = ['con-wenceslas-tram'];
      send({ t: 'projects', done });
      run(100);
      expect(topics(n)).toContain('done');
      n = all.length;
      done = [];
      send({ t: 'projects', done });
      for (let k = 0; k < 40 && !topics(n).includes('fireOut'); k++) run(500); // (the brigade takes a while)
      expect(topics(n)).toContain('undone');
      expect(topics(n)).toContain('fireOut');

      const used = new Map<string, number>();
      for (const p of all) {
        const k = `${p.topic}.${p.wording}`;
        if (used.has(k)) expect(p.at - used.get(k)!, k).toBeGreaterThanOrEqual(86_400_000);
        used.set(k, p.at);
        expect(p.name).toMatch(/^\p{L}+$/u);
      }
      console.log(all.map((p) => `${p.topic}.${p.wording} ${p.name} ${p.age} n=${p.n}`).join('\n'));

      n = all.length;
      send({ t: 'feed', on: false });
      send({ t: 'fire', x: 400, z: 100 });
      run(1500);
      expect(all.length).toBe(n);
      // back on: nothing is told afterwards
      send({ t: 'feed', on: true });
      run(100);
      expect(topics(n)).not.toContain('fire');
    },
  );
});
