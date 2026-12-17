// logistics.json (docs/schemas.md): the curated M5 logistics facts for the worker: hourly delivery
// profiles, the vehicle mix, depots and police stations (scene metres), enforcement rates. Every block
// carries its `estimate` flag (the UI marks estimates).

export interface Profile {
  /** 24 hourly shares, hour 0 = 00:00–00:59, summing to 1; null: event-driven (winter maintenance). */
  share: number[] | null;
  days: string[];
  /** Yearly season ["MM-DD", "MM-DD"], may wrap over the new year. */
  season?: [string, string];
  estimate: boolean;
}

export interface Site {
  id: string;
  type: string;
  x: number;
  z: number;
  name: string;
}

export interface LogisticsData {
  version: number;
  profiles: Record<string, Profile>;
  mix: { values: Record<string, number>; estimate: boolean } | null;
  sites: Site[];
  rates: Record<string, { value: number; unit: string; estimate: boolean }>;
  probabilities: { values: Record<string, number>; estimate: boolean } | null;
}

export function parseLogistics(doc: unknown): LogisticsData {
  const d = doc as LogisticsData;
  if (!d || d.version !== 1)
    throw new Error(`logistics.json: version ${(d as { version?: unknown })?.version}`);
  return {
    version: 1,
    profiles: d.profiles ?? {},
    mix: d.mix ?? null,
    sites: d.sites ?? [],
    rates: d.rates ?? {},
    probabilities: d.probabilities ?? null,
  };
}

export async function fetchLogistics(url: string): Promise<LogisticsData> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`logistics.json: HTTP ${r.status}`);
  return parseLogistics(await r.json());
}

/** A profile's share at fractional hour h relative to its daily mean (1 = average; 0 when missing). */
export function hourFactor(p: Profile | undefined, h: number): number {
  if (!p?.share) return p ? 0 : 1;
  const i = Math.floor(((h % 24) + 24) % 24) % 24;
  return p.share[i]! * 24;
}
