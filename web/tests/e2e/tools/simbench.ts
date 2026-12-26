// Sim tick benchmark in Node: the real SimCore and systems on the real pilot data, at the view windows
// the browser sends at the perf viewpoints. Deterministic (seeded) and free of GPU and frame noise, so
// before/after numbers compare; `node --cpu-prof` on it gives a per-function profile.
// Build and run (in web/, with a preview of the current build on :4173 serving the data):
//   npx vite build --ssr tests/e2e/tools/simbench.ts --outDir <dir> --emptyOutDir
//   node <dir>/simbench.js <windows.json> [ticks=300] [speed=1] [base=http://localhost:4173/]
// windows.json: rows of { id, win } from `node tests/e2e/tools/simprof.mjs --json <file>` (win is
// simQuery('window')). Prints per viewpoint the mean tick and each system's mean ms over the last
// two thirds of the ticks (after the window is seeded and filled).
import { readFileSync } from 'node:fs';
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { PROTOCOL_VERSION, type SimView } from '../../../src/sim/protocol';

interface WinRow {
  id: string;
  win: { cam: number[]; draw: number; view: number[] };
}

const [file, ticksArg = '300', speedArg = '1', base = 'http://localhost:4173/'] = process.argv.slice(2);
const rows = JSON.parse(readFileSync(file!, 'utf8')) as WinRow[];
const ticks = Number(ticksArg);
const speed = Number(speedArg);
// the preview server now and then resets a connection under load: retry
const fetch0 = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  for (let k = 0; ; k++) {
    try {
      return await fetch0(input, init);
    } catch (err) {
      if (k >= 4) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
};
const index = (await (await fetch(`${base}data/index.json`)).json()) as {
  globals: Record<string, string>;
};
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);
// 14:00 in Prague (CET) on the day the benchmark was written: a weekday afternoon
const TIME = Date.UTC(2026, 11, 16, 13, 0, 0);

for (const r of rows) {
  const core = new SimCore(createSystems);
  const t0 = performance.now();
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: 1,
    budget: { vehicles: 4000, peds: 3000, parked: 4000 },
    data: { network: url('network'), transit: url('transit'), macro: url('macro'), peds: url('peds') },
    time: TIME,
    speed,
  });
  const initMs = performance.now() - t0;
  const view: SimView = {
    poly: r.win.view,
    camX: r.win.cam[0]!,
    camZ: r.win.cam[1]!,
    camY: r.win.cam[2]!,
    draw: r.win.draw,
  };
  await core.handle({ t: 'jump', view });
  const names: string[] = [];
  const sum = new Map<string, number>();
  let tickSum = 0;
  let tickMax = 0;
  const walls: number[] = [];
  let cpu0 = process.cpuUsage();
  let n = 0;
  let first = 0;
  for (let k = 0; k < ticks; k++) {
    const a = performance.now();
    const m = core.step(100, () => performance.now());
    const ms = performance.now() - a;
    if (k === 0) first = ms;
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    // (a camera standing still sends the same window every time, simClient)
    await core.handle({ t: 'window', view });
    if (k < ticks / 3) {
      cpu0 = process.cpuUsage();
      continue;
    }
    walls.push(ms);
    // per-system times from the core's own laps (stats() smooths them; read the raw step instead)
    const st = core.stats();
    for (const [name, s] of Object.entries(st.systems)) {
      if (!names.includes(name)) names.push(name);
      sum.set(name, (sum.get(name) ?? 0) + (s.ms ?? 0));
      for (const [key, v] of Object.entries(s))
        if (key.startsWith('ms') && key !== 'ms')
          sum.set(`${name}.${key}`, (sum.get(`${name}.${key}`) ?? 0) + v);
    }
    tickSum += ms;
    tickMax = Math.max(tickMax, ms);
    n++;
  }
  // process CPU time (user + system) per counted tick: unaffected by other programs taking the core
  const cpu = process.cpuUsage(cpu0);
  walls.sort((x, y) => x - y);
  const st = core.stats();
  const out: Record<string, number> = {};
  for (const [k, v] of sum) out[k] = +(v / n).toFixed(2);
  console.log(
    JSON.stringify({
      id: r.id,
      init: Math.round(initMs),
      first: Math.round(first),
      tick: +(tickSum / n).toFixed(2),
      median: +walls[walls.length >> 1]!.toFixed(2),
      cpu: +((cpu.user + cpu.system) / 1000 / n).toFixed(2),
      max: +tickMax.toFixed(1),
      agents: st.agents,
      veh: st.systems.traffic?.vehicles,
      far: st.systems.traffic?.far,
      pedCount: st.systems.peds?.peds,
      sec: st.systems.transit?.sections,
      railMs: Math.round(st.systems.transit?.railMs ?? -1),
      railStops: st.systems.transit?.railStops,
      inside: st.systems.traffic?.insideTransit,
      insideFar: st.systems.traffic?.insideFar,
      insideByTransit: st.systems.traffic?.insideByTransit,
      collisions: st.systems.traffic?.collisions,
      ...out,
    }),
  );
}
