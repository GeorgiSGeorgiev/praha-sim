// Runtime data catalogue: index.json, global files and lazily loaded per-tile attributes.
import { fetchJson } from './decode';

export interface TileEntry {
  tx: number;
  tz: number;
  lods: number[];
  bytes: number[];
  buildings: number[];
  minY: number;
  maxY: number;
  groundMinY: number;
  attrBytes: number;
}

export interface DataIndex {
  version: number;
  format: number;
  area: string;
  tileSize: number;
  lodDistances: [number, number];
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  elevation: { min: number; max: number };
  start: { x: number; z: number; distance: number; heading: number; pitch: number };
  tiles: TileEntry[];
  tilePath: string;
  attrPath: string;
  /** The gardens round the houses, in squares (pipeline stage 16); absent in small test data. */
  gardens?: { cell: number; path: string; has: string[] };
  globals: {
    districts: string;
    codes: string;
    search: string;
    landmarks?: string;
    content?: string;
    wallGates?: string;
    entrances?: string;
    portals?: string;
    garages?: string;
    stops?: string;
    furniture?: string;
    /** Where one can sit, of the furniture: all the simulation needs (pack/near.py). */
    seats?: string;
    staircases?: string;
    cycling?: string;
    streetLife?: string;
    greens?: string;
    /** The zebra crossings alone, in the format of peds.bin (pack/squares.py). */
    crossings?: string;
    projects?: string;
    overview?: string;
    homes?: string;
    projectFlows?: string;
    animals?: string;
    fairs?: string;
    solids?: string;
    kerbs?: string;
    boats?: string;
    railSignals?: string;
    transitNames?: string;
    passages?: string;
    /** Prague Zoo (render/zoo), loaded when the camera comes near. */
    zoo?: string;
  };
  /** What the simulation loads by district (sim/region/): the size of a square (m), its file, and which there are. */
  squares?: { size: number; path: string; bytes: Record<string, number> };
  /** The small things of the streets by square, for the first picture (pack/near.py). */
  near?: { size: number; path: string; squares: number[] };
  /** Houses of the map that are not drawn as houses: the zoo's aviaries (building ids). */
  gone?: number[];
  /** Where those houses stand: no door of theirs is drawn. */
  goneAt?: number[][];
  /** Where no tree of the map is drawn: the zoo's pools (x, z pairs in scene metres). */
  bare?: number[][];
  attribution: string[];
  content: string;
}

export interface AttrTable {
  version: number;
  fields: string[];
  rows: unknown[][];
}

export type BuildingAttrs = Record<string, unknown>;

export class Catalog {
  readonly base: string;
  index!: DataIndex;
  private attrs = new Map<string, Promise<Map<number, BuildingAttrs>>>();
  private globals = new Map<string, Promise<unknown>>();

  constructor(base = 'data/') {
    this.base = base;
  }

  async load(): Promise<DataIndex> {
    this.index = await fetchJson<DataIndex>(this.base + 'index.json');
    return this.index;
  }

  tileUrl(tx: number, tz: number, lod: number): string {
    const p = this.index.tilePath
      .replace('{lod}', String(lod))
      .replace('{tx}', String(tx))
      .replace('{tz}', String(tz));
    // absolute URL, because workers resolve relative URLs against their own script location
    return new URL(this.base + p, document.baseURI).href;
  }

  global<T>(name: keyof DataIndex['globals']): Promise<T> {
    let p = this.globals.get(name);
    if (!p) {
      const file = this.index.globals[name];
      p = file ? fetchJson<T>(this.base + file) : Promise.reject(new Error(`no global ${name}`));
      this.globals.set(name, p);
    }
    return p as Promise<T>;
  }

  /** Attribute rows of one tile, keyed by building id (fetched once, on first use). */
  tileAttrs(tx: number, tz: number): Promise<Map<number, BuildingAttrs>> {
    const key = `${tx}_${tz}`;
    let p = this.attrs.get(key);
    if (!p) {
      const url = this.base + this.index.attrPath.replace('{tx}', String(tx)).replace('{tz}', String(tz));
      p = fetchJson<AttrTable>(url).then((t) => {
        const out = new Map<number, BuildingAttrs>();
        for (const row of t.rows) {
          const rec: BuildingAttrs = {};
          t.fields.forEach((f, i) => (rec[f] = row[i]));
          out.set(rec.id as number, rec);
        }
        return out;
      });
      this.attrs.set(key, p);
    }
    return p;
  }
}
