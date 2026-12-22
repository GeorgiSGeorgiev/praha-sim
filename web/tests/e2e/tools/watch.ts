// Rule check over many junctions, in Node (no GPU): the real SimCore on the real pilot data, watched
// every tick at places spread over the signalled junctions. One JSON row per place with counts and the
// worst examples of what must never happen (user 2026-12-22), so a fix is judged by the whole city and
// not by one corner. Build and run (in web/, with a preview of a build with data on :4173):
//   npx vite build --ssr tests/e2e/tools/watch.ts --outDir <dir> --emptyOutDir
//   node <dir>/watch.js [places=8] [ticks=1500] [part=0/1] [speed=1|rt] [base=http://localhost:4173/]
// part k/n runs every n-th place, so several processes share the work. A place can also be "x,z;x,z".
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { overlap } from '../../../src/sim/obb';
import { PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { isPedKind, isUnitKind, kindLook } from '../../../src/sim/kinds';
import { isTransit } from '../../../src/sim/obstacles';
import { WALK } from '../../../src/sim/data/peds';
import { inCarriageway } from '../../../src/sim/traffic/carriageway';
import { GREEN, RED } from '../../../src/sim/traffic/signals';
import { linkDir } from '../../../src/sim/traffic/junctions';
import { LANE_W } from '../../../src/sim/traffic/links';
import { RULE_RUNNER } from '../../../src/sim/traffic/vehicles';
import { MODE } from '../../../src/sim/data/transit';
import { MAX_SECTIONS } from '../../../src/sim/transit/consists';

const [placesArg = '8', ticksArg = '1500', partArg = '0/1', speedArg = '1', base = 'http://localhost:4173/'] =
  process.argv.slice(2);
/** 1 (the default speed of the app) or rt (real time). */
const SPEED = speedArg === 'rt' ? 1 / 60 : Number(speedArg);
// the preview server now and then resets a connection under load: retry
const fetch0 = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  for (let k = 0; ; k++) {
    try {
      return await fetch0(input, init);
    } catch (err) {
      if (k >= 6) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
};
const TICKS = Number(ticksArg);
const [part, parts] = partArg.split('/').map(Number) as [number, number];
const TIME = Date.UTC(2026, 11, 16, 13, 0, 0);
const HALF_M = 170;
/** The first ticks (seeding, the tram stop lines being laid) are not judged. */
const WARM = 300;

const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */
async function start(x: number, z: number) {
  const core = new SimCore(createSystems);
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: 1,
    budget: { vehicles: 2500, peds: 2000, parked: 2000 },
    data: { network: url('network'), transit: url('transit'), macro: url('macro'), peds: url('peds') },
    time: TIME,
    speed: SPEED,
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
  const sys = (n: string) => (core as any).systems.find((s: any) => s.name === n);
  return { core, w: core.world!, tr: sys('traffic'), pd: sys('peds'), rail: sys('transit') };
}

const d0 = new Float64Array(2);
const NAMED: [number, number][] = [
  [-490, 161],
  [-460, 757],
  [-1060, 60],
];

/** Signalled junctions spread as far apart as they go, after the named ones. */
async function pick(n: number): Promise<[number, number][]> {
  const s = await start(0, 0);
  s.core.step(100, () => performance.now());
  const g = s.w.signals!;
  const out = NAMED.slice(0, n);
  while (out.length < n) {
    let best = -1;
    let bestD = 0;
    for (let k = 0; k < g.ctrlList.length; k++) {
      const d = Math.min(...out.map((p) => Math.hypot(p[0] - g.ctrlX[k]!, p[1] - g.ctrlZ[k]!)));
      if (d > bestD) {
        bestD = d;
        best = k;
      }
    }
    if (best < 0) break;
    out.push([Math.round(g.ctrlX[best]!), Math.round(g.ctrlZ[best]!)]);
  }
  return out;
}

const all = placesArg.includes(',')
  ? placesArg.split(';').map((p) => p.split(',').map(Number) as [number, number])
  : await pick(Number(placesArg));

for (let pi = part; pi < all.length; pi += parts) {
  const [cx, cz] = all[pi]!;
  const { core, w, tr, pd, rail } = await start(cx, cz);
  const n: Record<string, number> = {};
  const ex: Record<string, string[]> = {};
  const add = (k: string, v = 1) => (n[k] = (n[k] ?? 0) + v);
  const note = (k: string, s: string) => {
    add(k);
    const a = (ex[k] ??= []);
    if (a.length < 6) a.push(s);
  };
  const seenPair = new Set<string>();
  const prevLink = new Map<number, number>();
  const trail = new Map<number, number[]>();
  const prevPed = new Map<number, number>();
  const headAt = new Map<number, { h: number; t: number; x: number; z: number }>();
  const toLine = new Map<number, number>();
  const lastS = new Map<number, number>();
  const r = (v: number) => Math.round(v);
  const dist = (x: number, z: number) => Math.max(Math.abs(x - cx), Math.abs(z - cz));
  let ms = 0;
  for (let k = 0; k < TICKS; k++) {
    const t0 = performance.now();
    const m = core.step(100, () => performance.now());
    if (k >= WARM) ms += performance.now() - t0;
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    const A = w.agents;
    const pos = A.pos;
    const V = tr.veh;
    const L = tr.links;
    const sig = w.signals!;
    const net = tr.net;
    const judge = k >= WARM;
    // --- trams, buses: bodies of two trips overlapping; trams passing a stop line at red
    const secs: number[] = [];
    for (let i = 0; i < rail.activeN; i++) {
      const key = rail.active[i];
      for (let j = 0; j < MAX_SECTIONS; j++) {
        const s = rail.slots[key * MAX_SECTIONS + j];
        if (s >= 0 && !A.level[s] && dist(pos[s * 4]!, pos[s * 4 + 2]!) < HALF_M) secs.push(s, key);
      }
      if (!rail.hasDrawn[key] || !rail.rail) continue;
      const d = rail.data;
      const at = rail.drawnS[key];
      const was = lastS.get(key);
      lastS.set(key, at);
      if (was === undefined || !judge || at - was > 30) continue;
      if (d.routeMode[d.tripRoute[key >> 1]] !== MODE.tram) continue;
      const sh = d.patShape[d.profPattern[d.tripProfile[key >> 1]]];
      const R = rail.rail;
      for (let q = R.start[sh]; q < R.start[sh + 1]; q++)
        if (R.s[q] > was && R.s[q] <= at && dist(R.x[q], R.z[q]) < HALF_M) {
          add('tramLines');
          if (sig.phase(R.ctrl[q], R.grp[q], sig.t) === RED)
            note(
              'tramRed',
              `${r(R.x[q])},${r(R.z[q])} v${rail.vel[key].toFixed(1)} red for ${[1, 2, 3, 4, 5, 8, 20].find((a) => sig.phase(R.ctrl[q], R.grp[q], sig.t - a) !== RED) ?? 'long'}s k${k} step${(at - was).toFixed(1)} why${rail.holdWhy[key]} shape${sh}`,
            );
        }
    }
    if (judge)
      for (let a = 0; a < secs.length; a += 2)
        for (let b = a + 2; b < secs.length; b += 2) {
          if (secs[a + 1] === secs[b + 1]) continue;
          const p = secs[a]! * 4;
          const q = secs[b]! * 4;
          if (Math.abs(pos[p]! - pos[q]!) > 20 || Math.abs(pos[p + 2]! - pos[q + 2]!) > 20) continue;
          const la = kindLook(A.kind[secs[a]!]!);
          const lb = kindLook(A.kind[secs[b]!]!);
          const cut = 0.35;
          if (
            !overlap(
              pos[p]!,
              pos[p + 2]!,
              pos[p + 3]!,
              la.length / 2 - cut,
              la.width / 2 - cut,
              pos[q]!,
              pos[q + 2]!,
              pos[q + 3]!,
              lb.length / 2 - cut,
              lb.width / 2 - cut,
            )
          )
            continue;
          const id = `${Math.min(secs[a + 1]!, secs[b + 1]!)}-${Math.max(secs[a + 1]!, secs[b + 1]!)}`;
          add('transitOverlapTicks');
          if (seenPair.has(id)) continue;
          seenPair.add(id);
          const ang = Math.round((Math.acos(Math.cos(pos[p + 3]! - pos[q + 3]!)) * 180) / Math.PI);
          note(
            'transitOverlap',
            `${r(pos[p]!)},${r(pos[p + 2]!)} ${ang}° k${A.kind[secs[a]!]}/${A.kind[secs[b]!]} why${rail.holdWhy[secs[a + 1]!]}/${rail.holdWhy[secs[b + 1]!]}`,
          );
        }
    // --- cars: over the line at red, turning back, held by people
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const s = V.slot[i];
      const x = pos[s * 4]!;
      const z = pos[s * 4 + 2]!;
      const id = A.id[s]!;
      const was = prevLink.get(id);
      prevLink.set(id, V.link[i]);
      if (was !== V.link[i]) trail.set(id, [...(trail.get(id) ?? []), V.link[i]].slice(-5));
      if (!judge || dist(x, z) > HALF_M) continue;
      // over its stop line (which may lie well before the node) since the last tick?
      const l0 = was ?? V.link[i];
      const left0 = toLine.get(id) ?? -1;
      toLine.set(id, L.length[V.link[i]] - V.s[i] - tr.junctions.stopBack[V.link[i]]);
      if (left0 > 0 && sig.group[l0] !== 255 && (l0 !== V.link[i] || toLine.get(id)! <= 0)) {
        add('carLines');
        // red for every movement it has, now and a second ago (amber may end as it passes)
        const red = [0, 1].every((ago) => [0, 1, 2].every((q) => sig.state(L, l0, sig.t - ago, q) === RED));
        if (red && !(V.rule[i] & RULE_RUNNER) && !isUnitKind(V.kind[i]) && !V.blue[i])
          note('carRed', `${r(x)},${r(z)} v${V.v[i].toFixed(1)} why${V.why[i]} line${J(tr, l0)} link${l0}`);
      }
      const h = pos[s * 4 + 3]!;
      const o = headAt.get(id);
      if (!o || k - o.t > 150 || Math.hypot(x - o.x, z - o.z) > 45) headAt.set(id, { h, t: k, x, z });
      else if (Math.cos(h - o.h) < -0.9 && !isUnitKind(V.kind[i])) {
        const l = V.link[i];
        const wide = ((L.valid[l] ? L.lanes[l] : 0) + (L.valid[l ^ 1] ? L.lanes[l ^ 1] : 0)) * LANE_W;
        const tl = trail.get(id) ?? [];
        // sharpest turn at a node of its way (a ramp or a hairpin street bends inside its links)
        const cut = Math.max(0, ...tl.slice(1).map((m, q) => nodeTurn(net, tl[q]!, m)));
        note(
          cut > 60 || tr.closed?.turnT[i] >= 0 ? 'turnedBack' : 'followedBend',
          `cut${Math.round(cut)}° links${tl.map((m) => `${m}(${L.length[m].toFixed(0)})`).join('>')} ${r(x)},${r(z)} width${wide} ${tr.closed?.turnT[i] >= 0 ? 'uturn' : 'path'} in ${Math.round((k - o.t) / 10)}s`,
        );
        headAt.set(id, { h, t: k, x, z });
      }
      const ws = V.whySlot[i];
      if (V.v[i] < 0.3 && ws >= 0 && isPedKind(A.kind[ws]!) && V.stopT[i] > 8) {
        add('carHeldByPersonS', 0.1);
        if (Math.abs(V.stopT[i] - 20) < 0.06) {
          const P = pd.P;
          let row = '?';
          for (let q = 0; q < P.n; q++)
            if (P.alive[q] && P.slot[q] === ws)
              row = `cls${pd.data.net.edgeCls[P.link[q] >> 1]} still${P.still[q]} pose${P.pose[q]} wait${r(P.waitT[q])} role${P.role[q]} next${P.next[q] >= 0 ? pd.data.net.edgeCls[P.next[q] >> 1] : '-'}`;
          note('carHeld20s', `${r(x)},${r(z)} ${row}`);
        }
      }
    }
    // --- people: starting on red, standing through green, inside a tram, standing in the road
    const P = pd.P;
    const X = pd.xsig;
    const pn = pd.data.net;
    const L0 = pd.links;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) continue;
      const s = P.slot[i];
      const x = pos[s * 4]!;
      const z = pos[s * 4 + 2]!;
      const id = A.id[s]!;
      const was = prevPed.get(id);
      const e = P.link[i] >> 1;
      prevPed.set(id, e);
      if (!judge || dist(x, z) > HALF_M || P.role[i]) continue;
      const cross = pn.edgeCls[e] === WALK.crossing;
      if (cross && was !== undefined && was !== e && pn.edgeCls[was] !== WALK.crossing && X.ctrl[e] >= 0) {
        add('pedStarts');
        if (!X.walk(e)) note('pedRed', `${r(x)},${r(z)} e${e}`);
      }
      const nx = P.next[i];
      if (P.still[i] && nx >= 0 && pn.edgeCls[nx >> 1] === WALK.crossing && X.ctrl[nx >> 1] >= 0) {
        add(X.walk(nx >> 1) ? 'pedWaitGreenS' : 'pedWaitRedS', 0.1);
      }
      if (k % 5 === 0) {
        if (w.obstacles.transitAround(x, z) && !A.level[s]) {
          for (let q = 0; q < secs.length; q += 2) {
            const p = secs[q]! * 4;
            const lk = kindLook(A.kind[secs[q]!]!);
            if (
              isTransit(A.kind[secs[q]!]!) &&
              overlap(
                x,
                z,
                0,
                0.05,
                0.05,
                pos[p]!,
                pos[p + 2]!,
                pos[p + 3]!,
                lk.length / 2 - 0.2,
                lk.width / 2 - 0.2,
              )
            ) {
              add('pedInTram');
              if (!seenPair.has(`p${id}`)) {
                seenPair.add(`p${id}`);
                note(
                  'pedInTramWho',
                  `${x.toFixed(1)},${z.toFixed(1)} e${e} cls${pn.edgeCls[e]} still${P.still[i]} next${nx >= 0 ? pn.edgeCls[nx >> 1] : '-'} tram v${rail.vel[secs[q + 1]!].toFixed(1)}`,
                );
              }
              break;
            }
          }
        }
        const stands = P.pose[i] !== 0 || P.still[i];
        if (stands && !A.level[s] && inCarriageway(net, L, x, z, -0.4)) {
          add('pedStandsInRoadS', 0.5);
          if (!seenPair.has(`r${id}`)) {
            seenPair.add(`r${id}`);
            note(
              'pedStandsWho',
              `${x.toFixed(1)},${z.toFixed(1)} e${e} s${(L0.length[P.link[i]] - P.s[i]).toFixed(1)}/${L0.length[P.link[i]].toFixed(0)} base${pd.waiting.base(P.link[i], P.sign[i], sig).toFixed(1)} cls${pn.edgeCls[e]} pose${P.pose[i]} still${P.still[i]} next${nx >= 0 ? pn.edgeCls[nx >> 1] : '-'}`,
            );
          }
          add(`pedStandsInRoad_cls${pn.edgeCls[e]}${P.pose[i] ? 'pose' : 'wait'}`, 0.5);
        }
      }
    }
  }
  for (const k of Object.keys(n)) n[k] = +n[k]!.toFixed(1);
  const st = core.stats().systems;
  console.log(
    JSON.stringify({
      at: [cx, cz],
      tick: +(ms / (TICKS - WARM)).toFixed(2),
      veh: st.traffic?.vehicles,
      n,
      green: GREEN,
      trams: { lost: Array.from(rail.lost as Float64Array, r), boxWaits: rail.boxWaits },
      ex,
    }),
  );
}

function J(tr: any, l: number): string {
  return tr.junctions ? tr.junctions.stopBack[l].toFixed(1) : '?';
}

/** Angle (°) between the way out of link a and into link b. */
function nodeTurn(net: any, a: number, b: number): number {
  linkDir(net, a, true, d0);
  const [x, z] = [d0[0]!, d0[1]!];
  linkDir(net, b, false, d0);
  return (Math.acos(Math.max(-1, Math.min(1, x * d0[0]! + z * d0[1]!))) * 180) / Math.PI;
}
