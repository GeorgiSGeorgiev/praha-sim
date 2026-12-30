import { expect, test } from '@playwright/test';
import { sharedPage } from './shared';
import { buildLimbs } from './tools/limbs/build.mjs';
import type { Limb } from './tools/limbs/main';

// The Film shoots drawer (docs/film-shoots.md 4): it tells what a scene waits for, a start by hand brings its fog and its
// night, the take can begin again, and the weather and the hour from before come back when it is stopped.
type App = {
  __praha: {
    app: {
      clock: { time: number; season: string };
      weather: { choice: string };
      contacts(): { id: string; things: { what: string; over: number; under: number }[]; people: string[] }[];
      state(): { x: number; y: number; z: number };
      filmView(id: string, animate?: boolean): unknown;
      filmCam: { state: { id: string | null; left: string | null } };
      lettering(): { where: string; text: string; wide: number; high: number }[];
    };
  };
};
const STAIRS = 'film-mission-impossible-1996@kampa-stairs';

test.describe('film shoots', () => {
  const s = sharedPage('?debug=1&tier=low&weather=cloudy&date=2026-05-12&t=11:00&speed=1&cam=0,20,120,20,35');

  const city = () =>
    s.page().evaluate(() => {
      const { clock, weather } = (window as unknown as App).__praha.app;
      return { h: new Date(clock.time).getUTCHours(), weather: weather.choice, season: clock.season };
    });
  const drawer = () => s.page().locator(`[data-shoot="${STAIRS}"]`);

  // (two tests, one after the other: together they took all of a slow CI machine's 7 minutes, 2026-12-30)
  test('a scene is started from its drawer, and seen', async () => {
    const page = s.page();
    await page.keyboard.press('9');
    const row = drawer();
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(row).toHaveAttribute('data-status', 'waiting');
    await expect(row).toContainText('fog');
    await expect(row).toContainText('night');
    await row.getByRole('button', { name: /^Start:/ }).click();
    await expect.poll(async () => (await city()).weather).toBe('fog');
    expect((await city()).season).toBe('spring');
    await expect(row).toHaveAttribute('data-status', 'filming', { timeout: 120_000 });
    // nothing hangs in the air or stands in the ground, nobody's soles slide, every word fits its sign
    await expect
      .poll(
        () =>
          page.evaluate((id) => {
            const c = (window as unknown as App).__praha.app.contacts().find((q) => q.id === id);
            if (!c) return 'not there';
            const off = c.things.filter((q) => q.over > 0.12 || q.under < -0.12).map((q) => q.what);
            return [...off, ...c.people].join(', ');
          }, STAIRS),
        { timeout: 60_000 },
      )
      .toBe('');
    const signs = await page.evaluate(() => (window as unknown as App).__praha.app.lettering());
    expect(signs.length).toBeGreaterThan(40);
    expect(signs.filter((q) => q.wide > 0.97 || q.high > 0.97)).toEqual([]);
    // its camera holds whatever is pressed; a drag hands over without a jump, and there is a way back (user 2026-12-28)
    const at = () =>
      page.evaluate(() => {
        const { app } = (window as unknown as App).__praha;
        return { ...app.state(), ...app.filmCam.state };
      });
    const off = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    await page.evaluate((id) => (window as unknown as App).__praha.app.filmView(id, false), STAIRS);
    await expect.poll(async () => (await at()).id, { timeout: 60_000 }).toBe(STAIRS);
    const held = await at();
    await page.mouse.click(640, 600);
    await page.mouse.wheel(0, -900);
    await page.mouse.wheel(0, 2400);
    await page.locator('canvas#scene').focus();
    for (const k of ['+', '-', 'PageDown', 'Enter']) await page.keyboard.press(k);
    expect(off(await at(), held)).toBeLessThan(0.5);
    expect((await at()).id).toBe(STAIRS);
    await page.mouse.move(400, 420);
    await page.mouse.down();
    for (let k = 1; k <= 5; k++) await page.mouse.move(400 + 12 * k, 420);
    await page.mouse.up();
    await expect.poll(async () => (await at()).left).toBe(STAIRS);
    expect(off(await at(), held)).toBeLessThan(60);
    await page.getByTestId('film-cam-back').getByRole('button').first().click();
    await expect.poll(async () => (await at()).id).toBe(STAIRS);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await at()).id).toBe(null);
    // its card at the right fits the window, with every button of it
    const over = await page.$$eval('#incidents .incident button', (l) =>
      l.map((b) => b.getBoundingClientRect().right).filter((r) => r > innerWidth),
    );
    expect(over).toEqual([]);
  });

  test('a scene is stopped from its drawer, and the city is as it was', async () => {
    const row = drawer();
    await row.getByRole('button', { name: /^Restart the take:/ }).click();
    await row.getByRole('button', { name: /^Stop:/ }).click();
    await expect.poll(async () => (await city()).weather).toBe('cloudy');
    expect((await city()).h).toBeLessThan(16);
    await expect(row).toHaveAttribute('data-status', 'finished', { timeout: 180_000 });
  });
});

// (the time also counts the setting up of a second page, which takes over half a minute on CI while the city's own
// page still draws; a limit set inside the test comes too late for that)
test.describe.configure({ timeout: 180_000 });

test('nobody has rubber limbs, and what is carried is in the fist', async ({ page }) => {
  await page.addScriptTag({ content: await buildLimbs() });
  const limbs = await page.evaluate(() => (window as unknown as { limbs: () => Limb[] }).limbs());
  expect(limbs.filter((q) => q.off > (/held|hangs/.test(q.what) ? 0.002 : 0.03))).toEqual([]);
});
