// Deadlocks from random seeds (M9 round 1, traffic step 8): hundreds of crowded junctions (tests/unit/sim/crowd.ts: a
// handful of vehicles from every side, the exits shut for a while), each until everybody is through. One row per kind of
// junction. What fails here becomes a scene in tests/unit/sim/jam-scenes.test.ts.
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/crowdfuzz.ts --outDir <dir> --emptyOutDir
//   node <dir>/crowdfuzz.js <kind> [seeds=200] [first=0]
import { crowd, type Crowd } from '../../unit/sim/crowd';
import { KINDS } from './crowdfuzz-kinds';

/** Standing longer than this at a junction whose exits are open is a failure (s; two rounds of its lights). */
const LONG_S = 150;
const [kind = 'plain', n = '200', first = '0'] = process.argv.slice(2);
const spec = KINDS[kind]!;
const [never, hit, bad, folk]: string[][] = [[], [], [], []];
const stood: number[] = [];
let [secs, rings, gone] = [0, 0, 0];
const knots = { knots: 0, out: 0, none: 0, vain: 0, moves: 0, states: 0 };
for (let seed = Number(first); seed < Number(first) + Number(n); seed++) {
  const r = crowd({ most: 400, ...spec, seed });
  secs += r.secs;
  rings += r.t.jams.rings;
  const k = r.t.sys['jams']!.untangle.n;
  for (const q of Object.keys(knots) as (keyof typeof knots)[])
    knots[q] = q === 'states' ? Math.max(knots[q], k[q]) : knots[q] + k[q];
  stood.push(r.stood);
  if (!r.over || r.stood > LONG_S) never!.push(`${seed}${r.over ? '~' : ''}`);
  if (process.env.WHO && !r.over) console.log(`  #${seed} ${left(r)}`);
  if (r.deep > 0.05) hit!.push(`${seed}:${r.deep.toFixed(2)} ${r.pair}`);
  if (r.bad) bad!.push(`${seed}:${r.bad}`);
  if (r.bad.includes('taken')) gone++;
  if (r.person > 0.1) folk!.push(`${seed}:${r.person.toFixed(2)}`);
}
/** Who is still there at the end, why, and whom they wait for (their number, or p: a person). */
function left(r: Crowd): string {
  const { V, w, mine } = r.t;
  const name = (slot: number): string => {
    const m = mine.find((q) => V.slot[q.i] === slot);
    return m ? `${m.id}` : slot < 0 ? '-' : `p${slot}`;
  };
  return mine
    .filter((m) => V.alive[m.i] && w.agents.id[V.slot[m.i]!] === m.id && V.stopT[m.i]! > 20)
    .map((m) => {
      const o = V.slot[m.i]! * 4;
      const P = w.agents.pos;
      return `${m.id}k${V.kind[m.i]}(${(P[o]! - 750).toFixed(0)},${(P[o + 2]! - 750).toFixed(0)},${(P[o + 3]! * 57.3).toFixed(0)}°)why${V.why[m.i]}>${name(V.whySlot[m.i]!)} ${V.stopT[m.i]!.toFixed(0)}s`;
    })
    .join(' ');
}
stood.sort((a, b) => a - b);
const at = (q: number): string => stood[Math.min(stood.length - 1, Math.floor(q * stood.length))]!.toFixed(0);
const some = (a: string[], k: number): string => `${a.length} ${a.slice(0, k).join(' | ')}`;
console.log(
  [
    `${kind} ${n} runs ${(secs / 3600).toFixed(1)} h, mean ${(secs / Number(n)).toFixed(0)} s; rings ${rings}; groups ${JSON.stringify(knots)}; stood p50/p90/max ${at(0.5)} ${at(0.9)} ${at(1)}; taken away ${gone}`,
    `  NOT THROUGH ${some(never!, 30)}`,
    `  CONTACT ${some(hit!, 5)}`,
    `  BAD ${some(bad!, 4)}`,
    `  PEOPLE ${some(folk!, 8)}`,
  ].join('\n'),
);
