// The project switch (M8 part 2): finishing lays a bundle over the city, undoing gives back exactly the
// city from before; new houses are meshed like any other.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FACADE_BYTES, TILE, type TileBuildings } from '../../src/data/tile';
import { addHouses, clearTrees, houseTile, paintGround, type NewHouse } from '../../src/edits/houses';
import { applyBuildings, emptyEdits } from '../../src/edits/model';
import type { EditStore } from '../../src/edits/store';
import { bundleOf, bundleTiles } from '../../src/projects/bundle';
import { ProjectStore } from '../../src/projects/store';
import type { Project, ProjectFile } from '../../src/projects/types';
import { buildBuildings } from '../../src/render/worker/massing';
import { shell, SiteBuilder } from '../../src/render/sites/site-shape';
import { hasPilot, pilotGlobal, pilotTile } from './pilot';

const rec = (): number[] => {
  const f = new Array<number>(FACADE_BYTES).fill(0);
  f[0] = 14;
  f[7] = 5;
  f[8] = 45;
  f[9] = 35;
  f[10] = 30;
  f[11] = 2;
  return f;
};
const house = (x: number, z: number, id = 0xf0000000): NewHouse => ({
  id,
  ring: [x, z, x + 30, z, x + 30, z + 12, x, z + 12],
  y: 180,
  h: 20,
  floors: 5,
  use: 2,
  f: rec(),
});
const none = (): TileBuildings => ({
  count: 0,
  id: new Uint32Array(0),
  flags: new Uint8Array(0),
  roofShape: new Uint8Array(0),
  useClass: new Uint8Array(0),
  floors: new Uint8Array(0),
  population: new Uint16Array(0),
  flats: new Uint16Array(0),
  wallBottom: new Uint16Array(0),
  roofMin: new Uint16Array(0),
  eave: new Uint16Array(0),
  ridge: new Uint16Array(0),
  rings: new Uint16Array(0),
  hole: new Uint8Array(0),
  ringVerts: new Uint16Array(0),
  xz: new Uint16Array(0),
  faces: new Uint16Array(0),
  faceRings: new Uint16Array(0),
  faceRingVerts: new Uint16Array(0),
  faceXzy: new Uint16Array(0),
  facade: new Uint8Array(0),
  edges: new Uint8Array(0),
});

const text = { en: 'x', cs: 'x' };
const project = (id: string, p: Partial<Project> = {}): Project => ({
  id,
  name: text,
  area: 'pilot',
  kind: 'buildings',
  status: 'planned',
  summary: text,
  before: text,
  after: text,
  owner: 'x',
  district: null,
  x: 0,
  z: 0,
  start: null,
  end: null,
  site: null,
  progress: 0,
  buildings: [
    {
      ...house(100, 100),
      use: 'office',
      yards: [],
      top: null,
      deck: null,
      name: text,
      progress: 0,
      est: true,
    },
  ],
  gone: [[7, 120, 105]],
  lines: [],
  radius: 0,
  delta: 0,
  changes: [],
  figures: [],
  sources: [],
  verified: '2026-12-25',
  confidence: 'low',
  note: null,
  ...p,
});

describe('project switch', () => {
  it('a new house joins the tile of its middle, with windows on every wall and one way in', () => {
    const B = addHouses(none(), 0, 0, 170, [house(100, 100), house(1500, 100)]);
    expect(B.count).toBe(1);
    expect(houseTile(house(1500, 100))).toEqual([1, 0]);
    expect(B.wallBottom[0]).toBe(1000);
    expect(B.ridge[0]).toBe(3000);
    expect(Array.from(B.edges)).toEqual([1, 10, 2, 6, 1, 4, 2, 0, 1, 10, 2, 0, 1, 4, 2, 0]);
  });

  it('trees under a new house go, the others stay', () => {
    const at = (x: number, z: number) => [(x + 500) * 32, (z + 500) * 32];
    const t = {
      xz: Uint16Array.from([...at(110, 105), ...at(200, 200)]),
      height: Uint8Array.from([20, 30]),
      flags: Uint8Array.from([0, 1]),
      crown: Uint8Array.from([24, 36]),
    };
    const left = clearTrees(t, 0, 0, [house(100, 100).ring]);
    expect(Array.from(left.height)).toEqual([30]);
    expect(Array.from(left.crown)).toEqual([36]);
    expect(clearTrees(t, 0, 0, [house(600, 600).ring])).toBe(t);
  });

  it('undo gives back the very document from before, in any order', () => {
    const e = emptyEdits();
    e.buildings['3'] = { h: 1.2 };
    const before = JSON.stringify(e);
    const store = new ProjectStore([project('a'), project('b')], { edits: e } as EditStore, TILE);
    expect(store.compose()).toBe(e);
    store.set('b', true);
    store.set('a', true);
    const both = JSON.stringify(store.compose());
    expect(store.compose().buildings['7']).toEqual({ del: true });
    expect(store.compose().houses).toHaveLength(2);
    store.set('b', false);
    store.set('b', true);
    expect(JSON.stringify(store.compose())).toBe(both);
    store.set('a', false);
    store.set('b', false);
    expect(store.compose()).toBe(e);
    expect(JSON.stringify(e)).toBe(before);
  });

  it('a completed project cannot be undone, one outside the area changes nothing here', () => {
    const e = emptyEdits();
    const s = new ProjectStore([project('a', { status: 'completed' })], { edits: e } as EditStore, TILE, [
      'a',
    ]);
    expect(s.set('a', true)).toBe(false);
    expect(s.finishedIds).toEqual([]);
    expect(bundleOf(project('b', { area: 'overview' }), 'finished').houses).toEqual([]);
  });
});

