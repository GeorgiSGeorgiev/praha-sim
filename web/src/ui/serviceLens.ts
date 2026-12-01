// Fills the services lens (render/service-lens.ts) for the loaded tiles: each tile's attribute file
// lists the OSM places in its buildings; curated places add their buildings. Runs only while the
// lens is on, once per tile.
import type { Catalog } from '../data/catalog';
import type { Content } from '../data/content';
import type { AppHandle } from '../render/app';
import { groupOfCategories, groupOfPlace, SERVICE_GROUP } from '../render/service-lens';

const filled = new Set<string>();
let curatedDone = false;

function setGroup(id: number, g: number): void {
  const cur = SERVICE_GROUP.get(id);
  if (g && (!cur || g < cur)) SERVICE_GROUP.set(id, g);
}

/** Load the groups of tiles not seen yet; true when anything was added. */
export async function fillServiceGroups(
  catalog: Catalog,
  app: AppHandle,
  content: Content | null,
): Promise<boolean> {
  let added = false;
  if (content && !curatedDone) {
    curatedDone = true;
    for (const r of content.file.records) {
      if (r.type !== 'place') continue;
      const g = groupOfPlace(r.kind, r.subtype);
      for (const b of r.buildings) setGroup(b, g);
      added ||= g > 0 && r.buildings.length > 0;
    }
  }
  const todo = app.tiles.views().filter((v) => !filled.has(`${v.tx}_${v.tz}`));
  await Promise.all(
    todo.map(async (v) => {
      filled.add(`${v.tx}_${v.tz}`);
      const attrs = await catalog.tileAttrs(v.tx, v.tz);
      for (const [id, rec] of attrs) {
        const pois = rec.pois as [string | null, number, unknown][] | undefined;
        if (!pois?.length) continue;
        const g = groupOfCategories(pois.map((p) => p[1]));
        if (g) {
          setGroup(id, g);
          added = true;
        }
      }
    }),
  );
  return added;
}
