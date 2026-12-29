import { expect, test } from '@playwright/test';

test('loads the pilot data without console errors and switches language', async ({ page }) => {
  // (CI's software renderer: 7 min with ring 1, over 12 on a machine three times slower. Half the size of the usual
  // picture draws the same things with fewer pixels)
  test.setTimeout(1_700_000);
  await page.setViewportSize({ width: 960, height: 540 });
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/?pause=1&weather=clear');
  await expect(page.locator('#scene')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Praha Sim' })).toBeVisible();
  // every tile of the start view loaded and meshed (set by render/app.ts)
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
    timeout: 600_000,
  });
  // ... and the far ones out of sight after it (tile-manager.ts `later`): all of them come. How fast says something of
  // the machine only, so the wait goes on as long as they keep coming, and ends when none has for 2 minutes
  const left = (): Promise<number> =>
    page.evaluate(() => {
      const { loaded, tiles } = (
        window as unknown as {
          __praha: { stats(): { tiles: { loaded: number; tiles: number } } };
        }
      ).__praha.stats().tiles;
      return tiles - loaded;
    });
  for (let n = await left(); n > 0; n = await left())
    await expect
      .poll(left, { message: `tiles stopped coming with ${n} left`, timeout: 120_000 })
      .toBeLessThan(n);
  // draw calls of a steady frame: the median of 15 frames (a frame that also refreshes the shadow map
  // draws the scene twice, ~560 calls; one read on such a frame failed CI now and then)
  const calls = await page.evaluate(async () => {
    const a = (window as unknown as { __praha: { stats(): { calls: number } } }).__praha;
    const out: number[] = [];
    for (let k = 0; k < 15; k++) {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      out.push(a.stats().calls);
    }
    return out.sort((x, y) => x - y)[7]!;
  });
  expect(calls).toBeGreaterThan(10);
  expect(calls).toBeLessThan(500);
  // the simulation worker started and ticks (10 Hz, also while the clock is paused)
  await page.waitForFunction(
    () => {
      const s = (window as unknown as { __praha: { sim(): { ready: boolean; tick: number } } }).__praha.sim();
      return s.ready && s.tick > 5;
    },
    null,
    { timeout: 60_000 },
  );

  // the language sits in the settings popover of the top bar
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Language').selectOption('cs');
  await expect(page.getByRole('navigation', { name: 'Nástroje' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nastavení' })).toBeVisible();

  expect(errors).toEqual([]);
});
