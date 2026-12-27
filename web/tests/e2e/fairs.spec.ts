import { expect, test, type Page } from '@playwright/test';
import { sharedPage } from './shared';

// Christmas market on Old Town Square (M7 C3): it stands and is open by the calendar, and the What's on
// drawer goes to a market at a busy hour.

type Fairs = Record<'fairs' | 'open' | 'stalls' | 'people' | 'hour', number>;
const stats = (page: Page): Promise<Fairs> =>
  page.evaluate(() => (window as unknown as { __praha: { fairStats(): Fairs } }).__praha.fairStats());

test.describe('markets', () => {
  const s = sharedPage('?debug=1&pause=1&tier=low&weather=cloudy&date=2026-12-12&t=17:00&cam=0,20,120,20,35');

  test('the Christmas market stands on Old Town Square, open and with people', async () => {
    await expect.poll(async () => (await stats(s.page())).stalls, { timeout: 90_000 }).toBeGreaterThan(60);
    await expect.poll(async () => (await stats(s.page())).people, { timeout: 60_000 }).toBeGreaterThan(80);
    expect((await stats(s.page())).open).toBeGreaterThan(0);
  });

  test('somebody at the market has a card: who they are, where from, what they do', async () => {
    const page = s.page();
    // (someone who stays: a card for each kind is found by their number, then clicked in the middle of the view)
    type Folk = { x: number; z: number; doing: string; guest: boolean };
    type App = { __praha: { app: { folkAt(id: string): Folk | null; look(...a: unknown[]): void } } };
    const at = await page.evaluate(() => {
      const { app } = (window as unknown as App).__praha;
      for (let f = 1; f < 40; f++)
        for (let i = 0; i < 1400; i++) {
          const p = app.folkAt(`${f}:${i}`);
          if (p && p.doing === 'buys') return p;
        }
      return null;
    });
    expect(at).not.toBeNull();
    await page.evaluate(([x, z]) => (window as unknown as App).__praha.app.look(x, z, 14, 0, 45, false), [
      at!.x,
      at!.z,
    ] as const);
    await page.locator('#scene').focus();
    await expect(async () => {
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('folk-doing')).toBeVisible({ timeout: 4_000 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByTestId('folk-name')).toContainText(/, \d+/, { timeout: 30_000 });
    await page.keyboard.press('Escape');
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
