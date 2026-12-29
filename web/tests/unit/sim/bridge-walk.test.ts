// Nobody walks in the air beside a bridge (user 2026-12-28): under everybody whose walkway has a height of its own
// lies something that is drawn: a deck (built here as the renderer builds it), the ground, or a landmark's floor.
import { describe, expect, it } from 'vitest';
import { hasPilot, pilotGround, pilotIndex, pilotSim, pilotTile } from '../pilot';
import { terrainGrid } from '../../../src/render/worker/terrain-mesh';
import { buildRibbons } from '../../../src/render/worker/ribbons';
import { EDGE_TUNNEL } from '../../../src/sim/data/network';
import { linkPoint } from '../../../src/sim/traffic/links';
import { TILE } from '../../../src/data/tile';

const CELL = 4;
/** What is drawn may lie this far from the feet (m). */
const NEAR_M = 0.8;

/** The drawn upper faces of all bridges, by cells. */
class Decks {
  private readonly tri: number[] = [];
  private readonly cells = new Map<number, number[]>();
  constructor() {
    for (const t of pilotIndex().tiles) {
      const tile = pilotTile(t.tx, t.tz)!;
      const m = buildRibbons(tile, terrainGrid(tile)).bridges;
      if (!m) continue;
      const p = m.position;
      for (let k = 0; k < m.index.length; k += 3) {
        const [a, b, c] = [m.index[k]! * 3, m.index[k + 1]! * 3, m.index[k + 2]! * 3];
        const nx = (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!) - (p[c]! - p[a]!) * (p[b + 2]! - p[a + 2]!);
        if (Math.abs(nx) < 1e-4 || Math.abs(m.normal[a + 1]!) < 0.5) continue;
        const q = [a, b, c].flatMap((v) => [
          p[v]! + t.tx * TILE,
          p[v + 1]! + tile.base,
          p[v + 2]! + t.tz * TILE,
        ]);
        const i = this.tri.length;
        this.tri.push(...q);
        const cell = (v: number): number => Math.floor(v / CELL);
        for (let u = cell(Math.min(q[0]!, q[3]!, q[6]!)); u <= cell(Math.max(q[0]!, q[3]!, q[6]!)); u++)
          for (let w = cell(Math.min(q[2]!, q[5]!, q[8]!)); w <= cell(Math.max(q[2]!, q[5]!, q[8]!)); w++) {
            const key = u * 100003 + w;
            const l = this.cells.get(key);
            if (l) l.push(i);
            else this.cells.set(key, [i]);
          }
      }
    }
  }
  /** How far the nearest deck lies above or below (x, y, z). */
  off(x: number, y: number, z: number): number {
    let best = Infinity;
    const T = this.tri;
    for (const i of this.cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) ?? []) {
      const [ax, az, bx, bz, cx, cz] = [T[i]!, T[i + 2]!, T[i + 3]!, T[i + 5]!, T[i + 6]!, T[i + 8]!];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
      best = Math.min(best, Math.abs(u * T[i + 1]! + v * T[i + 4]! + (1 - u - v) * T[i + 7]! - y));
    }
    return best;
  }
}

describe.skipIf(!hasPilot)('people on bridges', () => {
  it('have something under their feet', async () => {
    const D = new Decks();
    const { sys } = await pilotSim(Date.UTC(2026, 6, 15, 13), { vehicles: 50, peds: 50, parked: 0 }, ['solids']); // prettier-ignore
    const pd = sys('peds');
    const net = pd.data.net;
    const S = pd.solids;
    const L = pd.links;
    const pt = new Float64Array(5);
    const mid = new Float64Array(5);
    const bad = new Map<string, { n: number; mid: number; at: string }>();
    let [all, air, middle] = [0, 0, 0];
    const none = (x: number, y: number, z: number): boolean =>
      y - pilotGround(x, z) > NEAR_M && D.off(x, y, z) > NEAR_M;
    for (let e = 0; e < net.edgeFrom.length; e++) {
      if (net.edgeFlags[e] & EDGE_TUNNEL || !(net.vy[net.vertStart[e]] > 0 || net.vy[net.vertStart[e + 1] - 1] > 0)) continue; // prettier-ignore
      const side = pd.data.side[e];
      for (const sign of side ? [1, -1] : [1])
        for (let q = 1; q < L.length[2 * e]; q += 2) {
          linkPoint(net, L, 2 * e, q, side * sign, 0, mid);
          if (!(mid[1]! > 0)) continue;
          for (const off of [0, -0.45, 0.45]) {
            linkPoint(net, L, 2 * e, q, side * sign + off * pd.data.width[e], 0, pt);
            // as far to that side as the walls let them walk
            let [x, z] = [mid[0]!, mid[2]!];
            for (let k = 1; k <= 10; k++) {
              const [tx, tz] = [
                mid[0]! + ((pt[0]! - mid[0]!) * k) / 10,
                mid[2]! + ((pt[2]! - mid[2]!) * k) / 10,
              ];
              if (S.push(x, z, tx, tz, 0.3, mid[1]!)) break;
              [x, z] = [tx, tz];
            }
            all++;
            if (!none(x, mid[1]!, z)) continue;
            air++;
            if (!off) middle++;
            const key = `e${e} cls${net.edgeCls[e]} w${pd.data.width[e].toFixed(1)} side${side.toFixed(1)} fl${net.edgeFlags[e]}`;
            const b = bad.get(key) ?? { n: 0, mid: 0, at: '' };
            b.n++;
            if (!off) b.mid++;
            b.at = `${x.toFixed(0)},${z.toFixed(0)} y${mid[1]!.toFixed(1)} g${pilotGround(x, z).toFixed(1)} deck${D.off(x, mid[1]!, z).toFixed(1)}`;
            bad.set(key, b);
          }
        }
    }
    if (process.env.SHOW) {
      for (const [k, b] of [...bad].sort((a, b) => b[1].n - a[1].n).slice(0, 70)) console.log('AIR', b.n, 'mid', b.mid, k, b.at); // prettier-ignore
      console.log('AIR', bad.size, 'walkways', all, 'places', air, 'in the air', middle, 'in the middle');
    }
    expect(all).toBeGreaterThan(500);
    // (what is left, place by place: docs/m9-todo.md; it was 4,320, and 219 on half the ground: ring 1)
    expect(air).toBeLessThanOrEqual(330);
    expect(middle).toBeLessThanOrEqual(85);
  }, 240_000);
});
