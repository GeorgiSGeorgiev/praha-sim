import { expect, test } from '@playwright/test';
import { sharedPage } from './shared';

// M3 content: curated places from content.json.gz, found through search and shown in the info panel.
test.describe('content', () => {
  const s = sharedPage('?pause=1&tier=low&t=12:00');

  const searchFor = async (text: string) => {
    const page = s.page();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('/');
    await page.keyboard.press('Control+A');
    await page.keyboard.type(text);
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Enter');
  };

  test('a landmark found by search shows its own facts, sources and building data', async () => {
    const page = s.page();
    await searchFor('Our Lady before Týn');
    const panel = page.getByRole('dialog');
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Church of Our Lady before Týn', {
      timeout: 30_000,
    });
    const facts = panel.getByRole('list', { name: 'Facts' });
    await expect(facts.getByRole('listitem').nth(2)).toBeVisible(); // 3 to 5 facts per landmark
    await expect(panel.getByText(/checked 2026-/).first()).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Building data' })).toBeVisible();
  });

  test('a statue without a building of its own opens as a place', async () => {
    const page = s.page();
    await searchFor('Jan Hus Memorial');
    const panel = page.getByRole('dialog');
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Jan Hus Memorial', {
      timeout: 30_000,
    });
    await expect(panel.getByRole('heading', { name: 'Building data' })).toHaveCount(0);
    await expect(panel.getByRole('list', { name: 'Facts' })).toBeVisible();
  });
});
