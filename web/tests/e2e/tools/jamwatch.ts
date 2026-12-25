// Do vehicles get stuck, touch, vanish or move as no vehicle can? In Node (no GPU): the real SimCore on the
// real pilot data in the rush hour, watched every tick at one place after another (user 2026-12-25, bug 3).
// One JSON row per place. Build and run (in web/, with a preview of a build with data on :4173):
//   npx vite build --ssr tests/e2e/tools/jamwatch.ts --outDir <dir> --emptyOutDir
//   node <dir>/jamwatch.js [places "x,z;x,z"] [ticks=6000] [part=0/1] [base=http://localhost:4173/]
// Env: SEED=1, KEEP=1 lets nothing be taken away for being stuck, DENS=2 traffic density over the measured one, H=17 hour (UTC+1), SPEED=1, ROWS=8 examples per cause.
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { overlap } from '../../../src/sim/obb';
import { PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { isPedKind, kindLook } from '../../../src/sim/kinds';
import { isTransit } from '../../../src/sim/obstacles';

const [
  placesArg = '-490,161;482,727;-460,757;900,500;-1060,60;150,-350;600,900;-700,420',
  ticksArg = '6000',
  partArg = '0/1',
  base = 'http://localhost:4173/',
] = process.argv.slice(2);
const DENS = Number(process.env.DENS ?? 2);
const HOUR = Number(process.env.H ?? 17);
const SPEED = Number(process.env.SPEED ?? 1);
const ROWS = Number(process.env.ROWS ?? 8);
const KEEP = process.env.KEEP === '1';
const TICKS = Number(ticksArg);
const [part, parts] = partArg.split('/').map(Number) as [number, number];
const TIME = Date.UTC(2026, 11, 16, HOUR - 1, 0, 0);
const HALF_M = 200;
/** The first ticks (seeding) are not judged. */
const WARM = 200;
/** Standing this long (s) though no light, stop or queue that moves holds it: stuck. */
const STUCK_S = 60;
/** ... and far too long. */
const LONG_S = 240;
/** A ring of vehicles each waiting for the next for this long (s) is a deadlock. */
const RING_S = Number(process.env.RING ?? 15);
/** Bodies must reach this far into each other (m) to count as touching. */
const CUT_M = 0.1;

const fetch0 = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  for (let k = 0; ; k++)
    try {
      const r = await fetch0(input, init);
      const body = await r.arrayBuffer();
      return new Response(body, { status: r.status, headers: r.headers });
    } catch (err) {
      if (k >= 8) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
};
const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const all = placesArg.split(';').map((p) => p.split(',').map(Number) as [number, number]);
for (let pi = part; pi < all.length; pi += parts) {
  const [cx, cz] = all[pi]!;
  const core = new SimCore(createSystems);
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: Number(process.env.SEED ?? 1),
    budget: { vehicles: 2500, peds: 1500, parked: 2000 },
    data: {
      network: url('network'),
      transit: url('transit'),
      macro: url('macro'),
      peds: url('peds'),
      logistics: url('logistics'),
      kerbs: url('kerbs'),
    } as any,
    time: TIME,
    speed: SPEED,
  });
  const h = HALF_M;
  await core.handle({
    t: 'jump',
    view: {
      poly: [cx - h, cz - h, cx + h, cz - h, cx + h, cz + h, cx - h, cz + h],
      camX: cx,
      camZ: cz,
      camY: 250,
      draw: 400,
    },
  });
  const w = core.world!;
  const sys = (n: string) => (core as any).systems.find((s: any) => s.name === n);
  const tr = sys('traffic');
  const D = tr.window.demand;
  const dens = D.density.bind(D);
  D.density = (l: number, hour: number) => dens(l, hour) * DENS;
  const n: Record<string, number> = {};
  const ex: Record<string, string[]> = {};
  const add = (k: string, v = 1) => (n[k] = (n[k] ?? 0) + v);
  const note = (k: string, s: string) => {
    add(k);
    const a = (ex[k] ??= []);
    if (a.length < ROWS) a.push(s);
  };
  const near = (x: number, z: number) => Math.max(Math.abs(x - cx), Math.abs(z - cz)) < HALF_M;
  let tick = 0;
  // --- vehicles taken away in view, by what took them
  const drop = tr.remove.bind(tr);
  let c0 = { ...tr.counters };
  tr.remove = (ww: any, i: number, fade: boolean) => {
    const V = tr.veh;
    const o = V.slot[i] * 4;
    const x = w.agents.pos[o]!;
    const z = w.agents.pos[o + 2]!;
    const c = tr.counters;
    const stack = new Error().stack ?? '';
    if (KEEP && c.despawnSink === c0.despawnSink && c.despawnOutside === c0.despawnOutside && near(x, z)) {
      if (stack.includes('breakDeadlocks') || stack.includes('placeVehicles')) {
        c0 = { ...c };
        return;
      }
    }
    if (tick >= WARM && near(x, z)) {
      const why = stack.includes('breakDeadlocks')
        ? 'ring'
        : (['stuckVisible', 'stuck', 'insideTransit', 'despawnSink', 'despawnOutside'].find(
            (k) => c[k] !== c0[k],
          ) ?? 'other');
      note(
        `gone_${why}`,
        `${x.toFixed(0)},${z.toFixed(0)} k${V.kind[i]} l${V.link[i]} stood${V.stopT[i].toFixed(0)} why${V.why[i]} t${(tick / 10) | 0}`,
      );
    }
    drop(ww, i, fade);
    c0 = { ...c };
  };
  const person = (slot: number): string => {
    const P = sys('peds').P;
    const q = P.slot.indexOf(slot);
    const net = sys('peds').data.net;
    if (q < 0) return 'nobody';
    return `arch${P.arch[q]} cls${net.edgeCls[P.link[q] >> 1]} e${P.link[q] >> 1} still${P.still[q]} pose${P.pose[q]} v${P.spd[q].toFixed(1)} wait${P.waitT[q].toFixed(0)} (${w.agents.pos[slot * 4]!.toFixed(0)},${w.agents.pos[slot * 4 + 2]!.toFixed(0)})`;
  };
  /** The scene that holds the vehicle in slot q, and where its units are. */
  const scene = (q: number): string => {
    const all: any[] = tr.response?.scenes.list ?? [];
    const sc = all.find((c) => c.slots.includes(q));
    if (!sc) return `k${w.agents.kind[q]} `;
    const u = sc.units.map(
      (e: any) =>
        `k${e.kind} vi${e.vi} on${+e.arrived} ${e.vi >= 0 ? `l${tr.veh.link[e.vi]} v${tr.veh.v[e.vi].toFixed(1)} why${tr.veh.why[e.vi]}` : ''}`,
    );
    return `k${w.agents.kind[q]} scene${sc.type} since${(w.time / 1000 - sc.t0) | 0}s units[${u.join('; ')}] `;
  };
  const born = new Map<number, number>();
  const last = new Map<number, number[]>(); // id: x, z, heading, v
  const anchor = new Map<number, { x: number; z: number; t: number; told: boolean }>();
  const pairs = new Map<string, number>();
  let ms = 0;
  let longest = 0;
  const peaks: number[][] = []; // [ms, tick]
  for (tick = 0; tick < TICKS; tick++) {
    c0 = { ...tr.counters };
    const t0 = performance.now();
    const m = core.step(100, () => performance.now());
    const took = performance.now() - t0;
    peaks.push([+took.toFixed(0), tick]);
    if (tick >= WARM) ms += performance.now() - t0;
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    if (tick < WARM) continue;
    const A = w.agents;
    const pos = A.pos;
    const V = tr.veh;
    const L = tr.links;
    const dt = w.dt;
    const by = new Map<number, number>();
    /** How far both bodies must shrink to be apart (m). */
    const depth = (f: number, x: number, z: number, h: number, hl: number, hw: number): number => {
      const b = kindLook(A.kind[f]!);
      const o = f * 4;
      let c = 0.1;
      const [bx, bz, bh] = [pos[o]!, pos[o + 2]!, pos[o + 3]!];
      while (c < 0.9 && overlap(x, z, h, hl - c, hw - c, bx, bz, bh, b.length / 2 - c, b.width / 2 - c))
        c += 0.1;
      return +(2 * c).toFixed(1);
    };
    const other = (f: number): string => {
      const j = by.get(f);
      return j === undefined
        ? ` v${A.vel[f]!.toFixed(1)}`
        : ` l${V.link[j]} s${V.s[j].toFixed(0)} why${V.why[j]} v${V.v[j].toFixed(1)} m${V.man?.[j]} lane${V.lane[j]} lat${V.lat[j].toFixed(1)} age${tick - (born.get(A.id[f]!) ?? tick)}`;
    };
    for (let i = 0; i < V.n; i++) if (V.alive[i]) by.set(V.slot[i], i);
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const s = V.slot[i];
      const x = pos[s * 4]!;
      const z = pos[s * 4 + 2]!;
      const id = A.id[s]!;
      if (!born.has(id)) born.set(id, tick);
      if (!near(x, z) || (x === 0 && z === 0)) {
        last.delete(id); // (it may come back elsewhere)
        continue;
      }
      const hd = pos[s * 4 + 3]!;
      add('vehS', dt);
      const who = () =>
        `${x.toFixed(0)},${z.toFixed(0)} k${V.kind[i]} l${V.link[i]} s${V.s[i].toFixed(0)}/${L.length[V.link[i]].toFixed(0)} why${V.why[i]} v${V.v[i].toFixed(1)} t${(tick / 10) | 0}`;
      // --- how it moves
      const p = last.get(id);
      if (p) {
        const dx = x - p[0]!;
        const dz = z - p[1]!;
        const d = Math.hypot(dx, dz);
        const mid = (hd + p[2]!) / 2;
        const turn = Math.abs(Math.atan2(Math.sin(hd - p[2]!), Math.cos(hd - p[2]!)));
        const hm = Math.abs(hd - p[2]!) > 3 ? hd : mid;
        const side = Math.abs(dz * Math.cos(hm) - dx * Math.sin(hm));
        const along = dx * Math.cos(hm) + dz * Math.sin(hm);
        if (d > 25 * dt + 2) note('jump', `${who()} ${d.toFixed(1)}m`);
        else {
          if (side > 0.03 && side > 0.45 * d)
            note('slide', `${who()} side${side.toFixed(2)} of ${d.toFixed(2)}`);
          if (turn > 0.02 && turn > d / 2.5 + 0.01)
            note('spin', `${who()} ${(turn * 57.3) | 0}° in ${d.toFixed(2)}m`);
          if (along < -0.005) add('backM', -along);
          const v = along / dt;
          if (Math.abs(v - p[3]!) / dt > 9 && p.length > 4)
            note('jerk', `${who()} ${p[3]!.toFixed(1)}>${v.toFixed(1)}`);
          p[3] = v;
          p[4] = 1;
        }
        p[0] = x;
        p[1] = z;
        p[2] = hd;
      } else last.set(id, [x, z, hd, 0]);
      // --- standing: how long within 2 m
      const a = anchor.get(id);
      if (!a || Math.hypot(x - a.x, z - a.z) > 2) anchor.set(id, { x, z, t: tick, told: false });
      else {
        const stood = (tick - a.t) * dt;
        longest = Math.max(longest, V.hold[i] === Infinity ? stood : 0);
        if (
          stood > RING_S &&
          (!a.told || Math.abs(stood - STUCK_S) < dt * 0.6 || Math.abs(stood % LONG_S) < dt * 0.6) &&
          V.hold[i] === Infinity &&
          V.park[i] < 0
        ) {
          // follow who waits for whom to what is at the head of it
          const seen: number[] = [];
          let q = s;
          let end = '';
          while (!end) {
            if (seen.includes(q)) {
              end = `ring${seen.length - seen.indexOf(q)}`;
              break;
            }
            seen.push(q);
            const j = by.get(q);
            const nx = j === undefined ? A.waitFor[q]! : V.whySlot[j];
            if (nx < 0 || seen.length > 60) end = j === undefined ? `transit` : `why${V.why[j]}`;
            else if (isPedKind(A.kind[nx]!)) end = 'person';
            else q = nx;
          }
          const late = a.told && stood < LONG_S - 1;
          const long = stood > LONG_S - 1;
          a.told = true;
          const J = by.get(q);
          const root =
            end === 'person'
              ? person(J === undefined ? A.waitFor[q]! : V.whySlot[J])
              : J === undefined
                ? `T${A.kind[q]}(${pos[q * 4]!.toFixed(0)},${pos[q * 4 + 2]!.toFixed(0)})`
                : `(${pos[q * 4]!.toFixed(0)},${pos[q * 4 + 2]!.toFixed(0)}) l${V.link[J]} stop${V.stopT[J].toFixed(0)}`;
          if (long) {
            note(
              stood > LONG_S * 2 - 1 ? 'veryLong' : 'long',
              `${stood | 0}s id${id} ${who()} chain${seen.length} head ${end} ${root}`,
            );
            if (J !== undefined && !pairs.has(`h${q}`)) {
              pairs.set(`h${q}`, tick);
              note(
                'longHead',
                `${scene(q)}${root} why${V.why[J]} s${V.s[J].toFixed(0)}/${L.length[V.link[J]].toFixed(0)} next${V.next[J]} man${V.man[J]} t${(tick * dt) | 0}`,
              );
            }
            continue;
          }
          if (end.startsWith('ring')) {
            const ring = seen.slice(seen.indexOf(q));
            const key = `r${Math.min(...ring.map((k) => A.id[k]!))}`;
            if (pairs.has(key)) continue;
            pairs.set(key, tick);
            const kinds = ring
              .map((k) => {
                const j = by.get(k);
                return j === undefined
                  ? `T${A.kind[k]}(${pos[k * 4]!.toFixed(0)},${pos[k * 4 + 2]!.toFixed(0)},${(pos[k * 4 + 3]! * 57.3) | 0}°)`
                  : `k${A.kind[k]}/w${V.why[j]}/l${V.link[j]}>${V.next[j]}(${pos[k * 4]!.toFixed(0)},${pos[k * 4 + 2]!.toFixed(0)},${(pos[k * 4 + 3]! * 57.3) | 0}°)`;
              })
              .join(' ');
            note(
              ring.some((k) => isTransit(A.kind[k]!)) ? 'ringTransit' : 'ring',
              `t${(tick / 10) | 0} ${kinds}`,
            );
          } else if (late && end !== 'why2')
            note(`stood_${end}`, `${who()} chain${seen.length} head ${root}`);
        }
        if (stood > 180 && Math.abs(stood - 180) < dt * 0.6 && V.hold[i] === Infinity && V.park[i] < 0)
          note('stood180', who());
      }
      // --- bodies in each other
      if (A.level[s]) continue;
      const la = kindLook(A.kind[s]!);
      const hl = la.length / 2 - CUT_M;
      const hw = la.width / 2 - CUT_M;
      // (a person whose middle is inside a vehicle that drives)
      if (V.v[i]! > 0.5)
        for (let q = 0; q < A.id.length; q++) {
          if (!A.id[q] || !isPedKind(A.kind[q]!) || A.level[q]) continue;
          const [px, pz] = [pos[q * 4]! - x, pos[q * 4 + 2]! - z];
          if (Math.abs(px) + Math.abs(pz) > 12 || Math.abs(pos[q * 4 + 1]! - pos[s * 4 + 1]!) > 2) continue;
          const along = px * Math.cos(hd) + pz * Math.sin(hd);
          const across = Math.abs(pz * Math.cos(hd) - px * Math.sin(hd));
          if (Math.abs(along) > hl || across > hw) continue;
          add('personS', dt);
          const key = `p${id}-${A.id[q]}`;
          if (pairs.has(key)) continue;
          pairs.set(key, tick);
          note(
            along > hl - 0.6 ? 'personFront' : 'personSide',
            `${who()} m${V.man?.[i]} k${A.kind[q]} along${along.toFixed(1)}/${hl.toFixed(1)} across${across.toFixed(1)}/${hw.toFixed(1)}`,
          );
        }
      const f = w.obstacles.hits(x, z, hd, hl, hw, 3, s, A.tow[s]!, -1, 0);
      if (f >= 0) {
        const lb = kindLook(A.kind[f]!);
        const o = f * 4;
        if (
          overlap(
            x,
            z,
            hd,
            hl,
            hw,
            pos[o]!,
            pos[o + 2]!,
            pos[o + 3]!,
            lb.length / 2 - CUT_M,
            lb.width / 2 - CUT_M,
          )
        ) {
          add('touchS', dt);
          const key = `${Math.min(id, A.id[f]!)}-${Math.max(id, A.id[f]!)}`;
          if (!pairs.has(key)) {
            pairs.set(key, tick);
            note(
              isTransit(A.kind[f]!) ? 'touchTransit' : 'touch',
              `${who()} m${V.man?.[i]} age${tick - (born.get(id) ?? tick)} with k${A.kind[f]} ${(Math.acos(Math.cos(hd - pos[o + 3]!)) * 57.3) | 0}° deep${depth(f, x, z, hd, la.length / 2, la.width / 2)} lane${V.lane[i]} lat${V.lat[i].toFixed(1)}${other(f)}`,
            );
          }
        }
      }
    }
  }
  for (const k of Object.keys(n)) n[k] = +n[k]!.toFixed(1);
  const st = tr.stats();
  const hits: Record<string, number> = {};
  for (const [, , type, x, z, a, b] of w.incidents.rows()) {
    const place = near(x!, z!) ? 'near' : 'off';
    const k = `${place} type${type} ${a}-${b}`;
    hits[k] = (hits[k] ?? 0) + 1;
  }
  console.log(
    JSON.stringify({
      at: [cx, cz],
      hits,
      peaks: peaks.sort((a, b) => b[0]! - a[0]!).slice(0, 6),
      tick: +(ms / (TICKS - WARM)).toFixed(2),
      msTraffic: +(st.msSense + st.msStep + st.msPlace).toFixed(2),
      veh: st.vehicles,
      longest: +longest.toFixed(0),
      n,
      c: {
        ...Object.fromEntries(Object.entries(st).filter(([k]) => /^(jam|msJam|deadlocks|stuck)/.test(k))),
        inside: st.insideTransit,
        goneInView: st.goneInView,
        escapes: st.escapes,
        otherWay: st.otherWay,
        collisions: st.collisions,
      },
      ex,
    }),
  );
}
