import { expect, test, type Page } from '@playwright/test';
import { sharedPage } from './shared';

// M7 C5–C10: boats and birds of the season, the air and noise lenses, sound that needs a click first, and
// riding along with a tram.

interface Hooks {
  boatStats(): Record<string, number>;
  birdStats(): Record<string, number>;
  airStats(): Record<string, number>;
  voices(): number;
  heard(): { sound: string; x: number; z: number; heard: number }[];
  state(): { x: number; z: number };
}
const ask = <T>(page: Page, f: (p: Hooks) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__praha)`) as Promise<T>;

test.describe('life of the city', () => {
  // the Old Town weir on a summer afternoon, the clock running
  const s = sharedPage('?speed=1&tier=low&weather=clear&date=2026-07-15&t=14:00&cam=-660,280,160,20,30', {
    width: 800,
    height: 520,
  });

  test('boats are out in summer, with pedal boats and no steamer in the locks alone', async () => {
    await expect
      .poll(async () => (await ask(s.page(), (p) => p.boatStats())).pedal ?? 0, { timeout: 60_000 })
      .toBeGreaterThan(5);
    const birds = await ask(s.page(), (p) => p.birdStats());
    expect(birds.swift ?? 0).toBeGreaterThan(5); // summer birds, and no rooks
    expect(birds.rook ?? 0).toBe(0);
  });

  test('it is silent until the first click, then the weir is heard; M mutes it', async () => {
    const page = s.page();
    expect(await ask(page, (p) => p.voices())).toBe(0);
    await page.getByRole('button', { name: /^Lenses/ }).click();
    await expect.poll(() => ask(page, (p) => p.heard().map((e) => e.sound)), { timeout: 60_000 }).toContain('weir'); // prettier-ignore
    await expect.poll(() => ask(page, (p) => p.voices()), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.keyboard.press('m');
    await expect.poll(() => ask(page, (p) => p.voices()), { timeout: 30_000 }).toBe(0);
    await page.keyboard.press('m');
  });

  test('the air lens says what it is like in the middle of the view', async () => {
    const page = s.page();
    await page.getByRole('radio', { name: 'Air' }).check();
    await expect(page.getByTestId('field-here')).toContainText('NO₂', { timeout: 90_000 });
    await page.getByRole('radio', { name: 'Noise' }).check();
    await expect(page.getByTestId('field-here')).toContainText('dB', { timeout: 90_000 });
    await page.getByRole('radio', { name: 'Normal' }).check();
  });

  test('riding along: the view goes with the tram and the next stop is written', async () => {
    const page = s.page();
    await page.keyboard.press('5');
    const at = await ask(page, (p) => p.state());
    const on = page.getByRole('button', { name: 'Get on the nearest tram or bus' });
    await expect(async () => {
      if (await on.isVisible()) await on.click();
      await expect(page.getByTestId('ride')).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000 });
    await expect(page.getByTestId('ride').locator('strong').nth(1)).not.toBeEmpty();
    await expect
      .poll(
        async () => {
          const to = await ask(page, (p) => p.state());
          return Math.hypot(to.x - at.x, to.z - at.z);
        },
        { timeout: 90_000 },
      ) // prettier-ignore
      .toBeGreaterThan(20);
    await page.getByRole('button', { name: 'Get off' }).click();
    await expect(page.getByTestId('ride')).toHaveCount(0);
  });

  test('the air ambulance sets out when it is asked for', async () => {
    const page = s.page();
    await page.getByRole('button', { name: 'Watch it land at Zítkovy sady' }).click();
    await expect
      .poll(async () => (await ask(page, (p) => p.airStats())).heli, { timeout: 60_000 })
      .toBeGreaterThan(0);
  });
});
