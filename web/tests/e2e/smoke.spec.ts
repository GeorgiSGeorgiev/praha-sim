import { expect, test } from '@playwright/test';

test('loads the pilot data without console errors and switches language', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/?pause=1');
  await expect(page.locator('#scene')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Praha Sim' })).toBeVisible();
  // every tile of the start view loaded and meshed (set by render/app.ts)
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
    timeout: 270_000,
  });
  const stats = await page.evaluate(() =>
    (
      window as unknown as {
        __praha: { stats(): { calls: number; tiles: { loaded: number; tiles: number } } };
      }
    ).__praha.stats(),
  );
  expect(stats.tiles.loaded).toBe(stats.tiles.tiles);
  expect(stats.calls).toBeGreaterThan(10);
  expect(stats.calls).toBeLessThan(500);
  // the simulation worker started and ticks (10 Hz, also while the clock is paused)
  await page.waitForFunction(
    () => {
      const s = (window as unknown as { __praha: { sim(): { ready: boolean; tick: number } } }).__praha.sim();
      return s.ready && s.tick > 5;
    },
    null,
    { timeout: 60_000 },
  );

  await page.getByLabel('Language').selectOption('cs');
  await expect(page.getByText('Skutečná současná Praha jako simulace města')).toBeVisible();

  expect(errors).toEqual([]);
});
