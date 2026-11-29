// Device tiers (ARCHITECTURE §8). Rendering reads only these settings, never the tier name.

export type TierName = 'low' | 'medium' | 'high';

export interface Tier {
  name: TierName;
  maxPixelRatio: number;
  shadowMapSize: number; // 0 = no shadows
  shadowExtent: number; // metres around the view target covered by the shadow map
  lod0Distance: number; // metres; tiles nearer than this load LOD 0
  workers: number;
}

export const TIERS: Record<TierName, Omit<Tier, 'workers'>> = {
  low: { name: 'low', maxPixelRatio: 1, shadowMapSize: 0, shadowExtent: 0, lod0Distance: 900 },
  medium: { name: 'medium', maxPixelRatio: 1.5, shadowMapSize: 2048, shadowExtent: 700, lod0Distance: 1500 },
  high: { name: 'high', maxPixelRatio: 2, shadowMapSize: 4096, shadowExtent: 1100, lod0Distance: 2200 },
};

export function isTierName(s: string | null | undefined): s is TierName {
  return s === 'low' || s === 'medium' || s === 'high';
}

export function chooseTier(
  param: string | null,
  stored: string | null,
  cores: number,
  mobile: boolean,
): Tier {
  const name: TierName = isTierName(param)
    ? param
    : isTierName(stored)
      ? stored
      : mobile || cores <= 2
        ? 'low'
        : 'medium';
  return { ...TIERS[name], workers: Math.max(1, Math.min(3, cores - 1)) };
}
