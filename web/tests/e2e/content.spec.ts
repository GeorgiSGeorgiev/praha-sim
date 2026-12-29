import { expect, test } from '@playwright/test';
import { sharedPage } from './shared';

// M3 content: curated places from content.json.gz, found through search and shown in the info panel.
// On CI (SwiftShader) the camera settles slowly, so discovery can take tens of seconds: 60 s waits.
test.describe('content', () => {
  const s = sharedPage('?pause=1&weather=clear&tier=low&t=12:00');

  const searchFor = async (text: string, first: string) => {
    const page = s.page();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('/');
    await page.keyboard.press('Control+A');
    await page.keyboard.type(text);
    // the list renders after the last key: wait until it shows this query's best match, not a partial one
    // (at the start the places may still be on their way)
    await expect(page.getByRole('option').first()).toContainText(first, { timeout: 60_000 });
    await page.keyboard.press('Enter');
  };

  test('a landmark found by search shows its own facts, sources and building data', async () => {
    const page = s.page();
    await searchFor('Our Lady before Týn', 'Church of Our Lady before Týn');
    const panel = page.getByRole('dialog');
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Church of Our Lady before Týn', {
      timeout: 60_000,
    });
    // the inspector's sections are folded: open the facts
    await panel.getByRole('button', { name: 'History and facts' }).click();
    const facts = panel.getByRole('list', { name: 'Facts' });
    await expect(facts.getByRole('listitem').nth(2)).toBeVisible(); // 3 to 5 facts per landmark
    await expect(panel.getByText(/checked 2026-/).first()).toBeVisible();
    // the building's own data joins once its tile is there (slow under SwiftShader on CI)
    await expect(panel.getByRole('heading', { name: 'Building data' })).toBeVisible({ timeout: 90_000 });
    // the building's municipal district opens its economy card: sourced figures, estimates marked
    await panel.getByRole('button', { name: /economy/ }).click();
    await expect(panel.getByText('Population')).toBeVisible();
    await expect(panel.locator('.district-card .estimate').first()).toBeVisible();
    // the happiness of its people, from the simulation: a value, three reasons, marked as an estimate
    const mood = panel.getByRole('region', { name: 'Happiness in Praha 1' });
    await expect(mood.getByRole('meter')).toBeVisible({ timeout: 90_000 });
    await expect(mood.locator('.mood-reasons').first().getByRole('listitem')).toHaveCount(3);
    await expect(mood.locator('.estimate')).toBeVisible();
  });

  test('zooming in close to a hidden curiosity finds it: notice, marker, collection, card', async () => {
    const page = s.page();
    type Praha = {
      place(id: string): Promise<{ x: number; z: number; name: { en: string } } | null>;
      markers(): number;
      look(x: number, z: number, d: number, h: number, p: number): void;
    };
    // the rail button of the collection drawer carries the count in its name ("Collection 3/61")
    const collection = page.getByRole('button', { name: /^Collection/ });
    // earlier views may already have found places nearby (Týn holds Tycho Brahe's tomb)
    const count = async () => Number((await collection.getAttribute('aria-label'))!.match(/(\d+)\//)![1]);
    const before = await count();
    const markersBefore = await page.evaluate(() =>
      (window as unknown as { __praha: Praha }).__praha.markers(),
    );
    const vent = await page.evaluate(() =>
      (window as unknown as { __praha: Praha }).__praha.place('folimanka-painted-vent'),
    );
    expect(vent).not.toBeNull();
    // hidden places stay out of search until found
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('/');
    await page.keyboard.type('Folimank');
    await expect(page.getByRole('option', { name: /curiosity/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.evaluate(
      (v) => (window as unknown as { __praha: Praha }).__praha.look(v!.x, v!.z, 220, 0, 45),
      vent,
    );
    // the find is read from the collection count, not the notice (a transient toast: on a slow CI
    // runner it can come and go between polls; CLAUDE.md testing notes)
    await expect.poll(count, { timeout: 90_000 }).toBe(before + 1);
    expect(await page.evaluate(() => (window as unknown as { __praha: Praha }).__praha.markers())).toBe(
      markersBefore + 1,
    );
    expect(await page.evaluate(() => localStorage.getItem('found.curiosities'))).toContain(
      'folimanka-painted-vent',
    );
    // open it from the collection (on a slow CI runner the notice may already have timed out)
    await collection.click();
    await page.locator('.collection-list').getByRole('button', { name: vent!.name.en }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toHaveText(vent!.name.en);
    await collection.click();
  });

  test('street art is found the same way and shows a placeholder card in the gallery', async () => {
    const page = s.page();
    type Praha = {
      place(id: string): Promise<{ x: number; z: number; name: { en: string } } | null>;
      look(x: number, z: number, d: number, h: number, p: number): void;
    };
    const wall = await page.evaluate(() =>
      (window as unknown as { __praha: Praha }).__praha.place('lennon-wall'),
    );
    expect(wall).not.toBeNull();
    await page.evaluate(
      (v) => (window as unknown as { __praha: Praha }).__praha.look(v!.x, v!.z, 220, 90, 45),
      wall,
    );
    // the find is read from the stored finds, not the notice (a transient toast: it came and went
    // between polls on CI, run 50913455647; CLAUDE.md testing notes)
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('found.streetArt') ?? ''), { timeout: 90_000 })
      .toContain('lennon-wall');
    const collection = page.getByRole('button', { name: /^Collection/ });
    await collection.click();
    await expect(page.getByRole('heading', { name: /Street-art gallery 1\/\d+/ })).toBeVisible();
    await page.locator('.collection-list').getByRole('button', { name: wall!.name.en }).click();
    const panel = page.getByRole('dialog');
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText(wall!.name.en);
    await panel.getByRole('button', { name: 'History and facts' }).click();
    await expect(panel.getByText('never the artwork itself')).toBeVisible();
    await collection.click();
  });

  test('a statue without a building of its own opens as a place', async () => {
    const page = s.page();
    await searchFor('Jan Hus Memorial', 'Jan Hus Memorial');
    const panel = page.getByRole('dialog');
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Jan Hus Memorial', {
      timeout: 30_000,
    });
    await expect(panel.getByRole('heading', { name: 'Building data' })).toHaveCount(0);
    await panel.getByRole('button', { name: 'History and facts' }).click();
    await expect(panel.getByRole('list', { name: 'Facts' })).toBeVisible();
  });

  test('"About the data" lists sources, record counts and the coordinate check, and closes on Escape', async () => {
    const page = s.page();
    await page.getByRole('button', { name: 'Data & licences' }).click();
    const dialog = page.getByRole('dialog', { name: 'About the data' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('© OpenStreetMap contributors (ODbL)')).toBeVisible();
    await expect(dialog.getByRole('row', { name: /curiosity/ })).toBeVisible();
    await expect(dialog.getByText(/Coordinate check: \d+ of \d+/)).toBeVisible();
    // tourism seasonality: 12 monthly bars, each readable on focus
    await expect(
      dialog.getByRole('list', { name: 'Tourism through the year' }).getByRole('listitem'),
    ).toHaveCount(12);
    // the dialog may re-render as the map updates: press until it closes, within a short time
    await expect(async () => {
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0, { timeout: 1000 });
    }).toPass({ timeout: 120_000 }); // (45 s were too few on a slow CI machine)
  });
});
