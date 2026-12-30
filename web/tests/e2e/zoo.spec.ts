import { expect, test } from '@playwright/test';
import { praha, sharedPage } from './shared';

/** Prague Zoo: an animal and an enclosure tell what they are when they are clicked. */
test.describe('the zoo', () => {
  const s = sharedPage('?pause=1&tier=low&weather=clear&season=summer&t=11:00');
  type Zoo = {
    look(x: number, z: number, d: number, h: number, p: number): void;
    app: { tiles: { lodAt(x: number, z: number): number } };
    zooAnimal(id: string): { x: number; z: number; size: number } | null;
    zooStats(): { ready?: boolean; idle?: boolean };
  };

  test('an elephant clicked shows its names, its exhibit and what is estimated', async () => {
    const page = s.page();
    const p = await praha(page);
    await p.evaluate((q) => (q as unknown as Zoo).look(-1150, -3480, 90, 0, 50));
    await page.waitForFunction(
      () => (window as unknown as { __praha: Zoo }).__praha.zooAnimal('sloni-zapad') !== null,
      null,
      { timeout: 90_000 },
    );
    await p.evaluate((q) => {
      const z = q as unknown as Zoo;
      const a = z.zooAnimal('sloni-zapad')!;
      z.look(a.x, a.z, 14, 0, 40);
    });
    await page.waitForTimeout(1500);
    // the ground there in full detail (not the whole city to the horizon: over 90 s on CI, 2026-12-30)
    await page.waitForFunction(
      () => {
        const z = (window as unknown as { __praha: Zoo }).__praha;
        const a = z.zooAnimal('sloni-zapad')!;
        return z.app.tiles.lodAt(a.x, a.z) === 0;
      },
      null,
      { timeout: 90_000 },
    );
    // the animal stands in the middle of the picture
    const { width, height } = page.viewportSize()!;
    const name = page.getByTestId('zoo-name');
    for (const dy of [-20, 0, -45, 20]) {
      await page.mouse.click(width / 2, height / 2 + dy);
      if (await name.isVisible().catch(() => false)) break;
      await page.waitForTimeout(800);
    }
    await expect(name).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('zoo-species').first()).toContainText('Elephas maximus');
    await expect(page.getByTestId('zoo-species').first()).toContainText('Slon indický');
    await expect(page.getByTestId('zoo-sure')).toContainText('Estimated');
    await name.press('Escape');
    await expect(name).toBeHidden();
  });
});
