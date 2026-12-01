import { expect, test, type Page } from '@playwright/test';

// Each cold load of the pilot under SwiftShader (CPU WebGL on the CI runner) costs minutes, so the
// interaction tests share two page loads, run serially, and use the Low tier: they check UI behaviour,
// which does not depend on the tier. The smoke test covers a load at the default tier.

type Praha = {
  probe(x: number, y: number): unknown;
  lens(): string;
  state(): { x: number; z: number };
  flying(): boolean;
};

const praha = (page: Page) => page.evaluateHandle(() => (window as unknown as { __praha: Praha }).__praha);

async function open(page: Page, errors: string[], query: string): Promise<void> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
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

/** One loaded page per describe block; console errors are checked after every test. */
function sharedPage(query: string): { page: () => Page } {
  let page: Page;
  const errors: string[] = [];
  test.describe.configure({ mode: 'serial', timeout: 420_000 }); // a cold load can take minutes on CI
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(420_000); // hooks do not inherit the describe timeout
    page = await browser.newPage();
    await open(page, errors, query);
  });
  test.afterAll(async () => page?.close());
  test.beforeEach(() => {
    errors.length = 0;
  });
  test.afterEach(() => expect(errors).toEqual([]));
  return { page: () => page };
}

test.describe('buildings', () => {
  const s = sharedPage('?pause=1&tier=low&cam=-250,330,330,35,32');

  test('the info panel opens on a building, with estimates marked', async () => {
    const page = s.page();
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

  test('the era lens shows its legend and the info panel names the era as an estimate', async () => {
    const page = s.page();
    await page.getByRole('radio', { name: 'Era' }).check();
    expect(await (await praha(page)).evaluate((p) => p.lens())).toBe('era');
    await expect(page.getByTestId('legend')).toContainText('Baroque');
    const pt = await buildingPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const era = page.getByTestId('era-info');
    await expect(era).toBeVisible({ timeout: 30_000 });
    await expect(era.locator('.estimate')).toBeVisible();
    await expect(era).toContainText('not from the real facade');
    await page.keyboard.press('Escape');
    await page.getByRole('radio', { name: 'Normal' }).check();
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

test.describe('view', () => {
  const s = sharedPage('?pause=1&tier=low&t=12:00&season=summer');

  test('the population lens toggles and shows its legend', async () => {
    const page = s.page();
    await page.getByRole('radio', { name: 'Population' }).check();
    await expect(page.getByTestId('legend')).toBeVisible();
    expect(await (await praha(page)).evaluate((p) => p.lens())).toBe('population');
    expect(page.url()).toContain('lens=population');
    await page.getByRole('radio', { name: 'Normal' }).check();
    await expect(page.getByTestId('legend')).toBeHidden();
  });

  test('the season picker moves the date and the sun', async () => {
    const page = s.page();
    const season = page.getByRole('combobox', { name: 'Season' });
    await expect(season).toHaveValue('summer');
    await expect(page.locator('.time')).toContainText('Jul');
    await season.selectOption('winter');
    await expect(page.locator('.time')).toContainText('Jan', { timeout: 30_000 });
    // the January noon sun in Prague stays below 20°
    await expect(page.locator('.time')).toContainText(/altitude 1\d\.\d°/, { timeout: 30_000 });
  });

  // last in this block: it moves the camera away from the start view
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
    await page.waitForFunction(
      (b) => {
        const p = (window as unknown as { __praha: Praha }).__praha;
        const st = p.state();
        return !p.flying() && Math.hypot(st.x - b.x, st.z - b.z) > 200;
      },
      before,
      { timeout: 60_000 },
    );
  });
});
