import { chromium } from '@playwright/test';
const browser = await chromium.launch({
  channel: 'msedge',
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
page.on('console', (m) => m.text().startsWith('dbg') && console.log(m.text()));
await page.goto('http://localhost:4173/?pause=1&tier=low');
await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 300_000 });
await page.evaluate(() =>
  window.addEventListener(
    'keydown',
    (e) =>
      console.log(
        'dbg win keydown',
        e.key,
        document.activeElement?.tagName,
        document.activeElement?.id || document.activeElement?.className,
      ),
    true,
  ),
);
await page.keyboard.press('/');
await page.keyboard.type('Jan Hus Memorial');
await page.getByRole('option').first().waitFor();
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Data & licences' }).click();
await page.waitForTimeout(500);
console.log('dbg active', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60)));
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
console.log('dbg about dialogs', await page.getByRole('dialog', { name: 'About the data' }).count());
await browser.close();
