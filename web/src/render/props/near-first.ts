// The small things of the streets in two steps, so that the first visit does not grow with the city: the squares round
// the camera at once (pipeline pack/near.py), the files of the whole city when the city can be used already. What
// stands near is the same in both, so the change shows nowhere.
import { fetchJson } from '../../data/decode';
import type { DataIndex } from '../../data/catalog';
import { squareCorner } from '../../sim/region/squares';
import type { FurnitureFile } from './furniture';
import type { EntrancesFile } from './street-props';

/** As far as the lanterns are drawn, and a little (m). */
const REACH_M = 700;

export interface NearThings {
  furniture: FurnitureFile;
  entrances: EntrancesFile;
}

/** The squares that reach into REACH_M round (x, z). */
export function squaresNear(near: NonNullable<DataIndex['near']>, x: number, z: number): number[] {
  return near.squares.filter((q) => {
    const [x0, z0] = squareCorner(q);
    const dx = Math.max(x0 - x, 0, x - x0 - near.size);
    const dz = Math.max(z0 - z, 0, z - z0 - near.size);
    return dx * dx + dz * dz < REACH_M * REACH_M;
  });
}

/** What stands round (x, z); null: not cut, or not to be had (then the whole files come at once). */
export async function nearThings(
  base: string,
  near: DataIndex['near'],
  x: number,
  z: number,
): Promise<NearThings | null> {
  if (!near) return null;
  const out: NearThings = {
    furniture: { version: 1, fields: {}, benches: [], bins: [], lamps: [], play: [] },
    entrances: { version: 1, fields: [], entrances: [] },
  };
  try {
    const parts = await Promise.all(
      squaresNear(near, x, z).map((q) =>
        fetchJson<Partial<NearThings>>(base + near.path.replace('{q}', String(q))),
      ),
    );
    for (const p of parts) {
      for (const k of ['benches', 'bins', 'lamps', 'play'] as const)
        out.furniture[k]!.push(...(p.furniture?.[k] ?? []));
      out.entrances.entrances.push(...(p.entrances?.entrances ?? []));
    }
  } catch (err) {
    console.warn('things near by not loaded', err);
    return null;
  }
  return out;
}
