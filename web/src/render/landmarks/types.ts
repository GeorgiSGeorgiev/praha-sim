// landmarks.json (pipeline pack/landmarks.py, docs/schemas.md "Landmarks"): sourced dimensions of
// the recognisable landmarks, turned into our own parametric models by render/landmarks/.

import type { Tier } from './generators/tiers';
import type { FacadeFigure } from './generators/adorn';

/** One piece of a composed memorial (curated `pieces`; generators/figures.ts). Places are metres across
 * the front (u) and towards it (v), `y` above the monument's ground, `turn` degrees. */
export interface MonumentPiece {
  kind: string;
  u?: number;
  v?: number;
  y?: number;
  w?: number;
  d?: number;
  h?: number;
  turn?: number;
  n?: number;
  tread?: number;
  round?: boolean;
  train?: number;
  lean?: number;
  /** stone (default) | bronze | trim. */
  of?: string;
}

/** A model part. Heights (bodyTop, roofTop …) are metres above the landmark's ground; y0 is absolute.
 * `type` names the generator (render/landmarks/generators/; docs/landmark-models.md); older files
 * without it are towers. Placed parts carry x, z, plan, w, d, az; facades carry their wall line. */
/** A tank of a technical works; heights over `y` (m), `foot` the lowest ground at its wall. */
export interface WorksTank {
  at: [number, number];
  r: number;
  y: number;
  foot: number;
  eave: number;
  top: number;
  roof: string;
  wall: string;
  cap?: string;
  /** Upright ribs on the wall; metres of legs under a silo; [from, to, colour] of a painted band. */
  ribs?: number;
  legs?: number;
  band?: [number, number, string];
  /** Compass bearing of the ladder; colour of the upper railing. */
  ladder?: number;
  rail?: string;
}

/** A round settling basin: open water, or the dry `floor` of a drained one; bearing of its bridge. */
export interface WorksBasin {
  at: [number, number];
  r: number;
  y: number;
  water?: string;
  floor?: string;
  bridge?: number;
}

/** Technical works (pipeline landmarks/works.py): absolute heights, points [x, z] or [x, z, y]. */
export interface Works {
  tanks?: WorksTank[];
  walks?: { from: [number, number, number]; to: [number, number, number]; w?: number }[];
  pipes?: {
    line: number[][];
    d: number;
    n?: number;
    gap?: number;
    colour?: string;
    /** Supports: [x, z, ground, pipe, bearing]. */
    posts: [number, number, number, number, number][];
  }[];
  boxes?: { at: [number, number]; w: number; d: number; az: number; h: number; y: number; wall: string; roof?: string }[]; // prettier-ignore
  basins?: WorksBasin[];
  /** Side trusses of a bridge: ends at deck height, width between them, height in the middle and at the ends. */
  trusses?: { from: [number, number, number]; to: [number, number, number]; w: number; h: number; end?: number; colour?: string }[]; // prettier-ignore
  lanes?: { at: [number, number]; w: number; d: number; az: number; nu: number; nv: number; y: number; water?: string; slabs?: number }[]; // prettier-ignore
  containers?: { at: [number, number]; az: number; colour: string; y: number; open?: number; l?: number }[];
  trucks?: { at: [number, number]; az: number; colour: string; y: number }[];
  cranes?: { at: [number, number]; y: number; elbow: [number, number, number]; tip: [number, number, number]; colour: string }[]; // prettier-ignore
  lamps?: { at: [number, number]; y: number; h?: number }[];
  fences?: { line: number[][]; h?: number }[];
}

