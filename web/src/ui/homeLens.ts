// Fills the views that colour every house (render/home-lens.ts) from the simulation while one is on, and
// again every few seconds: happiness moves, a line is cut, a project brings a stop.
import { useEffect } from 'preact/hooks';
import type { AppHandle } from '../render/app';
import { HOME_SHADE, shadeOf, type HomeView } from '../render/home-lens';

const EVERY_MS = 2000;

export async function fillHomes(app: AppHandle, view: HomeView): Promise<boolean> {
  const got = (await app.agents.sim.query(`mood:view:${view}`)) as {
    id: Uint32Array;
    value: Float32Array;
  } | null;
  if (!got) return false;
  let changed = false;
  for (let i = 0; i < got.id.length; i++) {
    const s = shadeOf(view, got.value[i]!);
    if (HOME_SHADE.get(got.id[i]!) === s) continue;
    HOME_SHADE.set(got.id[i]!, s);
    changed = true;
  }
  return changed;
}

export function useHomeLens(app: AppHandle | null, view: HomeView | undefined): void {
  useEffect(() => {
    if (!app || !view) return;
    let live = true;
    HOME_SHADE.clear();
    const fill = (): void =>
      void fillHomes(app, view).then((changed) => live && changed && app.interaction.refreshLens());
    fill();
    const id = window.setInterval(fill, EVERY_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [app, view]);
}
