import { expect, test } from '@playwright/test';
import { praha, sharedPage, type Praha } from './shared';

test.describe('view', () => {
  const s = sharedPage('?pause=1&weather=clear&tier=low&t=12:00&season=summer');

  test('the population lens toggles and shows its legend', async () => {
    const page = s.page();
    // the lenses open in the drawer from the left rail
    const rail = page.getByRole('button', { name: 'Lenses' });
    await rail.click();
    await page.getByRole('radio', { name: 'Population' }).check();
    await expect(page.getByTestId('legend')).toBeVisible();
    expect(await (await praha(page)).evaluate((p) => p.lens())).toBe('population');
    expect(page.url()).toContain('lens=population');
    await page.getByRole('radio', { name: 'Normal' }).check();
    await expect(page.getByTestId('legend')).toBeHidden();
    await rail.click();
    await expect(page.locator('#drawer')).toHaveCount(0);
  });

  test('the season picker moves the date and the sun', async () => {
    const page = s.page();
    // the season and the sun are in the clock's popover on the top bar
    const clock = page.getByRole('button', { name: /^Time and season/ });
    await clock.click();
    const season = page.getByRole('combobox', { name: 'Season' });
    await expect(season).toHaveValue('summer');
    await expect(page.locator('.time')).toContainText('Jul');
    await season.selectOption('winter');
    await expect(page.locator('.time')).toContainText('Jan', { timeout: 30_000 });
    await expect(page.locator('.time input[type=date]')).toHaveValue(/-01-/);
    // the January noon sun in Prague stays below 20°
    await expect(page.locator('.time')).toContainText(/altitude 1\d\.\d°/, { timeout: 30_000 });
    await clock.click();
  });

  test('the weather picker wets the streets and dries them again (M7)', async () => {
    const page = s.page();
    const clock = page.getByRole('button', { name: /^Time and season/ });
    await clock.click();
    const weather = page.getByRole('combobox', { name: 'Weather' });
    const line = page.locator('.time');
    await expect(weather).toHaveValue('clear');
    await weather.selectOption('rain');
    await expect(line).toContainText('wet streets', { timeout: 150_000 });
    // a kind the month does not have cannot be chosen (the test before set the date to winter)
    await expect(weather.locator('option[value="heat"]')).toBeDisabled();
    await weather.selectOption('clear');
    await expect(line).not.toContainText('wet streets', { timeout: 150_000 });
    await clock.click();
  });

  // last in this file: it moves the camera away from the start view
  test('search moves the view to a street', async () => {
    const page = s.page();
    const before = await (await praha(page)).evaluate((p) => p.state());
    // the shared page may still have focus in a control from the previous test (e.g. the season picker)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('/');
    await page.keyboard.type('Nerudova');
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Enter');
    // the fly-to is wall-clock timed (1.4 s, instant with reduced motion): wait until it has landed
    // (its first frames load the new place: up to a minute on SwiftShader CI)
    await page.waitForFunction(
      (b) => {
        const p = (window as unknown as { __praha: Praha }).__praha;
        const st = p.state();
        return !p.flying() && Math.hypot(st.x - b.x, st.z - b.z) > 200;
      },
      before,
      { timeout: 180_000 },
    );
  });
});
