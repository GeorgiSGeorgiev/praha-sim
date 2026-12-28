// Where the simulation's systems get their streets, traffic, footways and walls from: the squares of the city that are
// loaded (squares.ts, order.ts), or the files of the whole area where a tool or a test names those.
import { fetchBinary, fetchJson } from '../../data/decode';
import type { CyclingData } from '../data/cycling';
import type { FloodData } from '../data/flood';
import { decodeMacro } from '../data/macro';
import { decodeNetwork, type NetworkData } from '../data/network';
import { decodePeds, type PedData } from '../data/peds';
import type { SolidsFile } from '../peds/solids';
import type { SimDataUrls } from '../protocol';
import type { MacroFlows } from '../traffic/demand';
import type { KerbsFile } from '../traffic/kerb-clear';
import type { ProjectFlowsFile } from '../traffic/project-flows';
import { pick, regionOf, whereabouts, type Region } from './order';
import { decodeSquare, type Square } from './squares';

/** Squares read once stay (a growing region reads its first ones again). */
const read = new Map<string, Promise<Square>>();
function square(url: string): Promise<Square> {
  let s = read.get(url);
  if (!s) {
    s = fetchBinary(url).then(decodeSquare);
    read.set(url, s);
    s.catch(() => read.delete(url));
  }
  return s;
}

export class RegionSource {
  private held: Promise<Region> | null = null;

  constructor(private readonly data: SimDataUrls) {}

  private region(): Promise<Region> | null {
    const { region, squares } = this.data;
    if (!region || !squares) return null;
    return (this.held ??= Promise.all(
      region.map((b) => Promise.all(b.map((q) => square(squares.replace('{q}', String(q)))))),
    ).then(regionOf));
  }

  /** null: there are no streets. */
  async network(): Promise<NetworkData | null> {
    const r = await this.region();
    if (r) return r.net;
    return this.data.network ? decodeNetwork(await fetchBinary(this.data.network)) : null;
  }

  async macro(links: number): Promise<MacroFlows | null> {
    const r = await this.region();
    if (r) return r.macro;
    return this.data.macro ? decodeMacro(await fetchBinary(this.data.macro), links) : null;
  }

  async peds(): Promise<PedData | null> {
    const r = await this.region();
    if (r) return r.peds;
    return this.data.peds ? decodePeds(await fetchBinary(this.data.peds)) : null;
  }

  async solids(): Promise<SolidsFile | null> {
    const r = await this.region();
    if (r) return r.solids;
    return this.data.solids ? fetchJson<SolidsFile>(this.data.solids) : null;
  }

  async kerbs(): Promise<KerbsFile | null> {
    const r = await this.region();
    if (r) return r.kerbs;
    return this.data.kerbs ? fetchJson<KerbsFile>(this.data.kerbs) : null;
  }

  // Files that name streets by their number in the whole city: the same for the streets that are loaded.

  async cycling(d: CyclingData): Promise<CyclingData> {
    const r = await this.region();
    if (!r) return d;
    const [roads, walks] = [whereabouts(r.roadNo), whereabouts(r.walkNo)];
    const lanes = d.lanes.flatMap(([e, bits]): [number, number][] =>
      roads.has(e) ? [[roads.get(e)!, bits]] : [],
    );
    return {
      ...d,
      paths: d.paths.flatMap((e) => walks.get(e) ?? []).sort((a, b) => a - b),
      lanes: lanes.sort((a, b) => a[0] - b[0]),
    };
  }

  async flood(d: FloodData): Promise<FloodData> {
    const r = await this.region();
    if (!r) return d;
    return {
      ...d,
      roadQ: pick(d.roadQ, r.roadNo),
      roadQBar: pick(d.roadQBar, r.roadNo),
      walkQ: pick(d.walkQ, r.walkNo),
      walkQBar: pick(d.walkQBar, r.walkNo),
    };
  }

  async projectFlows(f: ProjectFlowsFile): Promise<ProjectFlowsFile> {
    const r = await this.region();
    if (!r) return f;
    const roads = whereabouts(r.roadNo);
    const projects: ProjectFlowsFile['projects'] = {};
    for (const [id, c] of Object.entries(f.projects)) {
      const rows: [number, number, number][] = [];
      let l = 0;
      c.link.forEach((step, i) => {
        l += step;
        const e = roads.get(l >> 1);
        if (e !== undefined) rows.push([2 * e + (l & 1), c.vehicles[i]!, c.lorries[i]!]);
      });
      rows.sort((a, b) => a[0] - b[0]);
      projects[id] = {
        ...c,
        link: rows.map((x, i) => x[0] - (rows[i - 1]?.[0] ?? 0)),
        vehicles: rows.map((x) => x[1]),
        lorries: rows.map((x) => x[2]),
      };
    }
    return { ...f, projects };
  }
}
