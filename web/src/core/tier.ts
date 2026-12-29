// Device tiers (ARCHITECTURE §8). Rendering reads only these settings, never the tier name.

export type TierName = 'low' | 'medium' | 'high';

export interface Tier {
  name: TierName;
  maxPixelRatio: number;
  shadowMapSize: number; // 0 = no shadows
  shadowExtent: number; // metres around the view target covered by the shadow map
  lod0Distance: number; // metres; tiles nearer than this load LOD 0
  /** ... and nearer than this LOD 1; beyond, a house's roof is a pixel or two high and no tree is drawn (LOD 2). */
  lod1Distance: number;
  /**
   * LOD0 kit radii in metres (3D) from the camera, per band: [far (cornices, dormers, chimneys, shop
   * fascias), mid (balconies, loggias), near (sills, hoods, pilasters)]; 0 turns a band off.
   */
  kitRadius: [number, number, number];
  /** Tree draw distance in metres; crowns dissolve over its outer 30 %. */
  treeRadius: number;
  /** Agents (vehicles, people) dissolve out towards this camera distance (m); the sim window follows it. */
  agentDistance: number;
  /** Agent models nearer than this, point sprites beyond (same ids, cross-faded). */
  agentModelDistance: number;
  /** Vehicles have their own shapes nearer than this, simple boxes beyond (m). */
  vehicleModelDistance: number;
  /** The simulation takes in more of the city than it needs in quiet moments (render/agents/region.ts): needs memory. */
  cityAhead: boolean;
  /** Micro-simulated vehicles and pedestrians (ARCHITECTURE §8). */
  agentBudget: { vehicles: number; peds: number; parked: number };
  antialias: boolean;
  workers: number;
}

export const TIERS: Record<TierName, Omit<Tier, 'workers'>> = {
  low: {
    name: 'low',
    agentDistance: 600,
    agentModelDistance: 200,
    vehicleModelDistance: 220,
    cityAhead: false,
    agentBudget: { vehicles: 1500, peds: 1000, parked: 1500 },
    maxPixelRatio: 1,
    shadowMapSize: 0,
    shadowExtent: 0,
    lod0Distance: 700,
    lod1Distance: 2200,
    kitRadius: [260, 130, 0],
    treeRadius: 1500,
    antialias: false,
  },
  medium: {
    name: 'medium',
    agentDistance: 1000,
    agentModelDistance: 320,
    vehicleModelDistance: 400,
    cityAhead: true,
    agentBudget: { vehicles: 4000, peds: 3000, parked: 4000 },
    maxPixelRatio: 1.5,
    shadowMapSize: 2048,
    shadowExtent: 600,
    lod0Distance: 1000,
    lod1Distance: 2600,
    kitRadius: [500, 280, 140],
    treeRadius: 2500,
    antialias: false,
  },
  high: {
    name: 'high',
    agentDistance: 1600,
    agentModelDistance: 500,
    vehicleModelDistance: 800,
    cityAhead: true,
    agentBudget: { vehicles: 12000, peds: 8000, parked: 8000 },
    maxPixelRatio: 2,
    shadowMapSize: 4096,
    shadowExtent: 1000,
    lod0Distance: 1600,
    lod1Distance: 5000,
    kitRadius: [800, 450, 250],
    treeRadius: 4000,
    antialias: true,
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
  return {
    ...TIERS[name],
    agentBudget: { ...TIERS[name].agentBudget },
    workers: Math.max(1, Math.min(3, cores - 1)),
  };
}
