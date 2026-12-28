// The built pilot data (web/public/data, `pp.py publish`) for tests that judge the whole area: the real
// simulation on it, and the drawn ground, water and buildings read from the tiles. Without the data
// (a fresh checkout) `hasPilot` is false and those tests skip; CI has it.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { DataIndex } from '../../src/data/catalog';
import { decodeContainer } from '../../src/data/decode';
import { parseTile, qToLocal, type Tile, TILE } from '../../src/data/tile';
import { heightAt, terrainGrid, type TerrainGrid } from '../../src/render/worker/terrain-mesh';
import { addStepCuts } from '../../src/render/worker/terrain-steps';
import { SimCore } from '../../src/sim/core';
import { PROTOCOL_VERSION, type SimDataUrls } from '../../src/sim/protocol';
import { createSystems } from '../../src/sim/registry';
import type { SimWorld } from '../../src/sim/world';

const DIR = process.env.DATA ?? fileURLToPath(new URL('../../public/data/', import.meta.url));
export const hasPilot = existsSync(`${DIR}/index.json`);
const BASE = 'http://pilot/';

/** A file of the pilot data, unpacked. */
export function pilotBytes(rel: string): ArrayBuffer {
  let b = readFileSync(`${DIR}/${rel}`);
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

let idx: DataIndex | null = null;
export const pilotIndex = (): DataIndex =>
  (idx ??= JSON.parse(readFileSync(`${DIR}/index.json`, 'utf8')) as DataIndex);

/** Lets `fetch` read the pilot data; the result puts the real one back. */
export function pilotFetch(): () => void {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string) =>
    new Response(pilotBytes(String(u).slice(BASE.length)))) as typeof fetch;
  return () => void (globalThis.fetch = real);
}

/** The simulation's files as the app names them, with the squares. */
export function pilotUrls(): SimDataUrls {
  const i = pilotIndex();
  const g = Object.entries(i.globals).map(([k, v]) => [k, BASE + v]);
  return { ...Object.fromEntries(g), squares: BASE + i.squares!.path, area: i.bounds } as SimDataUrls;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the tests read the systems' private state */
/** The simulation on the pilot data; the systems are typed loosely. */
export async function pilotSim(
  time: number,
  budget = { vehicles: 50, peds: 50, parked: 0 },
  /** More globals to load, by their names ('fire', 'flood', 'cityEvents', 'solids'). */
  more: readonly ('fire' | 'flood' | 'cityEvents' | 'solids')[] = [],
): Promise<{ core: SimCore; w: SimWorld; sys: (name: string) => any }> {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string) =>
    new Response(pilotBytes(String(u).slice(BASE.length)))) as typeof fetch;
  const g = pilotIndex().globals as unknown as Record<string, string>;
  const url = (k: string) => (g[k] ? BASE + g[k] : undefined);
  const core = new SimCore(createSystems);
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: 1,
    budget,
    data: {
      network: url('network'),
      transit: url('transit'),
      macro: url('macro'),
      peds: url('peds'),
      projectFlows: url('projectFlows'),
      area: pilotIndex().bounds,
      homes: url('homes'),
      ...Object.fromEntries(more.map((k) => [k, url(k)])),
    },
    time,
    speed: 1,
  });
  globalThis.fetch = real;
  const sys = (n: string) => (core as any).systems.find((s: any) => s.name === n);
  return { core, w: core.world!, sys };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

interface Ground {
  tile: Tile;
  grid: TerrainGrid;
  x: number;
  z: number;
}
const tiles = new Map<string, Ground | null>();

