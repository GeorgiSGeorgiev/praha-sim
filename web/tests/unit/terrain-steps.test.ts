// Terrain steps (render/worker/terrain-steps.ts): a retaining wall cuts the terrain cells it crosses,
// each side keeps its own level, and a wall closes the gap (Husitská under the main station's yard).
import { describe, expect, it } from 'vitest';
import { LINE_KIND, QMARGIN, QSCALE, type TileLines } from '../../src/data/tile';
import { Mesh } from '../../src/render/worker/ribbon-mesh';
import { heightAt, terrainMesh, type TerrainGrid } from '../../src/render/worker/terrain-mesh';
import { STEP_CLS_PORTAL, STEP_CLS_TOP, addStepCuts } from '../../src/render/worker/terrain-steps';
import { stepWalls } from '../../src/render/worker/terrain-step-walls';

const UP = 8; // m above the tile base north of the wall (small z)
const N = 6; // vertices per side, 10 m cells: the tile spans 0..50 m

/** Terrace: z < 23 at UP, beyond at 0 (bordered grid, vertex J at z = (J - 1) * 10). */
function grid(): TerrainGrid {
  const w = N + 2;
  const h = new Float32Array(w * w);
  for (let J = 0; J < w; J++) for (let I = 0; I < w; I++) h[J * w + I] = (J - 1) * 10 < 23 ? UP : 0;
  return { n: N, cell: 10, h };
}

function stepLine(pts: [number, number][]): TileLines {
  const q = (m: number) => Math.round((m + QMARGIN) * QSCALE);
  return {
    count: 1,
    kind: new Uint8Array([LINE_KIND.step]),
    cls: new Uint8Array(1),
    flags: new Uint8Array(1),
    width: new Uint8Array(1),
    vertCount: new Uint16Array([pts.length]),
    xz: new Uint16Array(pts.flatMap(([x, z]) => [q(x), q(z)])),
    heights: new Uint16Array(0),
  };
}

