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
  /** Since M6: emergency stations and the rules' numbers (empty in older files). */
  emergency: Emergency;
}

/** A fire station, ambulance base or hospital with an emergency department. */
export interface Station {
  id: string;
  type: 'fire_station' | 'volunteer_fire' | 'ambulance_base' | 'hospital_er';
  x: number;
  z: number;
  name: string;
  /** HZS station number. */
  no?: number;
  trauma?: boolean;
}

/** A metro station the flood threatens (flood_protection.yaml). */
export interface MetroGate {
  id: string;
  x: number;
  z: number;
  /** Czech name, with its lines: "Metro Florenc (trasy B, C)". */
  name: string;
  /** On the closing plan: shut before the water comes (else only when it floods). */
  closes: boolean;
}

export interface Emergency {
  stations: Station[];
  /** Since M6 Part 5: metro stations the flood closes. */
  metro?: MetroGate[];
  /** By rule id: its numbers as curated (a judged number is `{ value, estimate: true }`). */
  rules: Record<string, { rule: Record<string, unknown>; estimate: boolean }>;
}

/** A rule's number: plain, or `{ value }` (estimates); `fallback` when missing. */
export function ruleNumber(e: Emergency, rule: string, key: string, fallback: number): number {
  const v = e.rules[rule]?.rule[key];
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && typeof (v as { value?: unknown }).value === 'number')
    return (v as { value: number }).value;
  return fallback;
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
    emergency: {
      stations: d.emergency?.stations ?? [],
      rules: d.emergency?.rules ?? {},
      metro: d.emergency?.metro ?? [],
    },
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
