import { expect, test, type Page } from '@playwright/test';
import { sharedPage } from './shared';

// M7 C5–C10: boats and birds of the season, the air and noise lenses, sound that needs a click first, and
// riding along with a tram.

interface Hooks {
  boatStats(): Record<string, number>;
  birdStats(): Record<string, number>;
  airStats(): Record<string, number>;
  voices(): number;
  heard(): { sound: string; x: number; z: number; heard: number }[];
  state(): { x: number; z: number };
  peopleOnScreen(vehicles?: boolean): number[][];
}
const ask = <T>(page: Page, f: (p: Hooks) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__praha)`) as Promise<T>;

test.describe('life of the city', () => {
  // the Old Town weir on a summer afternoon, the clock running
  const s = sharedPage('?speed=1&tier=low&weather=clear&date=2026-07-15&t=14:00&cam=-660,280,160,20,30', {
    width: 800,
    height: 520,
  });

  test('boats are out in summer, with pedal boats and no steamer in the locks alone', async () => {
    await expect
      .poll(async () => (await ask(s.page(), (p) => p.boatStats())).pedal ?? 0, { timeout: 60_000 })
      .toBeGreaterThan(5);
    const birds = await ask(s.page(), (p) => p.birdStats());
    expect(birds.swift ?? 0).toBeGreaterThan(5); // summer birds, and no rooks
    expect(birds.rook ?? 0).toBe(0);
  });

  test('it is silent until the first click, then the weir is heard; M mutes it', async () => {
    const page = s.page();
    expect(await ask(page, (p) => p.voices())).toBe(0);
    await page.getByRole('button', { name: /^Lenses/ }).click();
    await expect.poll(() => ask(page, (p) => p.heard().map((e) => e.sound)), { timeout: 60_000 }).toContain('weir'); // prettier-ignore
    await expect.poll(() => ask(page, (p) => p.voices()), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.keyboard.press('m');
    await expect.poll(() => ask(page, (p) => p.voices()), { timeout: 30_000 }).toBe(0);
    await page.keyboard.press('m');
  });

  test('the air lens says what it is like in the middle of the view', async () => {
    const page = s.page();
    await page.getByRole('radio', { name: 'Air' }).check();
    await expect(page.getByTestId('field-here')).toContainText('NO₂', { timeout: 90_000 });
    await page.getByRole('radio', { name: 'Noise' }).check();
    await expect(page.getByTestId('field-here')).toContainText('dB', { timeout: 90_000 });
    await page.getByRole('radio', { name: 'Normal' }).check();
  });

  test('riding along: the view goes with the tram and the next stop is written', async () => {
    const page = s.page();
    await page.keyboard.press('5');
    const at = await ask(page, (p) => p.state());
    const on = page.getByRole('button', { name: 'Get on the nearest tram or bus' });
    await expect(async () => {
      if (await on.isVisible()) await on.click();
      await expect(page.getByTestId('ride')).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000 });
    await expect(page.getByTestId('ride').locator('strong').nth(1)).not.toBeEmpty();
    // (it may stand at a red light or a stop for a while: on a slow runner that took the whole minute and a half)
    await page.evaluate(`window.__praha.setSpeed(4)`);
    await expect
      .poll(
        async () => {
          const to = await ask(page, (p) => p.state());
          return Math.hypot(to.x - at.x, to.z - at.z);
        },
        { timeout: 180_000 },
      ) // prettier-ignore
      .toBeGreaterThan(20);
    await page.evaluate(`window.__praha.setSpeed(1)`);
    // (one that comes to the end of its line lets everybody off by itself)
    const off = page.getByRole('button', { name: 'Get off' });
    await expect(async () => {
      if (await off.isVisible()) await off.click({ timeout: 10_000 });
      await expect(page.getByTestId('ride')).toHaveCount(0, { timeout: 10_000 });
    }).toPass({ timeout: 90_000 });
  });

  test('the air ambulance sets out when it is asked for', async () => {
    const page = s.page();
    await page.getByRole('button', { name: 'Watch it land at Zítkovy sady' }).click();
    await expect
      .poll(async () => (await ask(page, (p) => p.airStats())).heli, { timeout: 60_000 })
      .toBeGreaterThan(0);
  });

  test('a person clicked tells who they are and where they go, the same when clicked again (M8)', async () => {
    const page = s.page();
    await page.keyboard.press('Escape');
    // Old Town Square; the clock stands still, so that nobody walks from under the pointer
    await page.evaluate(`window.__praha.look(0, 0, 70, 20, 50, false); window.__praha.setSpeed(1)`);
    const seen = () => ask(page, (p) => p.peopleOnScreen().filter((r) => r[2]! > 90 && r[2]! < 460 && r[3]! > 80 && r[3]! < 440)); // prettier-ignore
    await expect.poll(async () => (await seen()).length, { timeout: 90_000 }).toBeGreaterThan(5);
    await page.evaluate(`window.__praha.setSpeed(0)`);
    const card = page.locator('.person');
    const open = async (r: number[], secs = 20): Promise<string> => {
      await page.mouse.click(r[2]!, r[3]!);
      await expect(card).toBeVisible({ timeout: secs * 1000 });
      await expect(page.getByTestId('person-doing')).not.toBeEmpty({ timeout: 20_000 });
      return card.getByRole('heading', { level: 2 }).innerText();
    };
    let named = '';
    // (the clock stands still: who cannot be clicked, behind a roof or a tree, never can; the next one then)
    let k = 0;
    await expect(async () => {
      for (const r of (await seen()).slice(k)) {
        k++;
        const name = await open(r, 10);
        if (!/, \d+$/.test(name)) continue;
        named = name;
        await expect(card.locator('.estimate').first()).toBeVisible();
        await expect(card.getByText(/An invented person/)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(card).toHaveCount(0);
        expect(await open(r)).toBe(name);
        break;
      }
      if (named === '') k = 0;
      expect(named).not.toBe('');
    }).toPass({ timeout: 180_000 });
    // the view goes along until Esc (M9)
    await page.getByTestId('follow').click();
    await expect(page.getByTestId('follow-bar')).toContainText(named.replace(/, \d+$/, ''), {
      timeout: 30_000,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('follow-bar')).toHaveCount(0, { timeout: 30_000 });
    await page.keyboard.press('Escape');
  });

  test('a vehicle clicked tells what it does and where it drives; a parked car that it is parked (M9)', async () => {
    const page = s.page();
    await page.keyboard.press('Escape');
    // a street in Vinohrady with cars at its kerb, from above
    await page.evaluate(`window.__praha.setSpeed(1); window.__praha.fly(604, 828, 120, 20, 75)`);
    const seen = () => ask(page, (p) => p.peopleOnScreen(true).filter((r) => r[2]! > 90 && r[2]! < 460 && r[3]! > 80 && r[3]! < 440)); // prettier-ignore
    await expect.poll(async () => (await seen()).length, { timeout: 90_000 }).toBeGreaterThan(1);
    const card = page.locator('.vehicle');
    const told = new Set<string>();
    await expect(async () => {
      // (the clock stands still while they are clicked, and runs on for others to come by)
      await page.evaluate(`window.__praha.setSpeed(1)`);
      await page.waitForTimeout(3000);
      await page.evaluate(`window.__praha.setSpeed(0)`);
      for (const r of await seen()) {
        await page.mouse.click(r[2]!, r[3]!);
        await expect(card).toBeVisible({ timeout: 10_000 });
        await expect(page.getByTestId('vehicle-kind')).not.toBeEmpty();
        // (a line vehicle names its next stop, everything else says what it does)
        const doing = page.getByTestId('vehicle-doing').or(page.getByTestId('vehicle-next'));
        await expect(doing.first()).not.toBeEmpty({ timeout: 10_000 });
        const text = await doing.first().innerText();
        told.add(/^Parked/.test(text) ? 'parked' : 'other');
        if (told.size === 2) break;
      }
      expect([...told].sort()).toEqual(['other', 'parked']);
    }).toPass({ timeout: 180_000 });
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
  });

  test('the map views say what they show, where it comes from and that it is an estimate (M8)', async () => {
    const page = s.page();
    await page.getByRole('button', { name: /^Lenses/ }).click();
    for (const name of ['Happiness', 'Rent', 'Flood risk', 'Building sites']) {
      await page.getByRole('radio', { name }).check();
      const panel = page.locator('.drawer, .panel').filter({ has: page.getByRole('radio', { name }) });
      await expect(panel.locator('.estimate').first()).toBeVisible();
      await expect(panel.locator('.sources a').first()).toBeVisible();
    }
    await page.getByRole('radio', { name: 'Normal' }).check();
  });

  test('residents write in the city feed until it is switched off (M8)', async () => {
    const page = s.page();
    await page.evaluate(`window.__praha.setSpeed(1)`);
    await page.getByRole('button', { name: /^City feed/ }).click();
    const posts = page.locator('.feed-list li');
    await expect(posts.first()).toBeVisible({ timeout: 120_000 });
    await expect(posts.first().locator('strong')).toContainText(/^\S+, \d+$/); // a first name and an age
    await expect(posts.first().locator('p').nth(1)).not.toContainText(/[{}]|feed\./);
    const on = page.getByRole('checkbox', { name: 'Residents write posts' });
    await on.uncheck();
    await expect(posts).toHaveCount(0);
    await expect(page.getByText('The feed is switched off.')).toBeVisible();
    await on.check();
    await page.keyboard.press('Escape');
  });
});
