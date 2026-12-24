// Every walkway's middle must be free of walls (sim/peds/solids.ts): the ones that are not, worst first.
//   npx vite build --ssr tests/e2e/tools/midfree.ts --outDir <dir> --emptyOutDir; node <dir>/midfree.js [base]
import { fetchBinary, fetchJson } from '../../../src/data/decode';
import { decodePeds, WALK } from '../../../src/sim/data/peds';
import { EDGE_TUNNEL } from '../../../src/sim/data/network';
import { buildLinks, linkPoint } from '../../../src/sim/traffic/links';
import { Solids, type SolidsFile } from '../../../src/sim/peds/solids';

const base = process.argv[2] ?? 'http://localhost:4173/';
const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const d = decodePeds(await fetchBinary(`${base}data/${index.globals.peds}`));
const S = new Solids(await fetchJson<SolidsFile>(`${base}data/${index.globals.solids}`));
const L = buildLinks(d.net);
const pt = new Float64Array(5);
const out: { e: number; cls: number; bad: number; n: number; x: number; z: number; y: number }[] = [];
for (let e = 0; e < d.net.edgeFrom.length; e++) {
  if (d.net.edgeFlags[e]! & EDGE_TUNNEL || d.net.edgeCls[e] === WALK.crossing) continue;
  for (const sign of d.side[e] ? [1, -1] : [1]) {
    let [px, pz] = [NaN, NaN];
    let bad = 0;
    let at = [0, 0, 0];
    let n = 0;
    for (let s = 0; s <= L.length[2 * e]!; s += 0.5, n++) {
      linkPoint(d.net, L, 2 * e, s, d.side[e]! * sign, 0, pt);
      const shut = S.push(pt[0]!, pt[2]!, pt[0]!, pt[2]!, 0.2, pt[1]!);
      if (px === px && (shut || S.between(px, pz, pt[0]!, pt[2]!, pt[1]!))) {
        if (!bad) at = [pt[0]!, pt[2]!, pt[1]!];
        bad++;
      }
      [px, pz] = [pt[0]!, pt[2]!];
    }
    if (bad) out.push({ e, cls: d.net.edgeCls[e]!, bad, n, x: at[0]!, z: at[1]!, y: at[2]! });
  }
}
const by: Record<number, number> = {};
for (const o of out) by[o.cls] = (by[o.cls] ?? 0) + 1;
console.log(JSON.stringify({ edges: d.net.edgeFrom.length, blocked: out.length, byType: by }));
out.sort((a, b) => b.bad - a.bad);
for (const o of out.slice(0, 40)) console.log(`e${o.e} cls${o.cls} ${o.bad}/${o.n} at ${o.x.toFixed(1)},${o.z.toFixed(1)} y${o.y.toFixed(1)} side${d.side[o.e]} w${d.width[o.e]!.toFixed(1)}`); // prettier-ignore
