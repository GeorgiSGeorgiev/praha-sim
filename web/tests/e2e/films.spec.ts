import { expect, test } from '@playwright/test';
import { sharedPage } from './shared';

// The Film shoots drawer (docs/film-shoots.md 4): it tells what a scene waits for, a start by hand brings its fog and its
// night, the take can begin again, and the weather and the hour from before come back when it is stopped.
type App = {
  __praha: { app: { clock: { time: number; season: string }; weather: { choice: string } } };
};
const STAIRS = 'film-mission-impossible-1996@kampa-stairs';

test.describe('film shoots', () => {
  const s = sharedPage('?debug=1&tier=low&weather=cloudy&date=2026-05-12&t=11:00&speed=1&cam=0,20,120,20,35');

  test('a scene is started, seen, and stopped from its drawer', async () => {
    const page = s.page();
    const city = () =>
      page.evaluate(() => {
        const { clock, weather } = (window as unknown as App).__praha.app;
        return { h: new Date(clock.time).getUTCHours(), weather: weather.choice, season: clock.season };
      });
    await page.keyboard.press('9');
    const row = page.locator(`[data-shoot="${STAIRS}"]`);
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(row).toHaveAttribute('data-status', 'waiting');
    await expect(row).toContainText('fog');
    await expect(row).toContainText('night');
    await row.getByRole('button', { name: /^Start:/ }).click();
    await expect.poll(async () => (await city()).weather).toBe('fog');
    expect((await city()).season).toBe('spring');
    await expect(row).toHaveAttribute('data-status', 'filming', { timeout: 120_000 });
    // its card at the right fits the window, with every button of it
    const over = await page.$$eval('#incidents .incident button', (l) =>
      l.map((b) => b.getBoundingClientRect().right).filter((r) => r > innerWidth),
    );
    expect(over).toEqual([]);
    await row.getByRole('button', { name: /^Restart the take:/ }).click();
    await row.getByRole('button', { name: /^Stop:/ }).click();
    await expect.poll(async () => (await city()).weather).toBe('cloudy');
    expect((await city()).h).toBeLessThan(16);
    await expect(row).toHaveAttribute('data-status', 'finished', { timeout: 180_000 });
  });
});
