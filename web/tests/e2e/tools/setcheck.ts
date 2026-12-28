// Is a film set closed (docs/film-shoots.md 6)? Starts the shoots by hand one after the other in the real city, without a
// browser, and counts who and what is inside the cordon that does not belong there while they film, who appears or
// vanishes there in sight, how long it took until it was empty, and who waits in the streets round it. On the built data:
//   npx vite build -c tests/e2e/tools/node.config.ts --ssr tests/e2e/tools/setcheck.ts --outDir <dir> --emptyOutDir
//   node <dir>/setcheck.js [part of the id, or all] [base=http://localhost:4173/]
// Env: FILMS=<file of `pp.py gatherings --films --out`> (rows not packed yet), SECS=90 (watched once it films), H=14, PART=0/4 (every fourth, from 0), WHO=1 (says who).
import { readFileSync } from 'node:fs';
import type { StreetEventDef } from '../../../src/core/street-events';
import { inCordon } from '../../../src/core/cordon';
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { isPedKind, isSignalKind, isUnitKind, KIND } from '../../../src/sim/kinds';
import { isTransit } from '../../../src/sim/obstacles';
import { FLAG_DRAPE, FLAG_PARKED, PROTOCOL_VERSION } from '../../../src/sim/protocol';

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const [want = 'all', base = 'http://localhost:4173/'] = process.argv.slice(2);
const env = (k: string, d: number): number => Number(process.env[k] ?? d);
const SECS = env('SECS', 90);
const HALF_M = 170;
const [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number) as [number, number];

