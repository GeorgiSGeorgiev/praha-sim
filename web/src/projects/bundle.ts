// One project = one bundle of changes to the city. The finished projects are laid over the editor's edits
// each time anew, so undoing one gives back exactly the document, and with it the city, from before.
import { emptyEdits, type WorldEdits } from '../edits/model';
import { houseTile, type NewHouse } from '../edits/houses';
import { lineTiles, RAIL_CLS, type LineEdit } from '../edits/lines';
import type { Project, ProjectUse } from './types';

/** Building use classes (pack/classes.py). */
const USE_CLASS: Record<ProjectUse, number> = {
  residential: 1,
  office: 2,
  retail: 2,
  hotel: 2,
  culture: 3,
  school: 3,
  transport: 5,
  mixed: 6,
};
const TRACK_W = 5.2;

/** Ground classes (pipeline landuse.py): a building site, and the paved ground round a finished house. */
const GROUND_SITE = 27;
const GROUND_DONE = 11;

/** How a project stands in the drawn city: not begun, being built (its site and shell), finished. */
export type Stage = 'today' | 'building' | 'finished';

export interface Bundle {
  houses: NewHouse[];
  /** [id, x, z] of the houses that go. */
  gone: [number, number, number][];
  lines: LineEdit[];
  ground: { ring: number[]; cls: number }[];
  clear: number[][];
}

const nothing = (): Bundle => ({ houses: [], gone: [], lines: [], ground: [], clear: [] });

/** What the project changes in the drawn city at a stage; nothing for one outside the area. */
export function bundleOf(p: Project, stage: Stage): Bundle {
  const out = nothing();
  if (p.area !== 'pilot' || stage === 'today') return out;
  const done = stage === 'finished';
  out.gone = p.gone;
  out.clear = p.buildings.filter((h) => !h.deck).map((h) => h.ring);
  // a site without houses (a track) is paved again as it was
  if (!done || p.buildings.length)
    out.ground = (p.site?.lots ?? []).map((ring) => ({ ring, cls: done ? GROUND_DONE : GROUND_SITE }));
  if (!done) return out;
  for (const { id, ring, yards, y, h, floors, f, use, top, deck } of p.buildings) {
    if (!h) continue; // an open deck (site-layer.ts draws it)
    out.houses.push({ upper: !!deck, id, ring, yards, y, h, floors, f, use: USE_CLASS[use] });
    if (top) out.houses.push({ ...top, upper: true, use: USE_CLASS[use] });
  }
  for (const l of p.lines)
    if (l.kind === 'track')
      out.lines.push({ op: 'add', kind: 'tram', cls: RAIL_CLS.tram, w: TRACK_W, pts: l.path });
  return out;
}

/** The edits with the bundles laid over them; `base` itself (not a copy) when they change nothing. */
export function withBundles(base: WorldEdits, bundles: readonly Bundle[]): WorldEdits {
  const some = bundles.filter((b) => Object.values(b).some((v: unknown[]) => v.length));
  if (!some.length) return base;
  const out: WorldEdits = { ...emptyEdits(), ...base, buildings: { ...base.buildings } };
  out.lines = [...base.lines, ...some.flatMap((b) => b.lines)];
  out.houses = some.flatMap((b) => b.houses);
  out.ground = some.flatMap((b) => b.ground);
  out.clear = some.flatMap((b) => b.clear);
  for (const b of some) for (const [id] of b.gone) out.buildings[String(id)] = { del: true };
  return out;
}

/** Tiles a bundle changes. */
export function bundleTiles(b: Bundle, size: number): [number, number][] {
  const out = new Map<string, [number, number]>();
  const add = (t: [number, number]): void => void out.set(`${t[0]},${t[1]}`, t);
  const at = (x: number, z: number): void => add([Math.floor(x / size), Math.floor(z / size)]);
  for (const h of b.houses) add(houseTile(h, size));
  // the ground and the trees under a house may belong to the next tile
  for (const r of [...b.ground.map((g) => g.ring), ...b.clear])
    for (let i = 0; i < r.length; i += 2) at(r[i]!, r[i + 1]!);
  for (const [, x, z] of b.gone) at(x, z);
  for (const l of b.lines) for (const t of lineTiles(l, size)) add(t);
  return [...out.values()];
}