describe('terrain steps', () => {
  it('keeps each side of the wall at its own level inside the cut cells', () => {
    const g = grid();
    // the wall runs west -> east at z = 25, a little skewed, across the whole tile and beyond
    expect(
      addStepCuts(
        stepLine([
          [-25, 24],
          [75, 26],
        ]),
        g,
      ),
    ).toBeGreaterThan(5);
    for (const x of [3, 17, 31, 44]) {
      expect(heightAt(g, x, 24.0 + x * 0.02 - 1.2)).toBeCloseTo(UP, 5); // just north of the wall
      expect(heightAt(g, x, 24.0 + x * 0.02 + 1.6)).toBeCloseTo(0, 5); // just south
    }
    // uncut, the cell between z 20 and 30 was a slope: half way down at the wall
    const plain = grid();
    expect(heightAt(plain, 17, 24.5)).toBeGreaterThan(1);
    expect(heightAt(plain, 17, 24.5)).toBeLessThan(UP - 1);
  });

  it('lights the level ground beside a wall as level ground, without teeth', () => {
    const g = grid();
    const tilted = (t: TerrainGrid): number => {
      const { normal } = terrainMesh(t);
      let n = 0;
      for (let v = 0; v < N * N; v++) if (normal[3 * v + 1]! < 0.999) n++;
      return n;
    };
    expect(tilted(g)).toBeGreaterThan(5); // without the wall it is a slope
    addStepCuts(
      stepLine([
        [-25, 24],
        [75, 26],
      ]),
      g,
    );
    expect(tilted(g)).toBe(0);
  });

  it('draws the cut cells from their clipped triangles and a wall between the levels', () => {
    const g = grid();
    addStepCuts(
      stepLine([
        [-25, 24],
        [75, 26],
      ]),
      g,
    );
    const mesh = terrainMesh(g);
    const tris = mesh.index.length / 3;
    const plainTris = terrainMesh(grid()).index.length / 3;
    expect(tris).toBeGreaterThan(plainTris); // each cut cell has 4-6 triangles instead of 2
    for (let i = 0; i < mesh.index.length; i++) expect(mesh.index[i]!).toBeLessThan(mesh.position.length / 3);
    // no terrain vertex hangs between the levels
    for (let v = 1; v < mesh.position.length; v += 3) {
      const y = mesh.position[v]!;
      const skirt = y < -0.5;
      if (!skirt) expect(Math.min(Math.abs(y), Math.abs(y - UP))).toBeLessThan(1e-4);
    }
    const m = new Mesh();
    stepWalls(g, m);
    const walls = m.take()!;
    let top = -Infinity;
    let bot = Infinity;
    for (let v = 1; v < walls.position.length; v += 3) {
      top = Math.max(top, walls.position[v]!);
      bot = Math.min(bot, walls.position[v]!);
    }
    expect(top).toBeCloseTo(UP + 0.9, 5); // a parapet on a tall wall
    expect(bot).toBeCloseTo(-0.3, 5); // the foot reaches below the lower ground
  });

  it('cuts the terrain behind a tunnel portal but draws no wall there (the headwall is one)', () => {
    const g = grid();
    const L = stepLine([
      [-25, 24],
      [75, 26],
    ]);
    L.cls[0] = STEP_CLS_PORTAL;
    expect(addStepCuts(L, g)).toBeGreaterThan(5);
    expect(heightAt(g, 17, 24.34 - 1.2)).toBeCloseTo(UP, 5);
    const m = new Mesh();
    stepWalls(g, m);
    expect(m.take()).toBeNull();
  });

  it('leaves the parapet off where a road or a deck lies over the top of the wall', () => {
    const g = grid();
    const wall = stepLine([
      [-25, 24],
      [75, 26],
    ]);
    const L: TileLines = {
      ...wall,
      count: 2,
      kind: new Uint8Array([LINE_KIND.step, LINE_KIND.step]),
      cls: new Uint8Array([0, STEP_CLS_TOP]),
      flags: new Uint8Array(2),
      width: new Uint8Array(2),
      vertCount: new Uint16Array([2, 2]),
      xz: new Uint16Array([
        ...wall.xz,
        ...stepLine([
          [12, 24.74],
          [18, 24.86],
        ]).xz,
      ]),
    };
    expect(addStepCuts(L, g)).toBeGreaterThan(5);
    const m = new Mesh();
    stepWalls(g, m);
    const p = m.take()!.position;
    const top = (x0: number, x1: number): number => {
      let y = 0;
      for (let v = 0; v < p.length; v += 3) if (p[v]! > x0 && p[v]! < x1) y = Math.max(y, p[v + 1]!);
      return y;
    };
    expect(top(11, 19)).toBeLessThanOrEqual(UP + 0.01);
    expect(top(31, 39)).toBeCloseTo(UP + 0.9, 3);
  });

  it('keeps one wall through a cell it wiggles out of and back into', () => {
    const g = grid();
    // along z = 25, with a kink up across z = 30 and back inside the cell x 20..30
    expect(
      addStepCuts(
        stepLine([
          [-25, 25],
          [22, 25],
          [24, 31],
          [26, 25],
          [75, 25],
        ]),
        g,
      ),
    ).toBeGreaterThan(5);
    const w = N + 2;
    expect(g.cut![3 * (w - 1) + 3]).toBeGreaterThanOrEqual(0); // cell x 20..30, z 20..30 stays cut
    expect(heightAt(g, 21, 23.5)).toBeCloseTo(UP, 5);
    expect(heightAt(g, 21, 26.5)).toBeCloseTo(0, 5);
  });

  it('closes the edge where the wall ends inside the tile', () => {
    const g = grid();
    addStepCuts(
      stepLine([
        [-25, 24],
        [26, 25],
      ]),
      g,
    ); // ends in the cell x 20..30
    expect(heightAt(g, 35, 24)).toBeGreaterThan(0.5); // past the end: the old slope
    expect(heightAt(g, 35, 24)).toBeLessThan(UP - 0.5);
    const m = new Mesh();
    stepWalls(g, m);
    const walls = m.take()!;
    // the cap stands in the cell edge x = 20 (the last cut cell's exit towards the uncut one)
    let onEdge = 0;
    for (let v = 0; v < walls.position.length; v += 3) if (Math.abs(walls.position[v]! - 20) < 1e-6) onEdge++;
    expect(onEdge).toBeGreaterThan(4);
  });

  it('keeps three levels where a second wall crosses the cell (a tunnel headwall and its approach wall)', () => {
    // north of z = 23 at UP; south of it a cutting at 0 west of x = 27 and a street at 4 east of it
    const w = N + 2;
    const h = new Float32Array(w * w);
    for (let J = 0; J < w; J++)
      for (let I = 0; I < w; I++) {
        const x = (I - 1) * 10;
        const z = (J - 1) * 10;
        h[J * w + I] = z < 23 ? UP : x < 27 ? 0 : 4;
      }
    const g: TerrainGrid = { n: N, cell: 10, h };
    const q = (m: number) => Math.round((m + QMARGIN) * QSCALE);
    const lines: [number, number][][] = [
      [
        [-25, 24],
        [75, 25],
      ], // the headwall's line, first
      [
        [26, 75],
        [27, -25],
      ], // the approach wall, crossing it in the cell x 20..30, z 20..30
    ];
    const L: TileLines = {
      count: 2,
      kind: new Uint8Array([LINE_KIND.step, LINE_KIND.step]),
      cls: new Uint8Array(2),
      flags: new Uint8Array(2),
      width: new Uint8Array(2),
      vertCount: new Uint16Array([2, 2]),
      xz: new Uint16Array(lines.flat().flatMap(([x, z]) => [q(x), q(z)])),
      heights: new Uint16Array(0),
    };
    addStepCuts(L, g);
    expect(g.cut2![3 * (w - 1) + 3]).toBeGreaterThanOrEqual(0); // the cell holds both chords
    expect(heightAt(g, 23, 21)).toBeCloseTo(UP, 5); // behind the headwall
    expect(heightAt(g, 22, 28)).toBeCloseTo(0, 5); // in the cutting
    expect(heightAt(g, 29, 28)).toBeCloseTo(4, 5); // on the street: with one chord it sloped
    const m = new Mesh();
    stepWalls(g, m);
    expect(m.take()).not.toBeNull();
  });
});
