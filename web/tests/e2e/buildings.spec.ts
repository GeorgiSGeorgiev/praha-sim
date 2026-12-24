import { expect, test, type Page } from '@playwright/test';
import { buildingPoint, praha, sharedPage } from './shared';

/** Opens an inspector fold with the keyboard and waits until it says so. */
async function openFold(page: Page, name: RegExp): Promise<void> {
  const button = page.getByRole('dialog').getByRole('button', { name });
  await button.focus({ timeout: 30_000 });
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true', { timeout: 30_000 });
}

test.describe('buildings', () => {
  const s = sharedPage('?pause=1&weather=clear&tier=low&cam=-328,330,417,35,32');

  test('the info panel opens on a building, with estimates marked', async () => {
    const page = s.page();
    const pt = await buildingPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const dialog = page.getByRole('dialog');
    // the first frames after loading take 4 s each in software: the click waits behind them
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    // the inspector's sections are folded: open the building data by keyboard (a pointer click waited
    // for the card to be "stable" and timed out on SwiftShader CI twice)
    await openFold(page, /building data/);
    await expect(dialog.locator('dl')).toBeVisible({ timeout: 30_000 });
    // residents are always an estimate and must say so visibly
    await expect(dialog.locator('.estimate').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('the era lens shows its legend and the info panel names the era as an estimate', async () => {
    const page = s.page();
    const lenses = page.getByRole('button', { name: 'Lenses' });
    await lenses.click();
    await page.getByRole('radio', { name: 'Era' }).check();
    expect(await (await praha(page)).evaluate((p) => p.lens())).toBe('era');
    await expect(page.getByTestId('legend')).toContainText('Baroque');
    await lenses.click(); // the drawer closes, the lens stays
    const pt = await buildingPoint(page);
    await page.mouse.click(pt.x, pt.y);
    await openFold(page, /building data/);
    const era = page.getByTestId('era-info');
    await expect(era).toBeVisible({ timeout: 30_000 });
    await expect(era.locator('.estimate')).toBeVisible();
    await expect(era).toContainText('not from the real facade');
    await page.keyboard.press('Escape');
    await lenses.click();
    await page.getByRole('radio', { name: 'Normal' }).check();
    await lenses.click();
  });

  test('keyboard: Enter on the focused map selects the building at the centre', async () => {
    const page = s.page();
    await page.locator('#scene').focus();
    await page.keyboard.press('Enter');
    const hit = await (
      await praha(page)
    ).evaluate((p) => p.probe(window.innerWidth / 2, window.innerHeight / 2));
    if (hit) await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
