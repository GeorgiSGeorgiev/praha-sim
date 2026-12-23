// cycling.json (docs/schemas.md, pack/cycling.py): the walkways bicycles may ride, the streets with a
// cycle lane, the mapped stands, and the curated shares (data/curated/two_wheelers.yaml).

export const STAND = { bicycle: 0, shared: 1, motorcycle: 2 } as const;
/** Lane bits: beside the edge's right as written (link 2e), beside its left (link 2e + 1). */
export const LANE_FWD = 1;
export const LANE_BWD = 2;

/** One mapped stand: x, z, heading along it, kind (STAND), places, 1 if the number is an estimate. */
export type StandRow = [x: number, z: number, h: number, kind: number, capacity: number, estimate: number];

/** The shares the simulation uses (every one an estimate or a low-confidence count, `tw-sim-shares`). */
export interface TwoWheelerShares {
  /** Motorcycles and mopeds: share of motor traffic on a mean day; of these, mopeds. */
  motorcycle: number;
  moped: number;
  /** Bicycles and private e-scooters: share of the vehicles in a street in season; of these, scooters. */
  bicycle: number;
  escooter: number;
  /** ... times this on a street with a cycle lane. */
  laneFactor: number;
  /** Cyclists per metre of cycle path at the season's daily peak. */
  pathPerM: number;
  /** Month factors, January first (1 = the mean of the riding season / of the year). */
  bicycleMonth: number[];
  motorcycleMonth: number[];
  /** Hour weights of cycling, relative to the day's peak. */
  bicycleHour: number[];
  /** Share of the places at a stand taken in season. */
  standUse: number;
}

export const DEFAULT_SHARES: TwoWheelerShares = {
  motorcycle: 0.02,
  moped: 0.3,
  bicycle: 0.012,
  escooter: 0.15,
  laneFactor: 2,
  pathPerM: 0.006,
  bicycleMonth: [0.3, 0.3, 0.4, 0.8, 1, 1.1, 1.1, 1.1, 1, 0.8, 0.5, 0.3],
  motorcycleMonth: [0.25, 0.3, 0.6, 1.1, 1.5, 1.7, 1.7, 1.6, 1.4, 1, 0.5, 0.35],
  bicycleHour: [
    0.04, 0.02, 0.01, 0.01, 0.02, 0.08, 0.3, 0.85, 1, 0.6, 0.45, 0.45, 0.5, 0.55, 0.75, 0.9, 1, 0.95, 0.75,
    0.5, 0.35, 0.25, 0.15, 0.08,
  ],
  standUse: 0.45,
};

export interface CyclingData {
  /** Walkway edges (peds.bin) bicycles may ride. */
  paths: number[];
  /** Road edges (network.bin) with a cycle lane: [edge, LANE_* bits]. */
  lanes: [number, number][];
  parking: StandRow[];
  shares: TwoWheelerShares;
}

export function parseCycling(doc: unknown): CyclingData {
  const d = doc as Partial<CyclingData> & { version?: number };
  if (!d || d.version !== 1) throw new Error(`cycling.json: version ${d?.version}`);
  return {
    paths: d.paths ?? [],
    lanes: d.lanes ?? [],
    parking: d.parking ?? [],
    shares: { ...DEFAULT_SHARES, ...d.shares },
  };
}

export async function fetchCycling(url: string): Promise<CyclingData> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`cycling.json: HTTP ${r.status}`);
  return parseCycling(await r.json());
}

/** Cycling at month (1–12) and fractional hour relative to the season's daily peak. */
export function bicycleLevel(s: TwoWheelerShares, month: number, h: number): number {
  return (s.bicycleMonth[month - 1] ?? 1) * (s.bicycleHour[Math.floor(((h % 24) + 24) % 24) % 24] ?? 0);
}
