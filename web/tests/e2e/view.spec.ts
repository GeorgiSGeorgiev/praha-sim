import { expect, test } from '@playwright/test';
import type { AppHandle } from '../../src/render/app-handle';
import { praha, sharedPage, type Praha } from './shared';

/** The app itself is on window.__praha with ?debug=1 only. */
type PrahaApp = {
  app: AppHandle;
  idle(): boolean;
  setTimeOfDay(h: number): void;
  look(x: number, z: number, d: number, h: number, p: number): void;
};

type TreeApp = {
  app: AppHandle;
  look(x: number, z: number, d: number, h: number, p: number): void;
  eye(x: number, z: number, eyeH: number, h: number, p: number): void;
  lodAt(x: number, z: number): number;
  treeLevels(): { trees: [number, number, number][]; changes: number };
};

test.describe('view', () => {
  const s = sharedPage('?pause=1&weather=clear&tier=low&t=12:00&season=summer&debug=1');

  test('the population lens toggles and shows its legend', async () => {
    const page = s.page();
    // the lenses open in the drawer from the left rail
    const rail = page.getByRole('button', { name: 'Lenses' });
    await rail.click();
    await page.getByRole('radio', { name: 'Population' }).check();
    await expect(page.getByTestId('legend')).toBeVisible();
    expect(await (await praha(page)).evaluate((p) => p.lens())).toBe('population');
    expect(page.url()).toContain('lens=population');
    await page.getByRole('radio', { name: 'Normal' }).check();
    await expect(page.getByTestId('legend')).toBeHidden();
    await rail.click();
    await expect(page.locator('#drawer')).toHaveCount(0);
  });

  test('the season picker moves the date and the sun', async () => {
    const page = s.page();
    // the season and the sun are in the clock's popover on the top bar
    const clock = page.getByRole('button', { name: /^Time and season/ });
    await clock.click();
    const season = page.getByRole('combobox', { name: 'Season' });
    await expect(season).toHaveValue('summer');
    await expect(page.locator('.time')).toContainText('Jul');
    await season.selectOption('winter');
    await expect(page.locator('.time')).toContainText('Jan', { timeout: 30_000 });
    await expect(page.locator('.time input[type=date]')).toHaveValue(/-01-/);
    // the January noon sun in Prague stays below 20°
    await expect(page.locator('.time')).toContainText(/altitude 1\d\.\d°/, { timeout: 30_000 });
    await clock.click();
  });

  test('the weather picker wets the streets and dries them again (M7)', async () => {
    const page = s.page();
    const clock = page.getByRole('button', { name: /^Time and season/ });
    await clock.click();
    const weather = page.getByRole('combobox', { name: 'Weather' });
    const line = page.locator('.time');
    await expect(weather).toHaveValue('clear');
    await weather.selectOption('rain');
    await expect(line).toContainText('wet streets', { timeout: 150_000 });
    // a kind the month does not have cannot be chosen (the test before set the date to winter)
    await expect(weather.locator('option[value="heat"]')).toBeDisabled();
    await weather.selectOption('clear');
    await expect(line).not.toContainText('wet streets', { timeout: 150_000 });
    await clock.click();
  });

  test('a flyover hides everything but the city, and a key ends it with the season as it was (M9)', async () => {
    const page = s.page();
    const month = () =>
      page.evaluate(() =>
        new Date((window as unknown as { __praha: PrahaApp }).__praha.app.clock.time).getUTCMonth(),
      );
    const before = await month();
    await page.evaluate(() => (window as unknown as { __praha: PrahaApp }).__praha.app.flyover.start('year'));
    await expect(page.locator('html')).toHaveAttribute('data-flying', '', { timeout: 60_000 });
    // (it fades out, and a CI machine draws a picture every six seconds)
    await expect(page.getByRole('button', { name: /^Disasters/ })).toBeHidden({ timeout: 90_000 });
    await page.waitForTimeout(3000);
    await page.keyboard.press('x');
    await expect(page.locator('html')).not.toHaveAttribute('data-flying', '', { timeout: 60_000 });
    await expect.poll(month, { timeout: 60_000 }).toBe(before);
  });

  // last in this file: it moves the camera away from the start view
  test('search moves the view to a street', async () => {
    const page = s.page();
    const before = await (await praha(page)).evaluate((p) => p.state());
    // the shared page may still have focus in a control from the previous test (e.g. the season picker)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('/');
    await page.keyboard.type('Nerudova');
    // (the list of streets loads first: over 5 s on the slow CI server, 2026-12-28)
    await expect(page.getByRole('option').first()).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('Enter');
    // the fly-to is wall-clock timed (1.4 s, instant with reduced motion): wait until it has landed
    // (its first frames load the new place: up to a minute on SwiftShader CI)
    await page.waitForFunction(
      (b) => {
        const p = (window as unknown as { __praha: Praha }).__praha;
        const st = p.state();
        return !p.flying() && Math.hypot(st.x - b.x, st.z - b.z) > 200;
      },
      before,
      { timeout: 180_000 },
    );
  });

  test('windows keep their light while the camera moves (user 2026-12-25)', async () => {
    // A turn of 1/50 px in all cannot be seen: what changes all the same is flicker. Before the fix each
    // window rolled its light anew (tests/visual/window-flicker.mjs measures it in full, on the real GPU).
    const page = s.page();
    await page.setViewportSize({ width: 480, height: 270 });
    await page.evaluate(() => {
      const p = (window as unknown as { __praha: PrahaApp }).__praha;
      p.setTimeOfDay(22);
      p.look(482, 727, 150, 135, 22);
    });
    await page.waitForTimeout(1000);
    await page.waitForFunction(() => (window as unknown as { __praha: PrahaApp }).__praha.idle(), null, {
      timeout: 120_000,
    });
    await page.waitForTimeout(2000);
    const r = await page.evaluate(async () => {
      const { app } = (window as unknown as { __praha: PrahaApp }).__praha;
      const cam = app.rig.camera;
      const gl = app.renderer.getContext();
      let next: ((l: Uint8Array) => void) | null = null;
      app.onFrame(() => {
        if (!next) return;
        const b = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, b);
        const f = next;
        next = null;
        f(b);
      });
      const q0 = cam.quaternion.clone();
      const px = (2 * Math.tan((cam.fov * Math.PI) / 360)) / 270;
      (app.rig as unknown as { eyeMode: boolean }).eyeMode = true;
      const at = (turn: number) => {
        cam.quaternion.copy(q0);
        cam.rotateY(-turn * px);
        return new Promise<Uint8Array>((f) => (next = f));
      };
      // There and back: a pixel counts when it changes with the turn and is the same again after it, so
      // whatever is still settling (a tile fading in on a slow machine) does not.
      const counts: number[] = [];
      await at(0);
      let a = await at(0);
      for (let i = 0; i < 4; i++) {
        const b = await at(0.02);
        const c = await at(0);
        let n = 0;
        for (let k = 1; k < a.length; k += 4)
          if (Math.abs(a[k]! - b[k]!) > 12 && Math.abs(a[k]! - c[k]!) <= 4) n++;
        counts.push(Math.round((n / (a.length / 4)) * 1e6));
        a = c;
      }
      (app.rig as unknown as { eyeMode: boolean }).eyeMode = false;
      return counts;
    });
    console.log(`window flicker, pixels per million: ${r.join(', ')}`);
    expect(Math.min(...r)).toBeLessThan(9000);
  });

  test('trees keep their shape when the view turns, moves a little or zooms fast (user 2026-12-30)', async () => {
    const page = s.page();
    // Stromovka, a path through old trees
    await page.evaluate(() =>
      (window as unknown as { __praha: TreeApp }).__praha.look(-300, -2350, 120, 20, 30),
    );
    await page.waitForFunction(
      () => {
        const p = (window as unknown as { __praha: TreeApp }).__praha;
        return p.lodAt(-300, -2350) === 0 && p.treeLevels().trees.length > 300;
      },
      null,
      { timeout: 120_000 },
    );
    const got = await page.evaluate(async () => {
      const p = (window as unknown as { __praha: TreeApp }).__praha;
      p.app.scene.visible = false; // (this is about how detailed they are; drawing hundreds of pictures on the CPU takes minutes)
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      /** Level of each tree so near the middle of the view (3: a card, not in the list). */
      const read = (within: number) =>
        new Map(
          p.treeLevels().trees.filter(([x, z]) => Math.hypot(x + 300, z + 2350) < within).map(([x, z, l]) => [`${x},${z}`, l]), // prettier-ignore
        );
      /** Until every change is over (in the time of the trees: a picture counts for a quarter of a second at most). */
      const calm = async () => {
        let [quiet, was, at] = [0, -1, performance.now()];
        for (let f = 0; f < 400 && quiet < 3.5; f++) {
          await frame();
          const { changes, trees } = p.treeLevels();
          const t = performance.now();
          quiet =
            changes !== was || trees.some((q) => q[2] % 1) ? 0 : quiet + Math.min(0.25, (t - at) / 1000);
          [was, at] = [changes, t];
        }
      };
      /** Pictures at these views: how often the tree that changed most turned back or began again. */
      const follow = async (views: [number, number][]) => {
        const PASSED = 50; // m; (a zoom from 60 m out goes past the trees that stand further off)
        const seen = new Map<string, { level: number; way: number; turns: number }>();
        for (const [k, l] of read(PASSED)) seen.set(k, { level: l, way: 0, turns: 0 });
        for (const [d, h] of views) {
          p.look(-300, -2350, d, h, 30);
          await frame();
          const now = read(PASSED);
          for (const k of now.keys()) if (!seen.has(k)) seen.set(k, { level: 3, way: 0, turns: 0 });
          for (const [k, t] of seen) {
            const way = Math.sign((now.get(k) ?? 3) - t.level);
            if (way && t.way && way !== t.way) t.turns++;
            if (way) t.way = way;
            t.level = now.get(k) ?? 3;
          }
        }
        return Math.max(...[...seen.values()].map((t) => t.turns));
      };

      // on the spot, all the way round
      p.eye(-300, -2350, 12, 0, 5);
      await calm();
      const [first, before] = [read(300), p.treeLevels().changes];
      for (let h = 0; h <= 360; h += 20) {
        p.eye(-300, -2350, 12, h, 5);
        await frame();
      }
      const turned = p.treeLevels().changes - before;
      const same = [...read(300)].every(([k, l]) => first.get(k) === l) && read(300).size === first.size;

      // some metres to and fro
      p.look(-300, -2350, 120, 20, 30);
      await calm();
      const sway = await follow(Array.from({ length: 20 }, (_, i) => [i % 2 ? 117 : 123, 20]));

      // as fast as can be from near to far and back
      const ways = Array.from({ length: 8 }, (_, i): [number, number] => [60 * (700 / 60) ** (i / 7), 20]);
      const zoom = [];
      for (const way of [ways, [...ways].reverse()]) {
        p.look(-300, -2350, ...way[0]!, 30);
        await calm();
        zoom.push(await follow(way));
      }
      // what is near is there in full a moment after the zoom ends, and stays so
      await calm();
      const still = p.treeLevels().changes;
      for (let i = 0; i < 10; i++) await frame();
      p.app.scene.visible = true;
      return { trees: first.size, turned, same, sway, zoom, after: p.treeLevels().changes - still };
    });
    expect(got.trees).toBeGreaterThan(100);
    expect(got).toMatchObject({ turned: 0, same: true, sway: 0, zoom: [0, 0], after: 0 });
  });

  test('the river at night is dark blue, not red', async () => {
    test.setTimeout(150_000);
    const page = s.page();
    // steeply down on the open river between Kampa and the National Theatre, late in a winter evening
    await page.evaluate(() => {
      const p = (window as unknown as { __praha: PrahaApp }).__praha;
      p.app.setSeason('winter');
      p.app.setTimeOfDay(21);
      p.app.look(-700, 480, 60, 90, 25, false);
    });
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __praha: PrahaApp }).__praha.idle()), {
        timeout: 120_000,
      })
      .toBe(true);
    const [red, blue] = await page.evaluate(() => {
      const { app } = (window as unknown as { __praha: PrahaApp }).__praha;
      const gl = app.renderer.getContext();
      return new Promise<[number, number]>((done) => {
        let read = false;
        app.onFrame(() => {
          if (read) return;
          read = true;
          const [w, h] = [40, 40];
          const b = new Uint8Array(w * h * 4);
          const at = [gl.drawingBufferWidth / 2 - w / 2, gl.drawingBufferHeight / 2 - h / 2].map(Math.round);
          gl.readPixels(at[0]!, at[1]!, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
          let [r, bl] = [0, 0];
          for (let k = 0; k < b.length; k += 4) [r, bl] = [r + b[k]!, bl + b[k + 2]!];
          done([r / (w * h), bl / (w * h)]);
        });
      });
    });
    console.log(`river at night: red ${red.toFixed(1)}, blue ${blue.toFixed(1)}`);
    expect(blue).toBeGreaterThan(8);
    expect(blue).toBeGreaterThan(red);
  });
});
