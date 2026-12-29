// Long runs of the real city in heavy traffic (M9 round 1): does anything stay stuck, touch, or vanish? In Node
// (no GPU), the real SimCore on the built data, watched from outside (tests/lib/citywatch.ts: the overlap check
// takes the drawn models, not the driving code's shapes). One JSON row per place.
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/longrun.ts --outDir <dir> --emptyOutDir
// (one place for each process: the preview server closes the connection meanwhile, and the next place runs without its trams)
//   node <dir>/longrun.js [places "x,z;x,z"] [ticks=6000] [part=0/1] [base=http://localhost:4173/]
// Env: WHO=id (follow one vehicle; -link: whoever is on that link), CHAIN=link (whom its first vehicle waits for),
// TRIPS=0 (drivers without a goal), SEED=1, DENS=2 (traffic over the measured one), H=17 (hour), SPEED=1, ROWS=6 examples, PEDS=1500, VEH=2500.
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { CityWatch } from '../../lib/citywatch';
import { RingWatch } from '../../lib/ringwatch';

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const [
  placesArg = '-490,161;482,727;-460,757;900,500;-1060,60;150,-350;600,900;-700,420',
  ticksArg = '6000',
  partArg = '0/1',
  base = 'http://localhost:4173/',
] = process.argv.slice(2);
const env = (k: string, d: number): number => Number(process.env[k] ?? d);
const HOUR = env('H', 17);
const TICKS = Number(ticksArg);
const [part, parts] = partArg.split('/').map(Number) as [number, number];
const HALF_M = 200;
/** WHO=id: what the vehicle with this id does, twice a second, to the error output. */
const WHO = env('WHO', 0);
let last = '';
function follow(core: SimCore, tr: any, tick: number): void {
  const A: any = core.world!.agents;
  const [V, L] = [tr.veh, tr.links];
  for (let i = 0; i < V.n; i++) {
    const s = V.slot[i];
    const l = V.link[i];
    if (!V.alive[i] || (WHO < 0 ? l !== -WHO : A.id[s] !== WHO)) continue;
    const row = [
      `l${l} s${V.s[i].toFixed(1)}/${L.length[l].toFixed(1)} lane${V.lane[i]}/${L.lanes[l]} lat${V.lat[i].toFixed(2)}`,
      `own${tr.path.laneLat(l, V.lane[i], V.s[i]).toFixed(2)} at ${A.pos[s * 4].toFixed(1)},${A.pos[s * 4 + 2].toFixed(1)}`,
      `h${(A.pos[s * 4 + 3] * 57.3).toFixed(0)} man${V.man[i]} why${V.why[i]} by${V.whySlot[i]} far${V.far[i]} lvl${A.level[s]} #${A.id[s]}`,
    ].join(' ');
    if (row !== last) console.error(`t${tick / 10} v${V.v[i].toFixed(1)} ${row}`);
    last = row;
  }
}
/** CHAIN=link: every few seconds whom the first vehicle on that link waits for, whom that one waits for, and so on. */
const CHAIN = env('CHAIN', 0);
function chain(core: SimCore, tr: any, tick: number): void {
  const A: any = core.world!.agents;
  const [V, L] = [tr.veh, tr.links];
  let i = -1;
  for (let j = 0; j < V.n; j++) if (V.alive[j] && V.link[j] === CHAIN && (i < 0 || V.s[j] > V.s[i])) i = j;
  if (i < 0 || V.stopT[i] < 3) return;
  const seen = new Set<number>();
  const row: string[] = [];
  while (i >= 0 && !seen.has(i)) {
    seen.add(i);
    const s = V.slot[i];
    row.push(
      `#${A.id[s]} k${A.kind[s]} l${V.link[i]} ${V.s[i].toFixed(1)}/${L.length[V.link[i]].toFixed(1)} (${A.pos[s * 4].toFixed(1)},${A.pos[s * 4 + 2].toFixed(1)}) v${V.v[i].toFixed(1)} n${V.next[i]} man${V.man[i]} wt${V.wait[i].toFixed(0)} st${V.stopT[i].toFixed(0)} why${V.why[i]}`,
    );
    let by = V.whySlot[i];
    i = -1;
    // on through trams and buses too (what holds them: transit/state.ts)
    for (let n = 0; by >= 0 && i < 0 && n < 6; n++) {
      for (let j = 0; j < V.n; j++) if (V.alive[j] && V.slot[j] === by) i = j;
      if (i >= 0) break;
      const T = (core as any).systems.find((x: any) => x.name === 'transit');
      const k = T.sectionKey(by);
      const on = k >= 0 ? ` hold${T.holdWhy[k]} for${T.heldT[k]} lag${T.lag[k].toFixed(0)}` : '';
      row.push(
        `#${A.id[by]} k${A.kind[by]} (${A.pos[by * 4].toFixed(1)},${A.pos[by * 4 + 2].toFixed(1)}) h${(A.pos[by * 4 + 3] * 57.3).toFixed(0)}${on}`,
      );
      by = k >= 0 ? T.heldBy[k] : A.waitFor[by];
    }
  }
  console.error(`t${tick / 10} ${row.join(' <- ')}`);
}
/** SPOT=x,z,r,from,to[,every]: everything within r m of a place from second `from` to `to`, to the error output. */
const SPOT = (process.env.SPOT ?? '').split(',').map(Number);
function spot(core: SimCore, tr: any, tick: number): void {
  const [x, z, r, from, to, every = 5] = SPOT as [number, number, number, number, number, number?];
  if (tick < from * 10 || tick > to * 10 || tick % every) return;
  const A: any = core.world!.agents;
  const V = tr.veh;
  const T = (core as any).systems.find((s: any) => s.name === 'transit');
  const of = new Map<number, number>();
  for (let i = 0; i < V.n; i++) if (V.alive[i]) of.set(V.slot[i], i);
  for (let s = 0; s < A.count; s++) {
    if (!A.id[s] || Math.hypot(A.pos[s * 4] - x, A.pos[s * 4 + 2] - z) > r) continue;
    const i = of.get(s);
    const k = i === undefined ? T.sectionKey(s) : -1;
    const own =
      i !== undefined
        ? `l${V.link[i]} s${V.s[i].toFixed(1)}/${tr.links.length[V.link[i]].toFixed(0)} n${V.next[i]} why${V.why[i]}>${V.whySlot[i] >= 0 ? A.id[V.whySlot[i]] : '-'} obs${V.obs[i].toFixed(1)} man${V.man[i]} st${V.stopT[i].toFixed(0)} close${V.close[i]} park${V.park[i]}`
        : k >= 0
          ? `transit${k} hold${T.holdWhy[k]} by${T.heldBy[k] >= 0 ? A.id[T.heldBy[k]] : T.heldBy[k]} for${T.heldT[k]} lag${T.lag[k].toFixed(0)}`
          : `flags${A.flags[s]}`;
    console.error(
      `t${tick / 10} #${A.id[s]} k${A.kind[s]} (${A.pos[s * 4].toFixed(2)},${A.pos[s * 4 + 2].toFixed(2)},${(A.pos[s * 4 + 3] * 57.3).toFixed(0)}) v${A.vel[s].toFixed(1)} ${own}`,
    );
  }
}
/** The longest any tram or bus was held in one go (ticks), and where. */
let longHeld: { t: number; at: string } = { t: 0, at: '' };
function held(core: SimCore): void {
  const T = (core as any).systems.find((s: any) => s.name === 'transit');
  for (let i = 0; i < T.activeN; i++) {
    const k = T.active[i];
    const slot = T.slots[k * 5];
    if (slot < 0 || T.heldT[k] <= longHeld.t) continue;
    const P = core.world!.agents.pos;
    const by = T.heldBy[k];
    longHeld = {
      t: T.heldT[k],
      at: `${P[slot * 4]!.toFixed(0)},${P[slot * 4 + 2]!.toFixed(0)} why${T.holdWhy[k]} by k${by >= 0 ? core.world!.agents.kind[by] : by}`,
    };
  }
}
/** The first ticks (seeding) are not judged. */
const WARM = 200;

