// Vehicles the police stop, and other things that stand in the way, in the real city (fix-up of M9 round 1, point 2): is a
// police car there whenever one stands stopped, how many cars wait behind it, and for how long? In Node, on the built data.
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/policestops.ts --outDir <dir> --emptyOutDir
//   node <dir>/policestops.js "x,z;x,z" [seeds=1,2] [base=http://localhost:4173/]
// Env: MODE=stop|crash|bin (what stands), KIND=tractor, SECS=420, H=9, DENS=1 (traffic over the measured one), TRACE=1.
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { KIND } from '../../../src/sim/kinds';
import { PROTOCOL_VERSION } from '../../../src/sim/protocol';

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const [placesArg = '283.8,-640.7', seedsArg = '1', base = 'http://localhost:4173/'] = process.argv.slice(2);
const env = (k: string, d: number): number => Number(process.env[k] ?? d);
const MODE = process.env.MODE ?? 'stop';
const SECS = env('SECS', 420);
const HALF_M = 200;
const WARM_S = 40;
/** A police car this near a stopped vehicle, standing, is with it (m). */
const WITH_M = 45;
const HEAVY = new Set<number>([KIND.tractor, KIND.truck18, KIND.truck35, KIND.van]);

const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);
const FILES = ['network', 'transit', 'macro', 'peds', 'logistics', 'kerbs', 'solids', 'cycling'];

