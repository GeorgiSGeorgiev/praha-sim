// The editor's edits on the main thread: the published document (web/public/edits/world-edits.json,
// committed to the repository, so it is live on the site), the editor's local draft (localStorage),
// undo, and export / import as a file. Visitors without ?edit see the published edits only.
import {
  emptyEdits,
  sanitize,
  strokeTiles,
  type BuildingEdit,
  type TerrainStroke,
  type WorldEdits,
} from './model';
import { lineTiles, type LineEdit } from './lines';
import { passageTiles, type Painting, type Passage } from './decor';

const DRAFT_KEY = 'praha-edits-draft-v1';
const UNDO_MAX = 60;
export const PUBLISHED_PATH = 'edits/world-edits.json';

/** True when the page was opened with ?edit (the editor is shown and the draft applies). */
export function editMode(): boolean {
  return new URLSearchParams(window.location.search).has('edit');
}

export async function loadPublished(): Promise<WorldEdits> {
  try {
    const r = await fetch(
      new URL(PUBLISHED_PATH, new URL(import.meta.env.BASE_URL, window.location.href)).href,
    );
    return r.ok ? sanitize(await r.json()) : emptyEdits();
  } catch {
    return emptyEdits();
  }
}

function loadDraft(): WorldEdits | null {
  try {
    const s = localStorage.getItem(DRAFT_KEY);
    return s ? sanitize(JSON.parse(s)) : null;
  } catch {
    return null;
  }
}

/** Tiles (tx, tz) changed: a list, or 'all'. */
export type Changed = [number, number][] | 'all';

export class EditStore {
  private undoStack: string[] = [];
  private readonly pending = new Set<string>();
  private readonly listeners: ((edits: WorldEdits, changed: Changed) => void)[] = [];

  private constructor(
    public edits: WorldEdits,
    readonly published: WorldEdits,
    private readonly tileSize: number,
  ) {}

  /** The store for this page: the draft when editing (else the published edits as a start). */
  static async open(editing: boolean, tileSize: number): Promise<EditStore> {
    const pub = await loadPublished();
    const draft = editing ? loadDraft() : null;
    return new EditStore(draft ?? structuredClone(pub), pub, tileSize);
  }

  onChange(cb: (edits: WorldEdits, changed: Changed) => void): void {
    this.listeners.push(cb);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** True when the draft differs from the published document. */
  get dirty(): boolean {
    return JSON.stringify(this.edits) !== JSON.stringify(this.published);
  }

  private commit(changed: Changed): void {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(this.edits));
    } catch {
      // storage full or blocked: the edits still apply in this session
    }
    for (const cb of this.listeners) cb(this.edits, changed);
  }

  private snapshot(): void {
    this.undoStack.push(JSON.stringify(this.edits));
    if (this.undoStack.length > UNDO_MAX) this.undoStack.shift();
  }

  /** Start of a brush drag or a single action: one undo step. */
  begin(): void {
    this.snapshot();
  }

  /** Add a brush dab; with notify false the touched tiles wait for flush() (a held brush). */
  addStroke(s: TerrainStroke, notify = true): void {
    this.edits.terrain.push(s);
    for (const [tx, tz] of strokeTiles(s, this.tileSize)) this.pending.add(`${tx},${tz}`);
    if (notify) this.flush();
  }

  /** Save and announce the dabs added since the last flush. */
  flush(): void {
    if (!this.pending.size) return;
    const changed = [...this.pending].map((k) => k.split(',').map(Number) as [number, number]);
    this.pending.clear();
    this.commit(changed);
  }

  /** Add a road or rail edit (one undo step). */
  addLine(e: LineEdit): void {
    this.snapshot();
    this.edits.lines.push(e);
    this.commit(lineTiles(e, this.tileSize));
  }

  /** Add a passage, or remove the passages within `remove` m of it (one undo step). */
  passage(p: Passage, remove = 0): void {
    this.snapshot();
    const list = this.edits.passages;
    if (remove > 0) this.edits.passages = list.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) > remove);
    else list.push(p);
    this.commit(passageTiles(p, this.tileSize));
  }

  /** Hang a painting, or take down the paintings within `remove` m of it (one undo step). */
  painting(p: Painting, remove = 0): void {
    this.snapshot();
    const list = this.edits.art;
    if (remove > 0) this.edits.art = list.filter((q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) > remove);
    else list.push(p);
    this.commit([]); // drawn on the main thread (render/art), no tile is meshed again
  }

  /** Calls cb with the road and rail edits now (if any) and whenever they change (not on terrain strokes). */
  onLines(cb: (lines: LineEdit[]) => void): void {
    let last = JSON.stringify(this.edits.lines);
    if (this.edits.lines.length) cb(this.edits.lines);
    this.onChange((e) => {
      const s = JSON.stringify(e.lines);
      if (s === last) return;
      last = s;
      cb(e.lines);
    });
  }

  /** Change building `id` in tile (tx, tz); `patch` merges into its edit (null removes the edit). */
  setBuilding(id: number, tx: number, tz: number, patch: BuildingEdit | null): void {
    this.snapshot();
    const key = String(id);
    if (patch === null) delete this.edits.buildings[key];
    else this.edits.buildings[key] = { ...this.edits.buildings[key], ...patch };
    this.commit([[tx, tz]]);
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (prev === undefined) return;
    this.edits = sanitize(JSON.parse(prev));
    this.commit('all');
  }

  /** Back to the published document (undoable). */
  revert(): void {
    this.snapshot();
    this.edits = structuredClone(this.published);
    this.commit('all');
  }

  toJson(): string {
    return JSON.stringify(this.edits, null, 1);
  }

  /** Replace the edits with a document (undoable); false if it is not an edits document. */
  load(text: string): boolean {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return false;
    }
    const e = sanitize(raw);
    if (
      !e.terrain.length &&
      !e.lines.length &&
      !e.passages.length &&
      !e.art.length &&
      !Object.keys(e.buildings).length &&
      (raw as { v?: number })?.v !== e.v
    )
      return false;
    this.snapshot();
    this.edits = e;
    this.commit('all');
    return true;
  }
}
