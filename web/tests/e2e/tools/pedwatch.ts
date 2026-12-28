// People in the streets, checked in Node (no GPU): the real SimCore on the real pilot data. Per place one
// JSON row of what must not happen (user 2026-12-24): people pacing to and fro, inside a vehicle, inside a
// wall or a stall, on the water, waiting at a crossing without end, a car held by people without end; and how
// often two of them touch. Build and run (in web/, with a preview of a build with data):
//   npx vite build --ssr tests/e2e/tools/pedwatch.ts --outDir <dir> --emptyOutDir
//   node <dir>/pedwatch.js "x,z;x,z" [ticks=1500] [part=0/1] [when=2026-12-16T13:00Z] [base=http://localhost:4173/]
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { isPedKind, isSlowKind, kindLook } from '../../../src/sim/kinds';
import { WALK } from '../../../src/sim/data/peds';
import { ARCH } from '../../../src/sim/peds/archetypes';

const [places = '', ticksArg = '1500', partArg = '0/1', when = '2026-12-16T13:00Z', base = 'http://localhost:4173/'] = process.argv.slice(2); // prettier-ignore
const DEFAULT =
  '-490,161;-460,757;-1060,60;0,0;350,120;-700,420;150,-350;600,900;-250,380;900,500;-900,-500;300,-700';
const TICKS = Number(ticksArg);
const [part, parts] = partArg.split('/').map(Number) as [number, number];
const WARM = 200;
const HALF_M = 150;
const fetch0 = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  for (let k = 0; ; k++)
    try {
      return await fetch0(input, init);
    } catch (err) {
      if (k >= 6) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
};
const index = (await (await fetch(`${base}data/index.json`)).json()) as { globals: Record<string, string> };
const url = (k: string) => (index.globals[k] ? `${base}data/${index.globals[k]}` : undefined);

/** The statues on bridges (landmarks.json): x, z, the way they face; their plinths are 1.9 by 1.5 m. */
type Part = { type: string; statues?: number[][] };
const marks = (await (await fetch(url('landmarks')!)).json()) as { landmarks: { parts: Part[] }[] };
const statues = marks.landmarks.flatMap((l) => l.parts.flatMap((p) => (p.type === 'parapet' ? (p.statues ?? []) : []))); // prettier-ignore