function at(x: number, z: number): Ground | null {
  const k = `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;
  let t = tiles.get(k);
  if (t === undefined) {
    const [tx, tz] = [Math.floor(x / TILE), Math.floor(z / TILE)];
    const i = pilotIndex();
    const e = i.tiles.find((q) => q.tx === tx && q.tz === tz);
    if (!e) t = null;
    else {
      const tile = parseTile(
        decodeContainer(
          pilotBytes(i.tilePath.replace('{tx}', `${tx}`).replace('{tz}', `${tz}`).replace('{lod}', '0')),
        ),
      );
      const grid = terrainGrid(tile);
      addStepCuts(tile.lines, grid); // cut along the retaining walls, as the renderer does
      t = { tile, grid, x: tx * TILE, z: tz * TILE };
    }
    tiles.set(k, t);
  }
  return t;
}

/** Height of the ground as it is drawn, or NaN outside the area. */
export function pilotGround(x: number, z: number): number {
  const t = at(x, z);
  return t ? t.tile.base + heightAt(t.grid, x - t.x, z - t.z) : NaN;
}

function inRings(
  px: number,
  pz: number,
  xz: Uint16Array,
  starts: ArrayLike<number>,
  verts: ArrayLike<number>,
  each: (item: number, inside: boolean) => void,
): void {
  let r = 0;
  let v = 0;
  for (let i = 0; i < starts.length; i++) {
    let odd = false;
    for (let k = 0; k < starts[i]!; k++, r++) {
      const n = verts[r]!;
      for (let a = 0, b = n - 1; a < n; b = a++) {
        const ax = qToLocal(xz[2 * (v + a)]!);
        const az = qToLocal(xz[2 * (v + a) + 1]!);
        const bx = qToLocal(xz[2 * (v + b)]!);
        const bz = qToLocal(xz[2 * (v + b) + 1]!);
        if (az > pz !== bz > pz && px < ((bx - ax) * (pz - az)) / (bz - az) + ax) odd = !odd;
      }
      v += n;
    }
    each(i, odd);
  }
}

/** Water at (x, z)? */
export function pilotWater(x: number, z: number): boolean {
  const t = at(x, z);
  if (!t) return false;
  let hit = false;
  const w = t.tile.water;
  inRings(x - t.x, z - t.z, w.xz, w.polyRings, w.ringVerts, (_i, on) => (hit ||= on));
  return hit;
}

/** Level of the drawn water at (x, z), NaN where there is none. */
export function pilotWaterLevel(x: number, z: number): number {
  const t = at(x, z);
  if (!t) return NaN;
  let y = NaN;
  const w = t.tile.water;
  inRings(x - t.x, z - t.z, w.xz, w.polyRings, w.ringVerts, (i, on) => {
    if (on) y = t.tile.base + w.level[i]! / 100;
  });
  return y;
}

/** Inside a building whose walls reach the ground at (x, z)? */
export function pilotBuilding(x: number, z: number): boolean {
  const t = at(x, z);
  if (!t) return false;
  let hit = false;
  const b = t.tile.buildings;
  // (the bottom of the walls is stored in cm over the tile's base)
  const low = heightAt(t.grid, x - t.x, z - t.z) + 2;
  inRings(
    x - t.x,
    z - t.z,
    b.xz,
    b.rings,
    b.ringVerts,
    (i, on) => (hit ||= on && b.wallBottom[i]! / 100 < low),
  );
  return hit;
}

interface Roof {
  ring: [number, number][];
  /** Height over (x, z): a x + b z + c. */
  a: number;
  b: number;
  c: number;
}
const roofs = new Map<Ground, Map<number, Roof[]>>();
const ROOF_CELL = 20;

/** The roof faces of a tile by 20 m cell, tile-local. */
function roofsOf(t: Ground): Map<number, Roof[]> {
  let m = roofs.get(t);
  if (m) return m;
  roofs.set(t, (m = new Map()));
  const b = t.tile.buildings;
  let [f, r, v] = [0, 0, 0];
  for (let i = 0; i < b.count; i++)
    for (let k = 0; k < b.faces[i]!; k++, f++) {
      const n = b.faceRingVerts[r]!;
      const p = Array.from({ length: n }, (_, j) => [
        qToLocal(b.faceXzy[3 * (v + j)]!),
        qToLocal(b.faceXzy[3 * (v + j) + 1]!),
        t.tile.base + b.faceXzy[3 * (v + j) + 2]! / 100,
      ]);
      for (let q = 0; q < b.faceRings[f]!; q++) v += b.faceRingVerts[r++]!;
      // Newell's plane
      let [nx, nz, ny, mx, mz, my] = [0, 0, 0, 0, 0, 0];
      for (let j = 0; j < n; j++) {
        const [p0, p1] = [p[j]!, p[(j + 1) % n]!];
        nx += (p0[1]! - p1[1]!) * (p0[2]! + p1[2]!);
        nz += (p0[2]! - p1[2]!) * (p0[0]! + p1[0]!);
        ny += (p0[0]! - p1[0]!) * (p0[1]! + p1[1]!);
        mx += p0[0]! / n;
        mz += p0[1]! / n;
        my += p0[2]! / n;
      }
      if (Math.abs(ny) < 1e-6) continue;
      const roof = { ring: p.map((q) => [q[0]!, q[1]!] as [number, number]), a: -nx / ny, b: -nz / ny, c: 0 };
      roof.c = my - roof.a * mx - roof.b * mz;
      const xs = p.map((q) => q[0]!);
      const zs = p.map((q) => q[1]!);
      const cell = (u: number) => Math.floor(u / ROOF_CELL);
      for (let c = cell(Math.min(...xs)); c <= cell(Math.max(...xs)); c++)
        for (let d = cell(Math.min(...zs)); d <= cell(Math.max(...zs)); d++) {
          const l = m.get(c * 1000 + d);
          if (l) l.push(roof);
          else m.set(c * 1000 + d, [roof]);
        }
    }
  return m;
}

/** Heights of the mapped roofs over (x, z), lowest first. */
export function pilotRoofs(x: number, z: number): number[] {
  const t = at(x, z);
  if (!t) return [];
  const [px, pz] = [x - t.x, z - t.z];
  const out: number[] = [];
  for (const r of roofsOf(t).get(Math.floor(px / ROOF_CELL) * 1000 + Math.floor(pz / ROOF_CELL)) ?? []) {
    let odd = false;
    for (let a = 0, b = r.ring.length - 1; a < r.ring.length; b = a++) {
      const [ax, az] = r.ring[a]!;
      const [bx, bz] = r.ring[b]!;
      if (az > pz !== bz > pz && px < ((bx - ax) * (pz - az)) / (bz - az) + ax) odd = !odd;
    }
    if (odd) out.push(r.a * px + r.b * pz + r.c);
  }
  return out.sort((a, b) => a - b);
}

/** A JSON global of the pilot data, or null when the data has none. */
export function pilotGlobal<T>(name: string): T | null {
  const file = (pilotIndex().globals as unknown as Record<string, string>)[name];
  return file ? (JSON.parse(new TextDecoder().decode(pilotBytes(file))) as T) : null;
}

/** A freshly parsed tile at LOD 0, or null outside the area. */
export function pilotTile(tx: number, tz: number): Tile | null {
  const i = pilotIndex();
  const t = i.tiles.find((e) => e.tx === tx && e.tz === tz);
  if (!t) return null;
  return parseTile(
    decodeContainer(
      pilotBytes(i.tilePath.replace('{tx}', `${tx}`).replace('{tz}', `${tz}`).replace('{lod}', '0')),
    ),
  );
}
