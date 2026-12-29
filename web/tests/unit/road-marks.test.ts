// Zebras and lane arrows lie on the ground that is drawn, also when finer ground comes in under them (user
// 2026-12-29: "a zebra hanging in the air").
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RoadMarks, type Mark } from '../../src/render/roads/road-marks';
import type { TileManager } from '../../src/render/tiles/tile-manager';

const mark = (ax: number, ya = NaN): Mark => ({
  ax,
  az: 10,
  bx: ax + 6,
  bz: 10,
  ya,
  yb: ya,
  width: 3,
  kind: 0,
  bars: 6,
});

/** Ground at one height per view; no view: the tile has not come yet. */
class Ground {
  views = new Map<string, { h: number }>();
  view = (tx: number, tz: number): { h: number } | null => this.views.get(`${tx}_${tz}`) ?? null;
  heightAt = (x: number, z: number): number =>
    this.view(Math.floor(x / 1000), Math.floor(z / 1000))?.h ?? NaN;
}

describe('marks on the road', () => {
  it('follow the ground that replaces the coarse one, on both tiles they touch; those on a deck stay', () => {
    const scene = new THREE.Scene();
    const ground = new Ground();
    const marks = new RoadMarks(scene, ground as unknown as TileManager, 'marks');
    marks.set([mark(100), mark(997), mark(300, 230)]);
    const eye = new THREE.Vector3(500, 200, 10);
    const frames = (): void => {
      for (let k = 0; k < 30; k++) marks.update(eye);
    };
    /** Every height of the marks, by where they begin. */
    const heights = (x: number): number[] => {
      const out: number[] = [];
      for (const m of scene.children as THREE.InstancedMesh[]) {
        const seg = m.geometry.getAttribute('aSeg');
        for (let i = 0; i < m.count; i++)
          if (seg.getX(i) === x)
            for (const n of ['aYl', 'aYr']) {
              const a = m.geometry.getAttribute(n);
              out.push(a.getX(i), a.getY(i), a.getZ(i), a.getW(i));
            }
      }
      return out;
    };
    ground.views.set('0_0', { h: 190 });
    frames();
    expect(Math.max(...heights(997))).toBe(-1e4); // its other tile is still to come
    ground.views.set('1_0', { h: 190 });
    frames();
    const lift = heights(100)[0]! - 190;
    expect(lift).toBeGreaterThan(0);
    expect(lift).toBeLessThan(0.6);
    const deck = heights(300);
    ground.views.set('0_0', { h: 184 });
    ground.views.set('1_0', { h: 185 });
    frames();
    for (const y of heights(100)) expect(y).toBeCloseTo(184 + lift, 4);
    const both = heights(997).map((y) => Math.round(y - lift));
    expect(new Set(both)).toEqual(new Set([184, 185]));
    expect(heights(300)).toEqual(deck);
    marks.dispose();
  });
});
