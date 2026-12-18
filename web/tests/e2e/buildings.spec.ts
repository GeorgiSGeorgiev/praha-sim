import { expect, test } from '@playwright/test';
import { buildingPoint, praha, sharedPage } from './shared';

test.describe('buildings', () => {
  const s = sharedPage('?pause=1&tier=low&cam=-328,330,417,35,32');

  test('the info panel opens on a building, with estimates marked', async () => {
    const page = s.page();
    const pt = await buildingPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // the inspector's sections are folded: open the building data
    await dialog.getByRole('button', { name: /building data/ }).click({ timeout: 30_000 });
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
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /building data/ })
      .click({ timeout: 30_000 });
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
