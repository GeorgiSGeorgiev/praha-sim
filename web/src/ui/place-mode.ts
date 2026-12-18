// Place mode of the Disasters drawer: a disaster kind is chosen, then placed by a click on the map
// (a building for a fire, a street for the others) or at the view centre (Enter). The commands are the
// worker's (sim/protocol.ts MainToSim), as the M6 events menu posted them.
import type { I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import type { IconName } from './icons';

export type PlaceKind = 'fire' | 'crash' | 'outage' | 'tramBreakdown' | 'waterMain';

export interface PlaceDef {
  icon: IconName;
  label: I18nKey;
  /** What to click, for the place bar ("a building", "a street"). */
  hint: I18nKey;
}

export const PLACE: Record<PlaceKind, PlaceDef> = {
  fire: { icon: 'fire', label: 'events.kind.fire', hint: 'place.hint.building' },
  crash: { icon: 'crash', label: 'disaster.crash', hint: 'place.hint.street' },
  outage: { icon: 'outage', label: 'events.kind.outage', hint: 'place.hint.anywhere' },
  tramBreakdown: { icon: 'tram', label: 'events.kind.tramBreakdown', hint: 'place.hint.tram' },
  waterMain: { icon: 'waterMain', label: 'events.kind.waterMain', hint: 'place.hint.street' },
};

/**
 * Starts `kind` at a scene point; `building` is the building id there (a fire burns that one, else the
 * one nearest the point).
 */
export function placeAt(app: AppHandle, kind: PlaceKind, x: number, z: number, building: number): void {
  const sim = app.agents.sim;
  if (kind === 'fire') sim.post(building >= 0 ? { t: 'fire', id: building } : { t: 'fire', x, z });
  else if (kind === 'crash') sim.post({ t: 'accident', x, z });
  else if (kind === 'outage') sim.post({ t: 'outage', x, z });
  else if (kind === 'tramBreakdown') sim.post({ t: 'tramBreakdown', x, z });
  else sim.post({ t: 'waterMain', x, z });
}

/** Places at the view centre: the building there for a fire, else the view target. */
export function placeAtCentre(app: AppHandle, kind: PlaceKind): void {
  const tg = app.target();
  const sel = kind === 'fire' ? app.interaction.pickCenter() : null;
  placeAt(app, kind, tg.x, tg.z, sel && sel.id >= 0 ? sel.id : -1);
}

/** Places under a client point (a click on the map); false when nothing is drawn there. */
export function placeAtClient(app: AppHandle, kind: PlaceKind, cx: number, cy: number): boolean {
  const p = app.interaction.pointAt(cx, cy);
  if (!p) return false;
  const sel = kind === 'fire' ? app.interaction.pickAt(cx, cy) : null;
  placeAt(app, kind, p.x, p.z, sel && sel.id >= 0 ? sel.id : -1);
  return true;
}
