// Flies to the home of a person and selects it once its tile is there.
import type { AppHandle } from '../render/app';
import type { Person } from '../sim/mood/people';

const TRY_MS = 400;
const GIVE_UP_MS = 60_000;

export function showHome(app: AppHandle, p: Person): void {
  const s = app.state();
  app.look(p.homeX, p.homeZ, 260, s.heading, Math.max(s.pitch, 40), true);
  const before = app.interaction.selected();
  const t0 = performance.now();
  const go = (): void => {
    if (app.interaction.selected() !== before) return; // something else was picked meanwhile
    const sel = app.interaction.find(p.home);
    if (sel) app.interaction.select(sel);
    else if (performance.now() - t0 < GIVE_UP_MS) window.setTimeout(go, TRY_MS);
  };
  window.setTimeout(go, TRY_MS);
}