/* The tool reads private state of the systems on purpose. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const all = (places || DEFAULT).split(';').map((p) => p.split(',').map(Number) as [number, number]);
for (let pi = part; pi < all.length; pi += parts) {
  const [cx, cz] = all[pi]!;
  const core = new SimCore(createSystems);
  await core.handle({
    t: 'init',
    v: PROTOCOL_VERSION,
    seed: 1,
    budget: { vehicles: 2500, peds: 2000, parked: 2000 },
    data: { network: url('network'), transit: url('transit'), macro: url('macro'), peds: url('peds'), fairs: url('fairs'), solids: url('solids'), furniture: url('furniture') }, // prettier-ignore
    time: Date.parse(when),
    speed: 1,
  });
  const h = HALF_M;
  await core.handle({ t: 'jump', view: { poly: [cx - h, cz - h, cx + h, cz - h, cx + h, cz + h, cx - h, cz + h], camX: cx, camZ: cz, camY: 220, draw: 350 } }); // prettier-ignore
  const w = core.world!;
  const sys = (n: string): any => (core as any).systems.find((s: any) => s.name === n);
  const pd = sys('peds');
  const tr = sys('traffic');
  const A = w.agents;
  const pos = A.pos;
  const n: Record<string, number> = {};
  const ex: Record<string, string[]> = {};
  const add = (k: string, v = 1) => (n[k] = (n[k] ?? 0) + v);
  const note = (k: string, s: string) => {
    add(k);
    const a = (ex[k] ??= []);
    if (a.length < 14) a.push(s);
  };
  /** Per person: the last place their way is judged from, its bearing, and the turns back (their ticks). */
  const seen = new Map<number, { x: number; z: number; h: number; turns: number[]; told: boolean }>();
  /** Per person: the links walked lately, `link@s:tick` (why somebody paces). */
  const trail = new Map<number, string[]>();
  const turnAt = new Map<number, string[]>();
  const lastLink = new Map<number, number>();
  const once = new Set<string>();
  /** Where two of them touch most: 5 m squares, seconds. */
  const tight = new Map<string, number>();
  /** Per person: where they were (did they get through a wall in between?). */
  const was = new Map<number, [number, number]>();
  const near = statues.filter((q) => Math.abs(q[0]! - cx) < h && Math.abs(q[1]! - cz) < h);
  const first = (k: string) => !once.has(k) && !!once.add(k);
  let ms = 0;
  for (let k = 0; k < TICKS; k++) {
    const m = core.step(100, () => performance.now());
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    if (k < WARM) continue;
    const P = pd.P;
    const net = pd.data.net;
    ms += pd.prof[0] + pd.prof[1];
    const cells = new Map<number, number[]>();
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i] || P.far[i] || !P.placed[i]) continue;
      const s = P.slot[i];
      const id = A.id[s]!;
      const [x, z] = [pos[s * 4]!, pos[s * 4 + 2]!];
      if (Math.abs(x - cx) > h || Math.abs(z - cz) > h) continue;
      const e = P.link[i] >> 1;
      const cls = net.edgeCls[e];
      const row = () =>
        `k${k} ${x.toFixed(1)},${z.toFixed(1)} arch${P.arch[i]} cls${cls} e${e} s${P.s[i].toFixed(1)}/${pd.links.length[P.link[i]].toFixed(0)} still${P.still[i]} next${P.next[i] >= 0 ? net.edgeCls[P.next[i] >> 1] : '-'} wait${P.waitT[i].toFixed(0)} dodge${P.dev[i].toFixed(1)} aside${P.asideX[i].toFixed(1)},${P.asideZ[i].toFixed(1)} held${P.heldT[i].toFixed(1)} role${P.role[i]}`;
      if (k % 10 === 0) add('personS');
      if (lastLink.get(id) !== P.link[i]) {
        lastLink.set(id, P.link[i]);
        trail.set(id, [...(trail.get(id) ?? []), `${P.link[i]}(${pd.links.length[P.link[i]].toFixed(0)}m g${P.goals[i]}${P.goalEdge[i] === e ? '*' : ''})@${k}`].slice(-9)); // prettier-ignore
      }
      // --- to and fro: turns of more than 130° after a metre or more each way
      const o = seen.get(id);
      if (!o) seen.set(id, { x, z, h: NaN, turns: [], told: false });
      else {
        const d = Math.hypot(x - o.x, z - o.z);
        if (d > 0.8) {
          const b = Math.atan2(z - o.z, x - o.x);
          if (Math.cos(b - o.h) < -0.64) {
            add('turns');
            turnAt.set(id, [...(turnAt.get(id) ?? []), `${o.x.toFixed(1)},${o.z.toFixed(1)}:${P.link[i]}@${P.s[i].toFixed(0)}`].slice(-4)); // prettier-ignore
            o.turns = [...o.turns.filter((t) => k - t < 600), k];
            if (o.turns.length >= 3 && !o.told) {
              o.told = true;
              note(
                'paces',
                `${o.turns.map((t) => t - k)} at ${JSON.stringify(turnAt.get(id))} ${row()} | ${(trail.get(id) ?? []).join(' ')}`,
              );
            }
          }
          o.h = b;
          o.x = x;
          o.z = z;
        }
      }
      if (P.waitT[i] > 60 && first(`w${id}-${P.next[i]}`)) {
        const c = P.next[i] >> 1;
        const X = pd.xsig;
        const a = net.vertStart[c]!;
        const b = net.vertStart[c + 1]! - 1;
        const [mx, mz] = [(net.vx[a]! + net.vx[b]!) / 2, (net.vz[a]! + net.vz[b]!) / 2];
        const O = w.obstacles;
        note('waits60s', `${row()} | ctrl${X.ctrl[c]} walk${X.walk(c)} item${X.item[c]} clear${X.clear[c].toFixed(0)} len${net.length[c]!.toFixed(0)} car3${O.vehicleNear(mx, mz, 3.5, 0, false, true)} car9${O.vehicleNear(mx, mz, 9, 0, false, true)} tram30${O.vehicleNear(mx, mz, 30, 0, true, true)} press${O.pressingNear(mx, mz, 9, w.tick - 30, false)} pressTram${O.pressingNear(mx, mz, 30, w.tick - 30, true)}`); // prettier-ignore
      }
      // --- inside a body
      if (k % 5 === 0 && !A.level[s] && P.arch[i] !== ARCH.cyclist) {
        const on = w.obstacles.hits(x, z, 0, 0.05, 0.05, 3, s, -1, -1);
        const by = on >= 0 ? on : w.obstacles.parkedAt(x, z, 0.05);
        if (on < 0 && by >= 0) add('inParkedS', 0.5);
        if (by >= 0 && !isSlowKind(A.kind[by]!)) {
          add('inVehicleS', 0.5);
          if (first(`v${id}-${by}`)) {
            const v = tr.veh.slot.indexOf(by);
            note('inVehicle', `${row()} | kind${A.kind[by]} ${v >= 0 && tr.veh.alive[v] ? `v${tr.veh.v[v].toFixed(1)} stop${tr.veh.stopT[v].toFixed(0)}` : `parked/transit vel${A.vel[by]!.toFixed(1)}`}`); // prettier-ignore
          }
        }
      }
      const y = pos[s * 4 + 1]!;
      const S = pd.solids;
      const sits = (pd.seats?.of[i] ?? 0) > 0;
      if (sits && k % 10 === 0) add('sitsS');
      if (S && k % 5 === 0 && P.arch[i] !== ARCH.cyclist && !A.level[s] && !sits) {
        const deep = S.depth(x, z, y || NaN);
        if (deep > 0.05) {
          add('inSolidS', 0.5);
          if (first(`s${id}`)) note('inSolid', `${row()} deep${deep.toFixed(2)}`);
        }
        // walking against a wall, a parapet, a plinth without getting on
        if (P.heldT[i] > 1) {
          add('pushesS', 0.5);
          if (first(`p${id}`)) note('pushes', row());
        }
        const o = was.get(id);
        if (o && Math.hypot(o[0] - x, o[1] - z) < 3 && S.between(o[0], o[1], x, z, y || NaN)) note('through', row()); // prettier-ignore
        was.set(id, [x, z]);
        for (const [a, b, nx, nz] of near as [number, number, number, number][]) {
          const [u, v] = [(x - a) * nx + (z - b) * nz, (x - a) * nz - (z - b) * nx];
          // (a tenth of a metre from the stone: more than a shoulder at its corner)
          if (Math.hypot(Math.max(Math.abs(u) - 0.75, 0), Math.max(Math.abs(v) - 0.95, 0)) < 0.1) {
            add('inStatueS', 0.5);
            if (first(`q${id}`)) note('inStatue', row());
          }
        }
      }
      if (k % 5 === 0 && P.arch[i] !== ARCH.cyclist) {
        const c = Math.floor(x) * 100003 + Math.floor(z);
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (const j of cells.get(c + a * 100003 + b) ?? []) {
              const q = P.slot[j] * 4;
              if (Math.hypot(pos[q]! - x, pos[q + 2]! - z) < 0.35) {
                const walks = !P.still[i] && !P.pose[i] ? 1 : 0;
                const other = !P.still[j] && !P.pose[j] ? 1 : 0;
                add(walks + other ? 'touchWalkingS' : 'touchStandingS', 0.5);
                const at = `${Math.round(x / 5) * 5},${Math.round(z / 5) * 5} cls${cls}`;
                tight.set(at, (tight.get(at) ?? 0) + 0.5);
                if (first(`t${Math.round(x / 3)},${Math.round(z / 3)}`))
                  note(
                    walks + other ? 'touch' : 'touchStand',
                    `${row()} with arch${P.arch[j]} still${P.still[j]} pose${P.pose[j]}`,
                  );
              }
            }
        const list = cells.get(c);
        if (list) list.push(i);
        else cells.set(c, [i]);
      }
    }
    // --- cars held by people
    const V = tr.veh;
    for (let i = 0; i < V.n; i++) {
      if (!V.alive[i]) continue;
      const by = V.whySlot[i];
      const q = V.slot[i] * 4;
      if (Math.abs(pos[q]! - cx) > h || Math.abs(pos[q + 2]! - cz) > h) continue;
      if (V.v[i] < 0.3 && by >= 0 && isPedKind(A.kind[by]!) && V.stopT[i] > 8) {
        add('carHeldS', 0.1);
        if (V.stopT[i] > 25 && first(`c${A.id[V.slot[i]]}`)) {
          let who = '?';
          for (let j = 0; j < P.n; j++)
            if (P.alive[j] && P.slot[j] === by)
              who = `cls${net.edgeCls[P.link[j] >> 1]} still${P.still[j]} pose${P.pose[j]} wait${P.waitT[j].toFixed(0)} next${P.next[j] >= 0 ? net.edgeCls[P.next[j] >> 1] : '-'} block${P.blockT[j].toFixed(1)}`;
          note('carHeld25s', `k${k} ${pos[q]!.toFixed(0)},${pos[q + 2]!.toFixed(0)} ${kindLook(A.kind[V.slot[i]]!).length}m ${who}`); // prettier-ignore
        }
      }
    }
  }
  for (const k of Object.keys(n)) n[k] = +n[k]!.toFixed(1);
  const st = pd.stats();
  console.log(JSON.stringify({ at: [cx, cz], pedMs: +(ms / (TICKS - WARM)).toFixed(2), peds: st.peds, stuck: st.stuck, blockers: st.blockers, zebra: WALK.crossing, n, tight: [...tight].sort((a, b) => b[1] - a[1]).slice(0, 8).map((q) => q.join(' ')), ex })); // prettier-ignore
}
