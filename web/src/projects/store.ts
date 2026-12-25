// Which projects the player has finished (kept in the browser), laid over the world edits for the mesh
// workers. Finishing or undoing one meshes the tiles it touches again; they cross-fade (tile-manager.ts).
import type { WorldEdits } from '../edits/model';
import type { EditStore } from '../edits/store';
import { houseTile } from '../edits/houses';
import type { ProjectPlaces } from '../sim/protocol';
import { bundleOf, bundleTiles, withBundles, type Stage } from './bundle';
import type { Project, ProjectFile } from './types';

const KEY = 'praha-projects-v1';

export type ProjectListener = (p: Project, finished: boolean) => void;

export class ProjectStore {
  private readonly done = new Set<string>();
  /** How each project is drawn now; lags behind `done` while the time-lapse runs. */
  private readonly drawn = new Map<string, Stage>();
  private readonly listeners: ProjectListener[] = [];
  private readonly painters: ((tiles: [number, number][]) => void)[] = [];
  /** Draws the change as a time-lapse (render/sites/site-layer.ts); without one it shows at once. */
  lapse: ProjectListener | null = null;
  /** Counts the changes, for panels that show them. */
  rev = 0;

  constructor(
    readonly list: readonly Project[],
    private readonly edits: EditStore,
    private readonly tileSize: number,
    saved: readonly string[] = [],
  ) {
    for (const p of list) {
      if (saved.includes(p.id) && p.status !== 'completed') this.done.add(p.id);
      this.drawn.set(p.id, this.done.has(p.id) ? 'finished' : this.baseStage(p.id));
    }
  }

  finished(id: string): boolean {
    return this.done.has(id);
  }

  get finishedIds(): string[] {
    return this.list.filter((p) => this.done.has(p.id)).map((p) => p.id);
  }

  byId(id: string): Project | null {
    return this.list.find((p) => p.id === id) ?? null;
  }

  /** The project a new house belongs to. */
  ofHouse(id: number): Project | null {
    return this.list.find((p) => p.buildings.some((b) => b.id === id || b.top?.id === id)) ?? null;
  }

  /** How the project stands in the real city today. */
  baseStage(id: string): Stage {
    const p = this.byId(id);
    return p?.status === 'under_construction' && p.site ? 'building' : 'today';
  }

  stage(id: string): Stage {
    return this.drawn.get(id) ?? 'today';
  }

  /** Called when a project is finished or undone (at once, before the time-lapse). */
  onChange(cb: ProjectListener): void {
    this.listeners.push(cb);
  }

  /** Called with the tiles to mesh again whenever a project is drawn at another stage. */
  onDraw(cb: (tiles: [number, number][]) => void): void {
    this.painters.push(cb);
  }

  /** The world edits with every project laid over them as it is drawn (always in the order of the list). */
  compose(e: WorldEdits = this.edits.edits): WorldEdits {
    return withBundles(
      e,
      this.list.map((p) => bundleOf(p, this.stage(p.id))),
    );
  }

  /** Draw a project at a stage: its tiles are meshed again and cross-fade. */
  show(id: string, stage: Stage): void {
    const p = this.byId(id);
    const old = this.stage(id);
    if (!p || old === stage) return;
    this.drawn.set(id, stage);
    const tiles = new Map<string, [number, number]>();
    for (const s of [old, stage])
      for (const t of bundleTiles(bundleOf(p, s), this.tileSize)) tiles.set(t.join(), t);
    for (const cb of this.painters) cb([...tiles.values()]);
  }

  /** Outlines of the new houses standing (or being built) in the drawn city, those on decks aside. */
  outlines(): number[][] {
    return this.list.flatMap((p) => {
      const on = p.area === 'pilot' && this.stage(p.id) !== 'today';
      return on ? p.buildings.filter((b) => !b.deck).map((b) => b.ring) : [];
    });
  }

  /** Where building goes on, what is finished and the stations it opened (sim/mood/). */
  places(): ProjectPlaces {
    const out: ProjectPlaces = { sites: [], finished: [], stations: [], parks: [] };
    for (const p of this.list) {
      const done = this.done.has(p.id) || p.status === 'completed';
      if (done && p.kind === 'metro')
        for (const l of p.lines) for (const [, x, z] of l.stops) out.stations.push(x, z);
      if (p.area !== 'pilot') continue;
      if (!done && this.baseStage(p.id) === 'building') out.sites.push(...p.site!.lots.map(closed));
      if (done) out.finished.push(...p.buildings.map((b) => closed(b.ring)), ...p.lines.map((l) => l.path));
    }
    return out;
  }

  /** [tx, tz, id] of every new house of a project. */
  houseTiles(id: string): [number, number, number][] {
    const own = (this.byId(id)?.buildings ?? []).filter((h) => h.h > 0);
    return own.map((h) => {
      const [x, z] = houseTile(h, this.tileSize);
      return [x, z, h.id];
    });
  }

  /** Finish a project (or undo it); false when that changes nothing. */
  set(id: string, finished: boolean): boolean {
    const p = this.byId(id);
    if (!p || p.status === 'completed' || this.done.has(id) === finished) return false;
    if (finished) this.done.add(id);
    else this.done.delete(id);
    this.rev++;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.finishedIds));
    } catch {
      // storage full or blocked: it holds for this session
    }
    if (this.lapse) this.lapse(p, finished);
    else this.show(id, finished ? 'finished' : this.baseStage(id));
    for (const cb of this.listeners) cb(p, finished);
    return true;
  }
}

const closed = (ring: number[]): number[] => [...ring, ring[0]!, ring[1]!];

function saved(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function openProjects(
  file: Promise<ProjectFile | null>,
  edits: Promise<EditStore>,
  tileSize: number,
): Promise<ProjectStore> {
  const [f, e] = await Promise.all([file, edits]);
  return new ProjectStore(f?.projects ?? [], e, tileSize, saved());
}