export interface LandmarkPart {
  /** Technical works: tanks, pipes, basins … */
  works?: Works;
  type?: string;
  name?: string;
  /** Part colours overriding the landmark's. */
  colours?: { wall?: string; roof?: string; trim?: string; ribs?: string };
  /** Its own materials where they differ from the record's (a stone tower on a plastered house). */
  materials?: Record<string, string>;
  /** Opening style of a tower (gate, church, plain, none). */
  openings?: string;
  x: number;
  z: number;
  /** Absolute elevation where the part starts: the ground, or the eave of the building it rises out of. */
  y0: number;
  /** Clip radius when the part rises out of a building. */
  r?: number;
  plan: string;
  w: number;
  d: number;
  /** Compass bearing (degrees) of the plan's front. */
  az: number;
  roof: string;
  bodyTop?: number;
  roofTop?: number;
  lanternTop?: number;
  gallery?: number;
  waist?: number;
  turrets?: number;
  turretTop?: number;
  passage?: [number, number];
  platforms?: [number, number][];
  tubes?: Record<string, number | string>[];
  pods?: Record<string, number | string>[];
  /** Other numbers of the record, by their curated key (top_width_m …). */
  extra?: Record<string, number>;
  fromGround?: boolean;
  /** Role of the part in a special generator (tube, pods, antenna, base, fred, ginger, medusa). */
  role?: string;
  /** Height above ground where a part set on the structure starts (an oriel, a dome). */
  bottom?: number;
  /** Lattice taper: [height above ground, width across flats]. */
  profile?: [number, number][];
  turretBottom?: number;
  /** A memorial composed of pieces. */
  pieces?: MonumentPiece[];
  /** Parts of a `body` in colours of their own. */
  areas?: { roofTris: number[][]; walls: number[][]; colours: Record<string, string> }[];
  /** The archway of `passage` is round, not pointed. */
  passageRound?: boolean;
  /** Height of the merlons round the top (m). */
  battlements?: number;
  /** `onion`: small copper turrets with a bulb. */
  turretCap?: string;
  turretD?: number;
  /** [count, base, top, diameter] of small spires round the foot of the spire. */
  spirelets?: [number, number | null, number, number];
  /** Stages above the body: [sides, width across, from, to] (m above ground); the last carries the roof. */
  stages?: [number, number, number, number][];
  /** Sides of a round tower or drum (default 20) and oval windows round its dome. */
  sides?: number;
  lucarnes?: number;
  /** Drum under a dome: [sides, width across]. */
  drum?: [number, number];
  // hall
  /** Apse at the back: [diameter, top (m above ground) or null]. */
  apse?: [number, number | null];
  /** Window rows: [rows, per long side, shape]. */
  windows?: [number, number, string];
  // facade: the wall line (snapped to the building, 0.15 m proud) and its outward normal
  x0?: number;
  z0?: number;
  x1?: number;
  z1?: number;
  nx?: number;
  nz?: number;
  base?: number;
  eave?: number;
  storeys?: number;
  bays?: number;
  ground?: string;
  window?: string;
  order?: { kind?: string; style?: string; count?: number; from?: number; to?: number };
  attic?: { h?: number; balustrade?: boolean; statues?: number; pedestals?: number };
  /** Sculpture and small ornament on a facade (generators/adorn.ts). */
  figures?: FacadeFigure[];
  /** A row of `dormers`: how many between the ends of its line, what kind, width, height and depth (m). */
  count?: number;
  dw?: number;
  dh?: number;
  dd?: number;
  risalit?: { at?: string; w?: number; protrude?: number; top?: number };
  pediment?: { w?: number; h?: number; shape?: string };
  /** `ribs`: upright strips with sunk panels between them (Gothic brick gables); `wall`: its own colour. */
  gable?: {
    shape?: string;
    w?: number;
    h?: number;
    steps?: number;
    ribs?: number;
    wall?: string;
    panel?: string;
    /** Where along the wall (0..1), several for a row of gables; default the middle. */
    at?: number[];
    /** Rows of blind arches this high (m) all over the field. */
    tracery?: number;
    /** Width of an arched window in it, with pilasters and a small pediment (a Baroque gable). */
    window?: number;
    /** A frieze of hanging stones under the slopes, one every this many metres. */
    rake?: number;
  };
  /** A glazed marquee over the entrance: width, depth, height of its edge (m); bowed or straight. */
  canopy?: { w?: number; depth?: number; y?: number; round?: boolean; hung?: boolean };
  /** Composed wall: tiers of openings, orders and cornices (generators/tiers.ts), of a facade or of every
   * side of a tower. */
  tiers?: Tier[];
  /** A bowed bay in front of a facade (generators/bow.ts): width, depth and height, the height of its
   * ground storey, window bays with their tiers, a columned doorway. */
  bow?: {
    w: number;
    depth: number;
    top: number;
    foot?: number;
    bays?: number;
    door?: boolean;
    tiers?: Tier[];
  };
  /** Iron balconies: [place along the wall 0..1, width, floor height, depth, depth of the wall under it]. */
  balconies?: [number, number, number, number?, number?][];
  /** An attic with an arched gable over the middle (generators/crown.ts). */
  crown?: {
    w: number;
    h: number;
    attic?: number;
    proud?: number;
    back?: number;
    figure?: number;
    sun?: number;
    chimneys?: boolean;
  };
  /** Buttress strips with pinnacles: [place 0..1, foot, shoulder, tip, width]. */
  pinnacles?: [number, number, number, number, number][];
  /** A gilt star on a ball and rod: [place 0..1, distance behind the wall, foot, radius, rays round a cloud]. */
  star?: [number, number, number, number, number?];
  /** Scrolled stones on the cornice: [place 0..1, height]. */
  knobs?: [number, number][];
  /** Depth (m) of a flat top behind the front's upper edge. */
  cap?: number;
  /** What tops a tower: cross, ball or none (default by the landmark's kind). */
  finial?: string;
  // crest (roof gilding): [x, z, y] rings of a railing and [x, z, y, nx, ny, nz] studs on roof sides
  lines?: [number, number, number][][];
  studs?: number[][];
  // body: the landmark's own building: roof triangles [x, y, z] × 3 and walls under its edges
  // [x0, z0, top0, x1, z1, top1, bottom0, bottom1], absolute heights
  roofTris?: number[][];
  walls?: number[][];
  /** Its outline [x, z] where a special generator draws the building itself (Dancing House). */
  outline?: [number, number][];
  // portico
  columns?: number;
  colH?: number;
  pedimentH?: number;
  style?: string;
  // parapet (Charles Bridge): statues [x, z, nx (towards the walkway), nz, deck y]
  statues?: [number, number, number, number, number][];
  pedestalH?: number;
  statueH?: number;
  parapetH?: number;
  /** Deck centre path [x, z, deck top, half width] for the piers and arches (snapped to the deck). */
  path?: number[][];
  /** embankment: stretches of wall [x, z, foot, top, depth of the slope behind it]. */
  runs?: number[][][];
  /** … and the round windows of its vaults [x, z, nx, nz (to the river), foot, width, height]. */
  vaults?: number[][];
  /** stairs: steps on one way up. */
  steps?: number;
  arches?: number;
  // statue
  form?: string;
  plinthH?: number;
  figure?: number;
  // statue form `metronome` (Letná): pivot housing, a tapered arm tilted in its swing, a sliding weight
  armLen?: number;
  armW0?: number;
  armW1?: number;
  bobAt?: number;
  bobSize?: number;
  housingW?: number;
  housingH?: number;
  swing?: number;
}

