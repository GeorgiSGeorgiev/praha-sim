// What a fence, a wall or a paved surface of a garden is made of. The numbers are those of the pipeline
// (gardens/fences.py STYLES, gardens/surfaces.py KINDS).
export const FENCE = {
  mesh: 0,
  plank: 1,
  bars: 2,
  wall: 3,
  stone: 4,
  hedge: 5,
  pillarPlank: 6,
  pillarBars: 7,
  panel: 8,
  rail: 9,
  pillarSheet: 10,
} as const;
/** Added to a style: a gate for cars, a wicket for people. */
export const GATE = 32;
export const WICKET = 64;

export interface FenceLook {
  /** Thickness of the body (m). */
  thick: number;
  /** One sees through it: drawn after the solid things, blended, so that thin wire never sparkles. */
  open: boolean;
  /** A masonry foot: its height and thickness. */
  foot?: readonly [number, number];
  /** Posts or pillars at every piece's end: width, height over the body. */
  post?: readonly [number, number];
  /** Metres between posts. */
  step: number;
  /** Goes down a slope in steps, each piece level. */
  stepped: boolean;
}

export const FENCES: readonly FenceLook[] = [
  { thick: 0.02, open: true, post: [0.06, 0.04], step: 2.5, stepped: false },
  { thick: 0.04, open: false, post: [0.09, -0.04], step: 2.4, stepped: false },
  { thick: 0.03, open: true, foot: [0.28, 0.24], post: [0.08, 0.03], step: 2.4, stepped: false },
  { thick: 0.28, open: false, step: 3, stepped: true },
  { thick: 0.42, open: false, step: 3, stepped: false },
  { thick: 0.85, open: false, step: 1.6, stepped: false },
  { thick: 0.05, open: false, foot: [0.42, 0.3], post: [0.38, 0.12], step: 2.9, stepped: true },
  { thick: 0.03, open: true, foot: [0.45, 0.3], post: [0.38, 0.12], step: 2.9, stepped: true },
  { thick: 0.06, open: false, post: [0.14, 0.03], step: 2.1, stepped: true },
  { thick: 0.04, open: true, post: [0.05, 0], step: 1.8, stepped: false },
  { thick: 0.05, open: false, foot: [0.62, 0.42], post: [0.52, 0.3], step: 3.1, stepped: true },
];

export const AREA = {
  slabs: 0,
  gravel: 1,
  concrete: 2,
  asphalt: 3,
  terrace: 4,
  steps: 5,
  pool: 6,
  shed: 7,
  bed: 8,
  cobbles: 9,
  clay: 10,
  mark: 11,
  pavement: 12,
  roadway: 13,
  kerb: 14,
  lane: 15,
} as const;

/** A square's file (pipeline gardens/cells.py): centimetres from its corner, each point a step from the last. */
export interface GardenSquare {
  version: number;
  x: number;
  z: number;
  /** style, height, tone, real, then the points. */
  runs: number[][];
  /** kind, height, tone, real, rings. */
  areas: [number, number, number, number, number[][]][];
  /** kind, x, z, degrees, variant, real. */
  things: number[][];
}

/** Steps in centimetres as points in metres (scene). */
export function points(steps: readonly number[], from: number, x0: number, z0: number): number[] {
  const out: number[] = [];
  let [x, z] = [0, 0];
  for (let k = from; k + 1 < steps.length; k += 2) {
    x += steps[k]!;
    z += steps[k + 1]!;
    out.push(x0 + x / 100, z0 + z / 100);
  }
  return out;
}
