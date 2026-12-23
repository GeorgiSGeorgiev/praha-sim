// streetLife.json (docs/schemas.md, pack/street_life.py): where and when buskers may play, how many of
// the people out late have had a drink, and how thinly people without a home are spread. All shares are
// estimates (data/curated/street_people.yaml).

/** x, z, from hour, to hour, turn (1 odd hours, 0 even hours, -1 any), groups. */
export type BuskerPlace = [x: number, z: number, from: number, to: number, turn: number, groups: number];

export interface StreetLifeData {
  buskers: BuskerPlace[];
  /** People stopping at one busker at most. */
  audience: number;
  drunk: {
    /** By hour: the share of the people out near bars. */
    share: number[];
    /** ... times this in the nights after Friday and Saturday. */
    weekend: number;
    /** x, z, radius of the areas with many bars, and their factor. */
    areas: [x: number, z: number, r: number][];
    area: number;
  };
  /** People per metre of walkway, the same everywhere; at night in winter times winterNight. */
  homeless: { perM: number; winterNight: number };
}

export function parseStreetLife(doc: unknown): StreetLifeData {
  const d = doc as Partial<StreetLifeData> & { version?: number };
  if (!d || d.version !== 1) throw new Error(`streetLife.json: version ${d?.version}`);
  return {
    buskers: d.buskers ?? [],
    audience: d.audience ?? 0,
    drunk: { share: [], weekend: 1, areas: [], area: 1, ...d.drunk },
    homeless: { perM: 0, winterNight: 1, ...d.homeless },
  };
}

export async function fetchStreetLife(url: string): Promise<StreetLifeData> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`streetLife.json: HTTP ${r.status}`);
  return parseStreetLife(await r.json());
}
