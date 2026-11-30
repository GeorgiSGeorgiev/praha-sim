import { expect, test, type Page } from '@playwright/test';

type Praha = {
  probe(x: number, y: number): unknown;
  lens(): string;
  state(): { x: number; z: number };
};

async function ready(page: Page, query: string) {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
    timeout: 270_000,
  });
}

/** A screen point over a building, found through the picking probe (no selection side effects). */
async function buildingPoint(page: Page): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(() => {
    const praha = (window as unknown as { __praha: Praha }).__praha;
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (let r = 0; r < 12; r++)
      for (let c = 0; c < 12; c++) {
        const x = w * (0.3 + (0.4 * c) / 11);
        const y = h * (0.3 + (0.4 * r) / 11);
        if (praha.probe(x, y)) return { x, y };
      }
    return null;
  });
  expect(p).not.toBeNull();
  return p!;
}

test.describe('interaction', () => {
  test.setTimeout(420_000); // SwiftShader on a 2-core CI runner: a cold page load can take 3 min
  const errors: string[] = [];
  test.beforeEach(({ page }) => {
    errors.length = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  });
  test.afterEach(() => expect(errors).toEqual([]));

  test('the info panel opens on a building, with estimates marked', async ({ page }) => {
    await ready(page, '?pause=1&cam=-250,330,330,35,32');
    const pt = await buildingPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('dl')).toBeVisible({ timeout: 30_000 });
    // residents are always an estimate and must say so visibly
    await expect(dialog.locator('.estimate').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('keyboard: Enter on the focused map selects the building at the centre', async ({ page }) => {
    await ready(page, '?pause=1&cam=-120,260,120,20,60');
    await page.locator('#scene').focus();
    await page.keyboard.press('Enter');
    const hit = await page.evaluate(() =>
      (window as unknown as { __praha: Praha }).__praha.probe(window.innerWidth / 2, window.innerHeight / 2),
    );
    if (hit) await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('the population lens toggles and shows its legend', async ({ page }) => {
    await ready(page, '?pause=1');
    await page.getByRole('radio', { name: 'Population' }).check();
    await expect(page.getByTestId('legend')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __praha: Praha }).__praha.lens())).toBe(
      'population',
    );
    expect(page.url()).toContain('lens=population');
    await page.getByRole('radio', { name: 'Normal' }).check();
    await expect(page.getByTestId('legend')).toBeHidden();
  });

  test('the era lens shows its legend and the info panel names the era as an estimate', async ({ page }) => {
    await ready(page, '?pause=1&lens=era&cam=-250,330,330,35,32');
    expect(await page.evaluate(() => (window as unknown as { __praha: Praha }).__praha.lens())).toBe('era');
    await expect(page.getByTestId('legend')).toContainText('Baroque');
    const pt = await buildingPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const era = page.getByTestId('era-info');
    await expect(era).toBeVisible({ timeout: 30_000 });
    await expect(era.locator('.estimate')).toBeVisible();
    await expect(era).toContainText('not from the real facade');
  });

  test('search moves the view to a street', async ({ page }) => {
    await ready(page, '?pause=1');
    const before = await page.evaluate(() => (window as unknown as { __praha: Praha }).__praha.state());
    await page.keyboard.press('/');
    await page.keyboard.type('Nerudova');
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Enter');
    // the fly-to is wall-clock timed (1.4 s, instant with reduced motion): wait until it has landed
    await page.waitForFunction(
      (b) => {
        const p = (window as unknown as { __praha: Praha & { flying(): boolean } }).__praha;
        const s = p.state();
        return !p.flying() && Math.hypot(s.x - b.x, s.z - b.z) > 200;
      },
      before,
      { timeout: 60_000 },
    );
    const after = await page.evaluate(() => (window as unknown as { __praha: Praha }).__praha.state());
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(200);
  });

  test('the season picker moves the date and the sun', async ({ page }) => {
    await ready(page, '?pause=1&t=12:00&season=summer');
    const season = page.getByRole('combobox', { name: 'Season' });
    await expect(season).toHaveValue('summer');
    await expect(page.locator('.time')).toContainText('Jul');
    await season.selectOption('winter');
    await expect(page.locator('.time')).toContainText('Jan', { timeout: 30_000 });
    // the January noon sun in Prague stays below 20°
    await expect(page.locator('.time')).toContainText(/altitude 1\d\.\d°/, { timeout: 30_000 });
  });
});
