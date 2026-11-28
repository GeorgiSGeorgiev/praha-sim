import { expect, test } from '@playwright/test';

test('loads the app without console errors and switches language', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await expect(page.locator('#scene')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Praha Sim' })).toBeVisible();

  await page.getByRole('combobox').selectOption('cs');
  await expect(page.getByText('Skutečná současná Praha jako simulace města')).toBeVisible();

  expect(errors).toEqual([]);
});