const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);

const all = placesArg.split(';').map((p) => p.split(',').map(Number) as [number, number]);
for (let pi = part; pi < all.length; pi += parts) {
  const [x, z] = all[pi]!;
  const core = new SimCore(createSystems);
  longHeld = { t: 0, at: '' };
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: env('SEED', 1),
    budget: { vehicles: env('VEH', 2500), peds: env('PEDS', 1500), parked: 2000 },
    data: Object.fromEntries(
      ['network', 'transit', 'macro', 'peds', 'logistics', 'kerbs', 'solids', 'cycling'].map((k) => [
        k,
        url(k),
      ]),
    ) as any,
    time: Date.UTC(2026, 11, 16, HOUR - 1, 0, 0),
    speed: env('SPEED', 1),
  });
  const h = HALF_M;
  await core.handle({
    t: 'jump',
    view: {
      poly: [x - h, z - h, x + h, z - h, x + h, z + h, x - h, z + h],
      camX: x,
      camZ: z,
      camY: 250,
      draw: 400,
    },
  });
  const tr = (core as any).systems.find((s: any) => s.name === 'traffic');
  const D = tr.window.demand;
  const dens = D.density.bind(D);
  const DENS = env('DENS', 2);
  D.density = (l: number, hour: number) => dens(l, hour) * DENS;
  tr.window.tripsOf((core as any).world).on = env('TRIPS', 1) !== 0;
  let watch: CityWatch | null = null;
  let rings: RingWatch | null = null;
  let ms = 0;
  for (let tick = 0; tick < TICKS; tick++) {
    const t0 = performance.now();
    const m = core.step(100, () => performance.now());
    if (tick >= WARM) ms += performance.now() - t0;
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    if (tick === WARM) {
      watch = new CityWatch(core, [x - h, z - h, x + h, z + h]);
      rings = new RingWatch(core, [x - h, z - h, x + h, z + h]);
    }
    watch?.tick();
    rings?.tick();
    if (process.env.SPOT) spot(core, tr, tick);
    if (WHO && tick % 5 === 0) follow(core, tr, tick);
    if (CHAIN && tick % env('EVERY', 40) === 0) chain(core, tr, tick);
    if (tick % 10 === 0) held(core);
  }
  const st = tr.stats();
  const tt = (core as any).systems.find((s: any) => s.name === 'transit');
  const ts = tt.stats();
  const lags = Array.from(tt.active.subarray(0, tt.activeN) as Int32Array)
    .filter((k) => tt.hasDrawn[k])
    .map((k) => tt.lag[k] as number)
    .sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      at: [x, z],
      seed: env('SEED', 1),
      tickMs: +(ms / (TICKS - WARM)).toFixed(2),
      veh: st.vehicles,
      jams: [st.jams, st.jamsKnots, st.jamsUntangled, st.fairTurns],
      stuckNow: [st.stuck, st.stuckLongest, st.stuckRemoved],
      ...watch!.report(env('ROWS', 6)),
      roundabouts: rings!.report(),
      ringStood: rings!.inside,
      transit: {
        drawn: lags.length,
        held: `${longHeld.t / 10} s at ${longHeld.at}`,
        lagP50: Math.round(lags[lags.length >> 1] ?? 0),
        lagMax: Math.round(lags[lags.length - 1] ?? 0),
        ...Object.fromEntries(
          Object.entries(ts).filter(([k]) => /^(lost|tramWaits|redRuns|coll|boxW)/.test(k)),
        ),
      },
      sim: Object.fromEntries(
        Object.entries(st).filter(([k]) =>
          /^(jam|deadlock|collisions|leftUnseen|group|trip|streets|stuck)/.test(k),
        ),
      ),
    }),
  );
}
