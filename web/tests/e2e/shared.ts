import { expect, test, type Page } from '@playwright/test';

// Each cold load of the pilot under SwiftShader (CPU WebGL on the CI runner) costs minutes, so the
// interaction tests share one page load per spec file, run serially, and use the Low tier: they check
// UI behaviour, which does not depend on the tier. The smoke test covers a load at the default tier.
// CI runs each spec file as its own parallel job (.github/workflows/deploy.yml, e2e matrix).

export type Praha = {
  probe(x: number, y: number): unknown;
  lens(): string;
  state(): { x: number; z: number };
  flying(): boolean;
};

export const praha = (page: Page) =>
  page.evaluateHandle(() => (window as unknown as { __praha: Praha }).__praha);

/** A screen point over a building, found through the picking probe (no selection side effects). */
export async function buildingPoint(page: Page): Promise<{ x: number; y: number }> {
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

/** One loaded page for the whole spec file; console errors are checked after every test. */
export function sharedPage(
  query: string,
  /** A smaller viewport makes SwiftShader frames cheaper (for tests that step frame by frame). */
  viewport?: { width: number; height: number },
): { page: () => Page } {
  let page: Page;
  const errors: string[] = [];
  test.describe.configure({ mode: 'serial', timeout: 420_000 }); // a cold load can take minutes on CI
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(420_000); // hooks do not inherit the describe timeout
    page = await browser.newPage(viewport ? { viewport } : {});
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`/${query}`);
    await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, {
      timeout: 400_000,
    });
  });
  test.afterAll(async () => page?.close());
  test.beforeEach(() => {
    errors.length = 0;
  });
  test.afterEach(() => expect(errors).toEqual([]));
  return { page: () => page };
}