export interface Landmark {
  id: string;
  kind: string;
  name: { cs?: string; en?: string } | null;
  x: number;
  z: number;
  ground: number;
  height: number | null;
  colours: { wall?: string; roof?: string; trim?: string };
  materials: Record<string, string>;
  window: string | null;
  estimate: boolean;
  parts: LandmarkPart[];
  /** Building the model answers picking for: [id, tx, tz]. */
  pick: [number, number, number];
}

export interface LandmarkFile {
  version: number;
  landmarks: Landmark[];
  /** Building id -> clips [x, z, r, y, half w, half d, azimuth, sides, top] (render/worker/landmark-clip.ts). */
  clips: Record<string, number[][]>;
}

/** Values per clip in the flat list for the workers: id, x, z, r, y, half w, half d, azimuth, sides, top. */
export const CLIP_STRIDE = 10;

/** Flat clip list for the mesh workers (older files without the plan clip by the circle). */
export function clipList(f: LandmarkFile | null): Float64Array | null {
  if (!f) return null;
  const out: number[] = [];
  for (const [id, clips] of Object.entries(f.clips))
    for (const c of clips) {
      const r = c[2] ?? 0;
      out.push(
        Number(id),
        c[0] ?? 0,
        c[1] ?? 0,
        r,
        c[3] ?? 0,
        c[4] ?? r,
        c[5] ?? r,
        c[6] ?? 0,
        c[7] ?? 0,
        c[8] ?? 1e9,
      );
    }
  return new Float64Array(out);
}
