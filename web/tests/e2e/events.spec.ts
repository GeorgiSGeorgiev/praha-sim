import { expect, test } from '@playwright/test';
import { sharedPage } from './shared';

// M6 event e2e (docs/m6-plan.md Parts 5-6), apart from sim.spec.ts so that CI runs it as its own job:
// the flood slider closes riverside roads and metro stations, and the event menu works by keyboard.
// (The fire milestone e2e stays in sim.spec.ts.) One shared page, the clock paused at 08:00.
const { page } = sharedPage('?tier=low&pause=1&weather=clear&t=08:00', { width: 800, height: 500 });

test('a flood: Q100 closes riverside roads and metro stations, the barriers keep them open (M6)', async () => {
  test.setTimeout(300_000);
  const p = page();
  type Api = {
    look(x: number, z: number, d: number, h: number, p: number): void;
    setSpeed(s: number): void;
    simQuery(w: string): Promise<unknown>;
    flood(o: { q?: number; barriers?: 'deploy' | 'remove' | 'up'; deployS?: number; course?: number }): void;
    skipTime(h: number): void;
    events(): { kind: number; items: number[]; names?: string[] }[];
  };
  type FloodQuery = {
    loaded: boolean;
    q: number;
    barriers: boolean;
    roadsClosed: number;
    walksClosed: number;
    metro: string[];
    up: number;
    phase: number;
    hours: number;
    evacuated: number;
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
  // a flood with a course (M6b Part 5), skipped through: its peak, then its end with everything open
  const skip = (h: number) =>
    p.evaluate((n) => (window as unknown as { __praha: Api }).__praha.skipTime(n), h);
  await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.flood({ course: 4020 }));
  await expect.poll(async () => (await flood()).phase, { timeout: 30_000 }).toBe(1);
  await skip(66);
  await expect.poll(async () => (await flood()).q, { timeout: 30_000 }).toBe(4020);
  const peak = await flood();
  console.log('the course at its peak', JSON.stringify(peak));
  expect(peak.up).toBeGreaterThan(0); // barrier sections built on the way
  expect(peak.evacuated).toBeGreaterThan(0);
  expect(peak.roadsClosed).toBeLessThan(q100.roadsClosed);
  await skip(130);
  await expect.poll(async () => (await flood()).q, { timeout: 30_000 }).toBe(0);
  await expect.poll(floodClosures, { timeout: 30_000 }).toBe(0);
});

test('the Disasters drawer places an outage by keyboard and its incident card tracks it (M6b)', async () => {
  test.setTimeout(120_000);
  const p = page();
  // the rail button opens the drawer; the kind enters the place mode; Enter places at the view centre
  const rail = p.getByRole('button', { name: /^(Disasters|Katastrofy)/ });
  await rail.focus();
  await p.keyboard.press('Enter');
  await expect(p.locator('#drawer')).toBeVisible();
  const outage = p.locator('#drawer').getByRole('button', { name: /^(Power outage|Výpadek proudu)$/ });
  await outage.focus();
  await p.keyboard.press('Enter');
  const centre = p.getByRole('button', { name: /Place at view centre|Umístit do středu pohledu/ });
  // (a frame takes over a second on some runners)
  await expect(centre).toBeFocused({ timeout: 30_000 });
  await p.keyboard.press('Enter');
  await expect(centre).toHaveCount(0);
  const card = p.locator('#incidents article').filter({ hasText: /Power outage|Výpadek proudu/ });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByRole('progressbar')).toBeVisible();
  await card.getByRole('button', { name: /Details|Podrobnosti/ }).click();
  await expect(card).toContainText(/Dark junctions|Křižovatky bez semaforů/);
  // Follow flies the view there and stays on
  await card.getByRole('button', { name: /Follow|Sledovat/ }).click();
  await expect(card.getByRole('button', { name: /Follow|Sledovat/ })).toHaveAttribute('aria-pressed', 'true');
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
