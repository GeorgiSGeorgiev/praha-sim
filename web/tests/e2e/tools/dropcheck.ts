// Where cars would fall: every lane and every turn of the city, driven metre by metre over the drawn
// ground. A place is listed where the height drawn drops or rises steeper than any street (a car going down
// a quay wall beside a bridgehead), before the renderer smooths steps (agents/step-ease.ts).
//   npx vite build --ssr tests/e2e/tools/dropcheck.ts --outDir <dir> --emptyOutDir; node <dir>/dropcheck.js [base] [rows]
import type { DataIndex } from '../../../src/data/catalog';
import { decodeContainer, fetchBinary, fetchJson, maybeGunzip } from '../../../src/data/decode';
import { parseTile } from '../../../src/data/tile';
import { onGround } from '../../../src/render/agents/on-ground';
import { ROAD_LIFT } from '../../../src/render/surface';
import { addStepCuts } from '../../../src/render/worker/terrain-steps';
import { heightAt, terrainGrid, type TerrainGrid } from '../../../src/render/worker/terrain-mesh';
import { decodeNetwork, EDGE_TUNNEL } from '../../../src/sim/data/network';
import { Junctions } from '../../../src/sim/traffic/junctions';
import { buildLinks, heightOf, linkPoint, NEAR_LEN, VF_UNDER } from '../../../src/sim/traffic/links';
import { TurnPath } from '../../../src/sim/traffic/path';

const base = process.argv[2] ?? 'http://localhost:4173/';
const rows = +(process.argv[3] ?? 40);
/** A step (m) over one metre driven. */
const STEP_M = 0.9;
/** agent-layer.ts DIP_MAX_M: a height at most this far under the ground is lifted onto it. */
const DIP_MAX_M = 2.5;

const index = await fetchJson<DataIndex>(`${base}data/index.json`);
const net = decodeNetwork(
  await fetchBinary(`${base}data/${(index.globals as Record<string, string>).network}`),
);
const grids = new Map<string, { g: TerrainGrid; base: number }>();
const want = [...index.tiles];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let t = want.pop(); t; t = want.pop()) {
      const p = index.tilePath.replace('{lod}', '0').replace('{tx}', `${t.tx}`).replace('{tz}', `${t.tz}`);
      const tile = parseTile(decodeContainer(await maybeGunzip(await fetchBinary(`${base}data/${p}`))));
      const g = terrainGrid(tile);
      addStepCuts(tile.lines, g);
      grids.set(`${t.tx},${t.tz}`, { g, base: tile.base });
    }
  }),
);
const T = index.tileSize;
function ground(x: number, z: number): number {
  const [tx, tz] = [Math.floor(x / T), Math.floor(z / T)];
  const t = grids.get(`${tx},${tz}`);
  return t ? t.base + heightAt(t.g, x - tx * T, z - tz * T) + ROAD_LIFT : NaN;
}

const L = buildLinks(net);
const J = new Junctions(net, L);
const path = new TurnPath(net, L, J);
const pt = new Float64Array(NEAR_LEN);
const found: {
  x: number;
  z: number;
  step: number;
  l: number;
  n: number;
  draped: number;
  mid: number;
  off: number;
  cls: number;
  lat: number;
}[] = [];
const mp = new Float64Array(NEAR_LEN);
let metres = 0;
function drawn(): number {
  const y = pt[1]!;
  const g = ground(pt[0]!, pt[2]!);
  if (Number.isNaN(y)) return onGround(g, heightOf(pt));
  return g > y && g - y < DIP_MAX_M ? g : y;
}
function drive(l: number, n: number, lane: number, from: number, to: number): void {
  let was = NaN;
  let wasMid = NaN;
  for (let s = from; s <= to; s += 1) {
    const lat = L.offset0[l]! + lane * 3.2;
    path.point(l, s, lat, lane, lat, 0, -1, n, pt);
    const y = drawn();
    linkPoint(net, L, l, Math.min(s, L.length[l]!), 0, 0, mp);
    const mid = ground(mp[0]!, mp[2]!);
    metres++;
    if (Math.abs(y - was) > STEP_M)
      found.push({
        x: pt[0]!,
        z: pt[2]!,
        step: y - was,
        l,
        n,
        draped: Number.isNaN(pt[1]!) ? 1 : 0,
        mid: mid - wasMid,
        off: y - mid,
        cls: net.edgeCls[l >> 1]!,
        lat,
      });
    was = y;
    wasMid = mid;
  }
}
/** In a tunnel or its cutting: portal-mask.ts rules there. */
function tunnel(l: number): boolean {
  let under = (net.edgeFlags[l >> 1]! & EDGE_TUNNEL) !== 0;
  for (let v = net.vertStart[l >> 1]!; v < net.vertStart[(l >> 1) + 1]!; v++)
    under ||= (net.vflags[v]! & VF_UNDER) !== 0;
  return under;
}
for (let l = 0; l < L.n; l++) {
  if (!L.valid[l] || tunnel(l)) continue;
  const len = L.length[l]!;
  for (let lane = 0; lane < L.lanes[l]!; lane++) drive(l, -1, lane, 0, len);
  for (let k = L.outStart[L.to[l]!]!; k < L.outStart[L.to[l]! + 1]!; k++) {
    const n = L.outList[k]!;
    if (n === (l ^ 1) || !L.valid[n] || tunnel(n)) continue;
    for (let lane = 0; lane < L.lanes[l]!; lane++) drive(l, n, lane, Math.max(0, len - 14), len + 14);
  }
}
// one row per place (20 m)
const seen = new Set<string>();
const places = found
  .sort((a, b) => Math.abs(b.step) - Math.abs(a.step))
  .filter((f) => {
    const k = `${Math.round(f.x / 20)},${Math.round(f.z / 20)}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
console.log(JSON.stringify({ km: Math.round(metres / 1000), steps: found.length, places: places.length }));
for (const f of places.slice(0, rows)) console.log(`${f.x.toFixed(0)},${f.z.toFixed(0)} step ${f.step.toFixed(1)} link ${f.l} next ${f.n} cls ${f.cls} lat ${f.lat.toFixed(1)} mid ${f.mid.toFixed(1)} off ${f.off.toFixed(1)} ${f.draped ? 'on the ground' : 'on a deck'}`); // prettier-ignore