describe('building sites', () => {
  it('a project being built shows its site today, the houses only when finished', () => {
    const e = emptyEdits();
    const site = { lots: [[90, 90, 140, 90, 140, 120, 90, 120]], fence: [], cranes: [], stock: [] };
    const p = project('a', { status: 'under_construction', site });
    const s = new ProjectStore([p], { edits: e } as EditStore, TILE);
    const today = JSON.stringify(s.compose());
    expect(s.compose().houses).toEqual([]);
    expect(s.compose().ground![0]!.cls).toBe(27);
    expect(s.compose().clear).toHaveLength(1);
    const drawn: unknown[] = [];
    s.onDraw((t) => drawn.push(t));
    s.set('a', true);
    expect(s.compose().houses).toHaveLength(1);
    expect(s.compose().ground![0]!.cls).toBe(11);
    s.set('a', false);
    expect(JSON.stringify(s.compose())).toBe(today);
    expect(drawn).toEqual([[[0, 0]], [[0, 0]]]);
  });

  it('the ground class is painted inside the lot only, never over water', () => {
    const g = { size: 100, data: new Uint8Array(10000).fill(18) };
    g.data[1111] = 14;
    paintGround(g, 0, 0, [{ ring: [100, 100, 150, 100, 150, 130, 100, 130], cls: 27 }]);
    expect(g.data.filter((v) => v === 27).length).toBe(14);
    expect(g.data[1111]).toBe(14);
  });

  it.each([
    [false, [0, 0, 30, 0, 30, 12, 0, 12]],
    [true, [0, 12, 30, 12, 30, 0, 0, 0]],
    [false, [0, 0, 40, 0, 40, 40, 28, 40, 28, 12, 12, 12, 12, 40, 0, 40]],
  ])('a shell faces outwards and stays inside the finished walls (%s)', (_, ring) => {
    const b = new SiteBuilder(0, 0, 0);
    shell(b, { rings: [ring], y: 0, h: 20, floors: 5, now: null });
    const g = b.geometry();
    const P = g.getAttribute('position');
    const N = g.getAttribute('normal');
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    const n = new THREE.Vector3();
    for (let i = 0; i < P.count; i += 3) {
      v.forEach((q, k) => q.fromBufferAttribute(P, i + k));
      const w = v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!));
      expect(w.dot(n.fromBufferAttribute(N, i))).toBeGreaterThan(0);
    }
    const box = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox!);
    expect(box.min.x).toBeGreaterThanOrEqual(0.4);
    expect(box.max.y).toBeLessThanOrEqual(20.01);
  });
});

describe.skipIf(!hasPilot)('project switch on the pilot data', () => {
  const file = hasPilot ? pilotGlobal<ProjectFile>('projects') : null;
  const list = (file?.projects ?? []).filter((p) => p.area === 'pilot');

  it.each(list.map((p) => [p.id, p] as const))('%s: every new house is drawn, every old one goes', (_, p) => {
    const store = new ProjectStore([p], { edits: emptyEdits() } as EditStore, TILE);
    store.set(p.id, true);
    const e = store.compose();
    let drawn = 0;
    let gone = 0;
    const touched = new Map(bundleTiles(bundleOf(p, 'finished'), TILE).map((t) => [t.join(), t]));
    for (const [tx, tz] of touched.values()) {
      const tile = pilotTile(tx, tz);
      if (!tile) continue;
      tile.buildings = addHouses(tile.buildings, tx, tz, tile.base, e.houses ?? []);
      gone += applyBuildings(tile.buildings, e.buildings);
      expect(buildBuildings(tile).index.length % 3).toBe(0);
      drawn += tile.buildings.count;
      drawn -= pilotTile(tx, tz)!.buildings.count;
    }
    expect(drawn).toBe(p.buildings.filter((b) => b.h > 0).reduce((n, b) => n + (b.top ? 2 : 1), 0));
    expect(gone).toBe(p.gone.length);
  });
});
