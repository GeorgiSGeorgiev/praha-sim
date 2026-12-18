import { expect, test } from '@playwright/test';
import { sharedPage } from './shared';

// M6 event e2e (docs/m6-plan.md Parts 5-6), apart from sim.spec.ts so that CI runs it as its own job:
// the flood slider closes riverside roads and metro stations, and the event menu works by keyboard.
// (The fire milestone e2e stays in sim.spec.ts.) One shared page, the clock paused at 08:00.
const { page } = sharedPage('?tier=low&pause=1&t=08:00', { width: 800, height: 500 });

test('a flood: Q100 closes riverside roads and metro stations, the barriers keep them open (M6)', async () => {
  test.setTimeout(300_000);
  const p = page();
  type Api = {
    look(x: number, z: number, d: number, h: number, p: number): void;
    setSpeed(s: number): void;
    simQuery(w: string): Promise<unknown>;
    flood(o: { q?: number; barriers?: 'deploy' | 'remove' | 'up'; deployS?: number }): void;
    events(): { kind: number; items: number[]; names?: string[] }[];
  };
  type FloodQuery = {
    loaded: boolean;
    q: number;
    barriers: boolean;
    roadsClosed: number;
    walksClosed: number;
    metro: string[];
  };
  const flood = () =>
    p.evaluate(async () => {
      const a = (window as unknown as { __praha: Api }).__praha;
      return (await a.simQuery('flood')) as FloodQuery;
    });
  const floodClosures = () =>
    p.evaluate(async () => {
      const a = (window as unknown as { __praha: Api }).__praha;
      const rows = ((await a.simQuery('closures')) ?? []) as number[][];
      return rows.filter((r) => r[1] === 3).length; // REASON.flood
    });
  // a fresh page: the flood data comes in with the network
  await expect.poll(async () => (await flood()).loaded, { timeout: 120_000, intervals: [5_000] }).toBe(true);
  // the Old Town embankment by the Rudolfinum, at the 100-year flood
  await p.evaluate(() => {
    const a = (window as unknown as { __praha: Api }).__praha;
    a.setSpeed(1);
    a.look(-440, -280, 500, 0, 50);
    a.flood({ q: 4020 });
  });
  await expect.poll(async () => (await flood()).roadsClosed, { timeout: 30_000 }).toBeGreaterThan(0);
  const q100 = await flood();
  console.log('flood at Q100', JSON.stringify(q100));
  expect(q100.walksClosed).toBeGreaterThan(0);
  // the stations on the closing plan shut (the 2013 eight; Staroměstská and Malostranská in the pilot)
  await expect
    .poll(async () => (await flood()).metro.some((n) => n.includes('Staroměstská')), { timeout: 30_000 })
    .toBe(true);
  await expect.poll(floodClosures, { timeout: 30_000 }).toBeGreaterThan(0);
  // the main thread holds the flood event (the water layer and the panel read it)
  await expect
    .poll(
      () =>
        p.evaluate(
          () => (window as unknown as { __praha: Api }).__praha.events().find((e) => e.kind === 2)?.items[0],
        ),
      { timeout: 30_000 },
    )
    .toBe(4020);
  // the barriers, once up, keep the water off the streets behind them: fewer roads closed
  await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.flood({ barriers: 'up' }));
  await expect.poll(async () => (await flood()).barriers, { timeout: 30_000 }).toBe(true);
  const behind = await flood();
  console.log('flood at Q100 behind the barriers', JSON.stringify(behind));
  expect(behind.roadsClosed).toBeLessThan(q100.roadsClosed);
  // the flood ends: every flood closure is lifted
  await p.evaluate(() =>
    (window as unknown as { __praha: Api }).__praha.flood({ q: 0, barriers: 'remove', deployS: 5 }),
  );
  await expect.poll(floodClosures, { timeout: 30_000 }).toBe(0);
});

test('the event menu starts an outage by keyboard and the event panel lists it (M6)', async () => {
  test.setTimeout(120_000);
  const p = page();
  // the panel sits in the time panel (opened by its toggle on narrow screens)
  const toggle = p.locator('.panel-toggle');
  if (await toggle.isVisible()) await toggle.click();
  const menu = p.getByRole('button', { name: /Start an event|Spustit událost/ });
  await menu.focus();
  await p.keyboard.press('Enter');
  const outage = p.getByRole('button', { name: /Power outage here|Výpadek proudu zde/ });
  await outage.focus();
  await p.keyboard.press('Enter');
  await expect(p.locator('.event-list')).toContainText(/Power outage|Výpadek proudu/, { timeout: 30_000 });
  type Api = { simQuery(w: string): Promise<unknown> };
  const dark = await p.evaluate(async () => {
    const rows = (await (window as unknown as { __praha: Api }).__praha.simQuery('outage')) as {
      junctions: number;
    }[];
    return rows[0]?.junctions ?? 0;
  });
  console.log('outage junctions', dark);
  expect(dark).toBeGreaterThan(0);
  // power back for the tests after this one
  await p.evaluate(() =>
    (window as unknown as { __praha: { outage(o: { end: boolean }): void } }).__praha.outage({ end: true }),
  );
});
