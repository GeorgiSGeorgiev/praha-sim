// Device tiers (ARCHITECTURE §8). Rendering reads only these settings, never the tier name.

export type TierName = 'low' | 'medium' | 'high';

export interface Tier {
  name: TierName;
  maxPixelRatio: number;
  shadowMapSize: number; // 0 = no shadows
  shadowExtent: number; // metres around the view target covered by the shadow map
  lod0Distance: number; // metres; tiles nearer than this load LOD 0
  /**
   * LOD0 kit radii in metres (3D) from the camera, per band: [far (cornices, dormers, chimneys, shop
   * fascias), mid (balconies, loggias), near (sills, hoods, pilasters)]; 0 turns a band off.
   */
  kitRadius: [number, number, number];
  /** Tree draw distance in metres; crowns dissolve over its outer 30 %. */
  treeRadius: number;
  antialias: boolean;
  physicalSky: boolean; // three's scattering Sky shader (~3 ms/frame on integrated GPUs)
  workers: number;
}

export const TIERS: Record<TierName, Omit<Tier, 'workers'>> = {
  low: {
    name: 'low',
    maxPixelRatio: 1,
    shadowMapSize: 0,
    shadowExtent: 0,
    lod0Distance: 700,
    kitRadius: [260, 130, 0],
    treeRadius: 1500,
    antialias: false,
    physicalSky: false,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1.5,
    shadowMapSize: 2048,
    shadowExtent: 600,
    lod0Distance: 1000,
    kitRadius: [500, 280, 140],
    treeRadius: 2500,
    antialias: false,
    physicalSky: false,
  },
  high: {
    name: 'high',
    maxPixelRatio: 2,
    shadowMapSize: 4096,
    shadowExtent: 1000,
    lod0Distance: 1600,
    kitRadius: [800, 450, 250],
    treeRadius: 4000,
    antialias: true,
    physicalSky: true,
  },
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