async function run(x: number, z: number, seed: number): Promise<void> {
  const core = new SimCore(createSystems);
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed,
    budget: { vehicles: 2500, peds: env('PEDS', 600), parked: 2000 },
    data: Object.fromEntries(FILES.map((k) => [k, url(k)])) as any,
    time: Date.UTC(2026, 11, 16, env('H', 9) - 1, 0, 0),
    speed: 1,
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
  D.density = (l: number, hour: number) => dens(l, hour) * env('DENS', 1);
  const A = core.world!.agents;
  let stood = 0;
  let withPolice = 0;
  let most = 0;
  let longest = 0;
  let sumWait = 0;
  let at = '';
  let begun = false;

  const behind = new Set<number>();
  const seen = new Set<number>();
  const stops = { asked: 0, inView: 0 };
  for (let tick = 0; tick < (WARM_S + SECS) * 10; tick++) {
    const m = core.step(100, () => performance.now());
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    const V = tr.veh;
    // (no room there this moment: again a little later, a little further on)
    if (MODE === 'stop' && tick >= WARM_S * 10 && tick % 50 === 0) {
      // a stream of wanted lorries and vans: one that comes in from out of view, every few seconds
      for (let i = 0; i < V.n; i++) {
        if (!V.alive[i] || V.keep[i] || V.hold[i] !== Infinity || !HEAVY.has(V.kind[i])) continue;
        const o = V.slot[i] * 4;
        if (seen.has(A.id[V.slot[i]]!) || !core.world!.window.hidden(A.pos[o]!, A.pos[o + 2]!)) continue;
        if (Math.hypot(A.pos[o]! - x, A.pos[o + 2]! - z) > HALF_M + 150) continue;
        seen.add(A.id[V.slot[i]]!);
        tr.response.enforcement.order(core.world, V, i, tr.stepper.t);
        stops.asked++;
        break;
      }
    }
    if (MODE !== 'stop' && tick >= WARM_S * 10 && !begun && tick % 10 === 0) {
      const kind = (KIND as any)[process.env.KIND ?? (MODE === 'bin' ? 'garbage' : 'tractor')];
      const at0 = tr.counters.spawnedByEditor;
      const turn = (tick / 10) * 2.4;
      const [ax, az] = [
        x + Math.cos(turn) * (tick / 10 - WARM_S) * 2,
        z + Math.sin(turn) * (tick / 10 - WARM_S) * 2,
      ];
      if (MODE === 'crash') await core.handle({ t: 'accident', x, z } as any);
      else await core.handle({ t: 'spawn', kind, x: ax, z: az } as any);
      begun = MODE === 'crash' || tr.counters.spawnedByEditor > at0;
      if (!begun && tick > (WARM_S + 60) * 10)
        return console.log(JSON.stringify({ at: [x, z], seed, none: true }));
    }
    if (tick <= WARM_S * 10 || tick % 10) continue;
    // the ones that stand held (a scene, bins), and who waits behind them, straight or behind others
    const bySlot = new Map<number, number>();
    const root = new Set<number>();
    for (let i = 0; i < V.n; i++) if (V.alive[i]) bySlot.set(V.slot[i], i);
    const held = new Set<number>();
    for (const q of tr.response.scenes.list) if (q.type === 2) held.add(q.slots[0]);
    for (const [slot, i] of bySlot) {
      const mine =
        MODE === 'stop'
          ? held.has(slot) && V.hold[i] - V.s[i] < 4
          : MODE === 'crash'
            ? V.crash[i] > 0
            : V.kind[i] === KIND.garbage;
      if (mine && V.hold[i] !== Infinity && V.v[i] < 0.3) root.add(slot);
    }
    const t = tick / 10 - WARM_S;
    for (const slot of MODE === 'stop' ? root : []) {
      const o = slot * 4;
      stood++;
      if (!core.world!.window.hidden(A.pos[o]!, A.pos[o + 2]!)) stops.inView++;
      at = `${A.pos[o]!.toFixed(0)},${A.pos[o + 2]!.toFixed(0)}`;
      for (const [q, j] of bySlot)
        if (A.kind[q] === KIND.police && V.v[j] < 1.5)
          if (Math.hypot(A.pos[q * 4]! - A.pos[o]!, A.pos[q * 4 + 2]! - A.pos[o + 2]!) < WITH_M) {
            withPolice++;
            break;
          }
    }
    if (process.env.TRACE && t % 5 === 0)
      for (const c of tr.response.stops.list) {
        const at = (i: number): string =>
          `l${V.link[i]} s${V.s[i].toFixed(0)}/${tr.links.length[V.link[i]].toFixed(0)} lane${V.lane[i]}/${tr.links.lanes[V.link[i]]} v${V.v[i].toFixed(1)} n${V.next[i]} why${V.why[i]} obs${V.obs[i].toFixed(1)} ow${V.obsWhy[i]} far${V.far[i]} man${V.man[i]} cr${V.crash[i]} over${V.over[i]} lat${V.lat[i].toFixed(1)} sh${V.shift[i].toFixed(1)} t${V.stopT[i].toFixed(1)} ut${tr.closed.turnT[i]} blue${V.blue[i]} hold${V.hold[i].toFixed(0)}`;
        const p = c.u.slot * 4;
        const near: string[] = [];
        if (V.v[c.u.vi] < 0.1)
          for (const [q, j] of bySlot)
            if (
              q !== c.u.slot &&
              Math.hypot(A.pos[q * 4]! - A.pos[p]!, A.pos[q * 4 + 2]! - A.pos[p + 2]!) < 9
            )
              near.push(
                `#${A.id[q]} k${V.kind[j]} l${V.link[j]} s${V.s[j].toFixed(0)} hold${V.hold[j].toFixed(0)} why${V.why[j]} st${V.stopT[j].toFixed(0)} keep${V.keep[j]}`,
              );
        if (near.length)
          console.error(`   (${A.pos[p]!.toFixed(0)},${A.pos[p + 2]!.toFixed(0)}) near: ${near.join(' | ')}`);
        console.error(
          `t${t} st${c.stage} [${at(c.i)}] police [${at(c.u.vi)}] behind ${tr.response.stops.behind(V, c.u.vi, c.i).toFixed(0)} place ${c.place ? `${c.place.l}@${c.place.s.toFixed(0)} cost${c.place.cost.toFixed(0)}` : '-'}`,
        );
      }
    let n = 0;
    for (const [slot, i] of bySlot) {
      if (V.stopT[i] < 3 || root.has(slot)) continue;
      let s = slot;
      for (let k = 0; k < 25 && s >= 0 && !root.has(s); k++) {
        const j = bySlot.get(s);
        s = j === undefined ? -1 : V.whySlot[j];
      }
      if (!root.has(s) || A.kind[slot] === KIND.police) continue;
      n++;
      behind.add(A.id[slot]!);
      sumWait++;
      longest = Math.max(longest, V.stopT[i]);
      if (process.env.TRACE && t % 20 === 0) {
        const L = tr.links;
        const l = V.link[i];
        console.error(
          `t${t} #${A.id[slot]} k${V.kind[i]} l${l} lane${V.lane[i]}/${L.lanes[l]} s${V.s[i].toFixed(0)}/${L.length[l].toFixed(0)} n${V.next[i]} why${V.why[i]} by${A.id[V.whySlot[i]]} st${V.stopT[i].toFixed(0)}`,
        );
      }
    }
    most = Math.max(most, n);
  }

  console.log(
    JSON.stringify({
      place: [x, z],
      seed,
      mode: MODE,
      stoodAt: at,
      asked: stops.asked,
      inViewS: stops.inView,
      stops: ['policeStops', 'policeLate', 'policeNoPlace', 'finesByPost']
        .map((k) => tr.stats()[k])
        .join(','),
      stoodS: stood,
      policeS: withPolice,
      queueMost: most,
      longestWaitS: Math.round(longest),
      carsHeld: behind.size,
      waitTotalS: sumWait,
    }),
  );
}

for (const p of placesArg.split(';')) {
  const [x, z] = p.split(',').map(Number) as [number, number];
  for (const s of seedsArg.split(',')) await run(x, z, Number(s));
}
