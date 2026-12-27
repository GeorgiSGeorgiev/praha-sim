// How long do the people of a street event wait until the traffic has left their ground, and what holds it up?
// (M9 part 13: Masopust once stood 150 s behind cars that never got away.) In Node (no GPU): the real SimCore on the
// built data, one event after another. One row per event: the seconds until the people come (or until "action" of a
// chase), and for those that take long the vehicles that stood on the ground, with their cause (traffic/vehicles.ts WHY_*).
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/eventwait.ts --outDir <dir> --emptyOutDir
//   node <dir>/eventwait.js ["part of an id …"] [part=0/1] [base=http://localhost:4173/]
// Env: HALF=200 (half the side of the view in m), EVERY=5 (tell what stands there every so many seconds), H=14 (hour), SEED=1, MOST=170 (seconds watched), LONG=40 (tell what stood there from this wait on).
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { FLAG_PARKED, PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { isRoadVehicle } from '../../../src/sim/events/chase';
import type { StreetEventDef } from '../../../src/core/street-events';

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const [ids = 'protest march street film', partArg = '0/1', base = 'http://localhost:4173/'] =
  process.argv.slice(2);
const env = (k: string, d: number): number => Number(process.env[k] ?? d);
const [part, parts] = partArg.split('/').map(Number) as [number, number];
const [MOST, LONG, WARM] = [env('MOST', 170), env('LONG', 40), 300];

const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);
const file = (await (await fetch(url('cityEvents')!)).json()) as { events: StreetEventDef[] };
const wanted = file.events.filter((e) => ids.split(' ').some((p) => e.id.includes(p)));

/** What stands on the ground of the event, and why. */
function standing(core: SimCore, tr: any, d: StreetEventDef): string[] {
  const A: any = core.world!.agents;
  const V = tr.veh;
  const c = d.course;
  const p: number[] = [];
  if (c) for (let k = 0; k < Math.min(c.length, 4 * 40); k += 4) p.push(c[k]!, c[k + 1]!);
  else
    p.push(
      ...((d.track ? d.track.filter((_, k) => k % 3 !== 2) : d.kind === 'film' ? d.ground : d.stand) ?? []),
    );
  const out: string[] = [];
  const list: number[] = [];
  for (let s = 0; s < A.count; s++) {
    if (!A.owner[s] || !isRoadVehicle(A.kind[s]) || A.flags[s] & FLAG_PARKED) continue;
    const [x, z] = [A.pos[s * 4], A.pos[s * 4 + 2]];
    for (let k = 0; k < p.length; k += 2)
      if (Math.hypot(p[k]! - x, p[k + 1]! - z) < 5) {
        list.push(s);
        break;
      }
  }
  // ... and whom those wait for
  const own = list.length;
  for (let q = 0; q < list.length; q++) {
    const s = list[q]!;
    let i = -1;
    for (let j = 0; j < V.n; j++) if (V.alive[j] && V.slot[j] === s) i = j;
    const L = tr.links;
    const C = tr.closed;
    const by = i >= 0 ? V.whySlot[i] : A.waitFor[s];
    if (by >= 0 && !list.includes(by) && list.length < 40) list.push(by);
    const l = i >= 0 ? V.link[i] : -1;
    const at = [A.pos[s * 4], A.pos[s * 4 + 2], A.pos[s * 4 + 3] * 57.3].map((v) => v.toFixed(0)).join();
    out.push(
      `${q < own ? '' : '  <- '}s${s} k${A.kind[s]} (${at}) ` +
        (i < 0
          ? `not traffic, waits for ${by}`
          : `l${l} ${V.s[i].toFixed(0)}/${L.length[l].toFixed(0)} n${V.next[i]} why${V.why[i]}>${by} st${V.stopT[i].toFixed(0)} man${V.man[i]} park${V.park[i]} shut${C.b0[l] < 1e9 ? `${C.b0[l].toFixed(0)}-${C.b1[l].toFixed(0)}` : '-'} turn${C.turnT[i].toFixed(0)}`),
    );
  }
  return out;
}

for (let k = part; k < wanted.length; k += parts) {
  const d = wanted[k]!;
  const core = new SimCore(createSystems);
  const keys = [
    'network',
    'transit',
    'macro',
    'peds',
    'logistics',
    'kerbs',
    'solids',
    'cycling',
    'cityEvents',
  ];
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: env('SEED', 1),
    budget: { vehicles: 2500, peds: 300, parked: 2000 },
    data: Object.fromEntries(keys.map((q) => [q, url(q)])) as any,
    time: Date.UTC(2026, 9, 14, env('H', 14) - 2, 0, 0),
    speed: 1,
  });
  const [x, z, h] = [d.course?.[0] ?? d.x, d.course?.[1] ?? d.z, env('HALF', 200)];
  await core.handle({
    t: 'jump',
    view: {
      poly: [x - h, z - h, x + h, z - h, x + h, z + h, x - h, z + h],
      camX: x,
      camZ: z,
      camY: 200,
      draw: 400,
    },
  });
  const sys = (n: string): any => (core as any).systems.find((s: any) => s.name === n);
  const tr = sys('traffic');
  let begun = -1;
  let came = -1;
  let who: string[] = [];
  for (let tick = 0; tick < WARM + MOST * 10 && came < 0; tick++) {
    if (tick === WARM) await core.handle({ t: 'cityEvent', id: d.id });
    const m = core.step(100, () => performance.now());
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    if (tick <= WARM || tick % 10) continue;
    const row = core.world!.events.list().find((e: any) => e.def === d.id) as any;
    if (!row) continue;
    if (begun < 0) begun = tick;
    if (row.chase ? row.chase.t >= 0 : row.items[1] > 0) came = tick;
    if (tick - begun === LONG * 10) who = standing(core, tr, d);
    if (env('EVERY', 0) && came < 0 && (tick - begun) % (env('EVERY', 0) * 10) === 0)
      for (const w of standing(core, tr, d)) console.log(`t${(tick - begun) / 10} ${w}`);
  }
  if (came < 0 && env('EVERY', 0)) {
    // the jams being cleared then
    console.log(
      JSON.stringify(tr.jams.jams),
      JSON.stringify(tr.jams.untangle.runs.map((r: any) => ({ ...r, moves: r.moves.length }))),
    );
  }
  const wait = begun < 0 ? null : came < 0 ? `over ${MOST}` : (came - begun) / 10;
  console.log(JSON.stringify({ id: d.id, wait }));
  for (const w of who) console.log(`    ${w}`);
}
