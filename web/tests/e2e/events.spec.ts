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

test('protests come up in another place with every click, and a film shoot beside them (M9)', async () => {
  test.setTimeout(240_000);
  const p = page();
  type Row = { def?: string; stage: number };
  const on = () =>
    p.evaluate(() =>
      (window as unknown as { __praha: { events(): Row[] } }).__praha
        .events()
        .filter((e) => e.def && e.stage !== 2)
        .map((e) => e.def!),
    );
  await p.evaluate(() =>
    (window as unknown as { __praha: { setSpeed(s: number): void } }).__praha.setSpeed(1),
  );
  const drawer = p.locator('#drawer');
  if (!(await drawer.isVisible())) await p.getByRole('button', { name: /^(Disasters|Katastrofy)/ }).click();
  const protest = drawer.getByRole('button', { name: /^(Demonstration|Demonstrace)$/ });
  await protest.click();
  await expect.poll(async () => (await on()).length, { timeout: 60_000 }).toBe(1);
  await protest.click();
  await expect.poll(async () => new Set(await on()).size, { timeout: 60_000 }).toBe(2);
  await drawer.getByRole('button', { name: /^(Film shoot|Natáčení filmu)$/ }).click();
  await expect
    .poll(async () => (await on()).filter((d) => d.startsWith('film-')).length, { timeout: 60_000 })
    .toBe(1);
  await expect(p.locator('#incidents')).toContainText(/Film shoot|Natáčení filmu/, { timeout: 60_000 });
  // its card tells of the film, the scene and the people
  await p.getByTestId('film-open').first().click();
  await expect(p.getByTestId('cast-name')).not.toBeEmpty();
  await expect(p.locator('.film .credits li').first()).toBeVisible();
  // the button goes up to the camera of the set: all its lights and pieces are drawn (a shader that does not compile
  // is a console error, which fails the test)
  type View = { x: number; z: number };
  const view = () => p.evaluate(() => (window as unknown as { __praha: { state(): View } }).__praha.state());
  const from = await view();
  await p.getByTestId('film-watch').click();
  await expect
    .poll(async () => Math.hypot((await view()).x - from.x, (await view()).z - from.z), { timeout: 60_000 })
    .toBeGreaterThan(5);
  await p.waitForTimeout(3000);
});
