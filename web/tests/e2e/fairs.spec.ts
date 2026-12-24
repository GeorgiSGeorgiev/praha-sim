import { expect, test, type Page } from '@playwright/test';
import { sharedPage } from './shared';

// Christmas market on Old Town Square (M7 C3): it stands and is open by the calendar, and the What's on
// drawer goes to a market at a busy hour.

type Fairs = Record<'fairs' | 'open' | 'stalls' | 'people' | 'hour', number>;
const stats = (page: Page): Promise<Fairs> =>
  page.evaluate(() => (window as unknown as { __praha: { fairStats(): Fairs } }).__praha.fairStats());

test.describe('markets', () => {
  const s = sharedPage('?pause=1&tier=low&weather=cloudy&date=2026-12-12&t=17:00&cam=0,20,120,20,35');

  test('the Christmas market stands on Old Town Square, open and with people', async () => {
    await expect.poll(async () => (await stats(s.page())).stalls, { timeout: 90_000 }).toBeGreaterThan(60);
    await expect.poll(async () => (await stats(s.page())).people, { timeout: 60_000 }).toBeGreaterThan(80);
    expect((await stats(s.page())).open).toBeGreaterThan(0);
  });

  test("the What's on drawer opens by its key and visits an Easter market in spring", async () => {
    const page = s.page();
    await page.keyboard.press('4');
    const drawer = page.locator('.fairs');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('open now').first()).toBeVisible();
    const visit = drawer.getByRole('button', { name: /^Visit: Easter market/ }).first();
    await visit.focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(() =>
        page.evaluate(() =>
          new Date((window as never as { __praha: { time(): number } }).__praha.time()).getUTCMonth(),
        ),
      )
      .toBeLessThan(5);
    await page.keyboard.press('4');
    await expect(drawer).toBeHidden();
  });

  test('nothing of it stands there in the autumn', async () => {
    const page = s.page();
    await page.goto('/?pause=1&tier=low&weather=cloudy&date=2026-10-14&t=12:00&cam=0,20,120,20,35');
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
      timeout: 180_000,
    });
    expect((await stats(page)).stalls).toBe(0);
  });
});