const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);
const FILES = [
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

// (new rows take the place of the packed ones)
const packed = (await (await fetch(url('cityEvents')!)).json()) as { events: StreetEventDef[] };
if (process.env.FILMS) {
  const now = JSON.parse(readFileSync(process.env.FILMS, 'utf8')) as StreetEventDef[];
  packed.events = [...packed.events.filter((d) => !now.some((q) => q.id === d.id)), ...now];
}
const events = `data:application/json;base64,${Buffer.from(JSON.stringify(packed)).toString('base64')}`;

/** The files, read once (several of these tools at a time are too much for the preview server now and then). */
const files: Record<string, string> = { cityEvents: events };
for (const k of FILES) {
  if (files[k] || !url(k)) continue;
  for (let n = 0; n < 6 && !files[k]; n++)
    try {
      const buf = Buffer.from(await (await fetch(url(k)!)).arrayBuffer());
      files[k] = `data:application/octet-stream;base64,${buf.toString('base64')}`;
    } catch {
      await new Promise((r) => setTimeout(r, 400 * (n + 1)));
    }
}

async function run(id: string): Promise<void> {
  const core = new SimCore(createSystems);
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: env('SEED', 1),
    budget: { vehicles: 2500, peds: env('PEDS', 2500), parked: 2000 },
    data: files as any,
    time: Date.UTC(2026, 6, 15, env('H', 14) - 2, 0, 0),
    speed: 1,
  });
  const G = (core as any).systems.find((s: any) => s.name === 'gatherings');
  const def: StreetEventDef = G.defs.find((d: StreetEventDef) => d.id === id);
  const [x, z, h] = [def.x, def.z, HALF_M];
  await core.handle({
    t: 'jump',
    view: {
      poly: [x - h, z - h, x + h, z - h, x + h, z + h, x - h, z + h],
      camX: x,
      camZ: z,
      camY: 160,
      draw: 400,
    },
  });
  const tr = (core as any).systems.find((s: any) => s.name === 'traffic');
  const A = core.world!.agents;
  const step = async (): Promise<void> => {
    const m = core.step(100, () => performance.now());
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
  };
  for (let k = 0; k < 300; k++) await step();
  await core.handle({ t: 'cityEvent', id, manual: true } as any);
  const seen = { people: 0, cars: 0, trams: 0, units: 0 };
  const most = { people: 0, cars: 0 };
  const kinds = new Map<string, number>();
  const old = new Map<number, { id: number; at: string }>();
  let [t0, clear, pops, n, late] = [-1, -1, 0, 0, 0];
  let waits = 0;
  for (let tick = 0; tick < 2400 && (t0 < 0 || tick < t0 + SECS * 10); tick++) {
    await step();
    const r = G.running.find((q: any) => q.def.id === id);
    if (!r) continue;
    // (it films once nobody is waited for any more)
    if (t0 < 0 && (r.chase ? r.chase.t >= 0 : r.t > 0 && !r.halt)) t0 = tick;
    if (tick % 5) continue;
    let [people, cars] = [0, 0];
    const now = new Map<number, { id: number; at: string }>();
    for (let s = 0; s < A.count; s++) {
      const kind = A.kind[s]!;
      if (!A.owner[s] || A.owner[s] === G.owner + 1 || isSignalKind(kind) || A.level[s] || A.high[s])
        continue;
      if (A.flags[s]! & FLAG_PARKED) continue;
      const [ax, az] = [A.pos[s * 4]!, A.pos[s * 4 + 2]!];
      if (kind >= KIND.metroA && kind < KIND.metroA + 9) continue;
      if (!inCordon(def, ax, az, A.flags[s]! & FLAG_DRAPE ? undefined : A.pos[s * 4 + 1]!)) continue;
      now.set(s, { id: A.id[s]!, at: `${ax.toFixed(0)},${az.toFixed(0)}` });
      if (t0 < 0) {
        if (isPedKind(kind)) people++;
        else cars++;
        continue;
      }
      const v = isPedKind(kind) ? 'people' : isUnitKind(kind) ? 'units' : isTransit(kind) ? 'trams' : 'cars';
      seen[v]++;
      if (v === 'people') people++;
      if (v === 'cars') cars++;
      if (v !== 'units') kinds.set(`k${kind}`, (kinds.get(`k${kind}`) ?? 0) + 1);
      if (process.env.WHO && tick % 100 === 0) console.error(id, tick / 10, v, kind, A.id[s], `${ax.toFixed(1)},${az.toFixed(1)}`, A.vel[s]!.toFixed(1)); // prettier-ignore
    }
    if (t0 >= 0) {
      n++;
      most.people = Math.max(most.people, people);
      most.cars = Math.max(most.cars, cars);
      for (const [s, q] of now) if (old.size && !old.has(s)) pops += isNew(A, s, q.id) ? 1 : 0;
    } else late = Math.max(late, people + cars);
    if (clear < 0 && people + cars === 0) clear = tick / 10;
    if (t0 >= 0) for (const [s, q] of old) if (A.id[s] !== q.id && !now.has(s)) pops++;
    old.clear();
    for (const [s, q] of now) old.set(s, q);
    const V = tr.veh;
    let w = 0;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i] || V.stopT[i] < 60) continue;
      const o = V.slot[i] * 4;
      if (Math.hypot(A.pos[o]! - x, A.pos[o + 2]! - z) < 300) w++;
    }
    waits = Math.max(waits, w);
  }
  const mean = (v: number): number => (n ? Math.round((v / n) * 10) / 10 : 0);
  console.log(
    JSON.stringify({
      id,
      ring: (def.cordon?.length ?? 0) / 2,
      films: t0 / 10,
      clearS: clear,
      before: late,
      people: mean(seen.people),
      cars: mean(seen.cars),
      trams: mean(seen.trams),
      units: mean(seen.units),
      mostP: most.people,
      mostC: most.cars,
      pops,
      waits,
      kinds: [...kinds].map(([k, v]) => `${k}:${mean(v)}`).join(' '),
    }),
  );
}

/** Slot s was given to somebody new since the last look. */
const last = new Map<number, number>();
function isNew(A: { id: Uint32Array }, s: number, id: number): boolean {
  const was = last.get(s);
  last.set(s, id);
  return was !== undefined && was !== id;
}

const ids = packed.events.filter((d) => d.kind === 'film' || d.kind === 'chase').map((d) => d.id);
for (const [k, id] of ids.filter((q) => want === 'all' || q.includes(want)).entries())
  if (k % parts === part) await run(id);
