// Do people walk smoothly? Checked in Node (no GPU): the real SimCore on the real pilot data, every tick (10 a
// second) of everybody in view on foot. One JSON row per place, rates per person and minute of walking:
//   snap    turns of more than 25 degrees in one tick (250 a second)
//   zigzag  turns to one side and back again, 12 degrees or more each, within 1.5 s
//   back    steps against the way they went 0.3 s before
//   jerk    speed or direction changed by more than 6 m/s2
//   crab    moving more than 60 degrees off the way they face (share of the time, %)
//   flick   legs that stop and start (or start and stop) within a second
//   spin    more than a whole turn within six seconds, and hardly anywhere since (people, once each window)
//   touch   two people nearer than 0.35 m, one of them walking (seconds)
// and `pace` (speed over the speed they want), `by`: what was at work when they zigzagged or snapped.
// Build and run (in web/, with a preview of a build with data):
//   npx vite build --ssr tests/e2e/tools/pedwiggle.ts --outDir <dir> --emptyOutDir
//   node <dir>/pedwiggle.js "x,z;x,z" [ticks=700] [part=0/1] [when=2026-12-16T13:00Z] [base] [speed=1]
import { SimCore } from '../../../src/sim/core';
import { createSystems } from '../../../src/sim/registry';
import { POSE_MASK, POSE_SHIFT, PROTOCOL_VERSION } from '../../../src/sim/protocol';
import { ARCH } from '../../../src/sim/peds/archetypes';

const [places = '', ticksArg = '700', partArg = '0/1', when = '2026-12-16T13:00Z', base = 'http://localhost:4173/', speedArg = '1'] = process.argv.slice(2); // prettier-ignore
const DEFAULT =
  '-490,161;-460,757;-1060,60;0,0;350,120;-700,420;150,-350;600,900;-250,380;900,500;-900,-500;300,-700';
const TICKS = Number(ticksArg);
const [part, parts] = partArg.split('/').map(Number) as [number, number];
const WARM = 200;
const HALF_M = 150;
const DEG = 180 / Math.PI;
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
const turn = (a: number, b: number): number => {
  const d = (a - b) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
};

interface Track {
  x: number[];
  z: number[];
  h: number;
  /** Turning now: which way, how far, and when the last turn of 12 degrees to a side ended. */
  dir: number;
  sum: number;
  lastSide: number;
  lastAt: number;
  pose: number;
  poseAt: number;
  vx: number;
  vz: number;
}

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
    data: { network: url('network'), transit: url('transit'), macro: url('macro'), peds: url('peds'), fairs: url('fairs'), solids: url('solids'), streetLife: url('streetLife') }, // prettier-ignore
    time: Date.parse(when),
    speed: Number(speedArg),
  } as any);
  const h = HALF_M;
  await core.handle({ t: 'jump', view: { poly: [cx - h, cz - h, cx + h, cz - h, cx + h, cz + h, cx - h, cz + h], camX: cx, camZ: cz, camY: 220, draw: 350 } }); // prettier-ignore
  const w = core.world!;
  const pd = (core as any).systems.find((s: any) => s.name === 'peds');
  const A = w.agents;
  const pos = A.pos;
  const n = { snap: 0, zigzag: 0, back: 0, jerk: 0, crab: 0, flick: 0, touch: 0, spin: 0 };
  const by: Record<string, number> = {};
  const seen = new Map<number, Track>();
  /** With TELL=zigzag (snap, jerk) in the environment: those who did it most, moment by moment. */
  const told = new Map<number, string[]>();
  /** Since the window began: turned so far, from where. */
  const spun = new Map<number, [number, number, number, number]>();
  let walkS = 0;
  let paceSum = 0;
  let ms = 0;
  let people = 0;
  for (let k = 0; k < TICKS; k++) {
    const m = core.step(100, () => performance.now());
    if (m?.t === 'snap') await core.handle({ t: 'recycle', buf: m.buf });
    if (k < WARM) continue;
    const P = pd.P;
    const dt = w.dt;
    ms += pd.prof[0] + pd.prof[1];
    const cells = new Map<number, number[]>();
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i] || P.far[i] || !P.placed[i] || P.arch[i] === ARCH.cyclist) continue;
      const s = P.slot[i];
      const id = A.id[s]!;
      const [x, z, hd] = [pos[s * 4]!, pos[s * 4 + 2]!, pos[s * 4 + 3]!];
      if (Math.abs(x - cx) > h || Math.abs(z - cz) > h) {
        seen.delete(id);
        continue;
      }
      people++;
      const pose = (A.flags[s]! & POSE_MASK) >> POSE_SHIFT;
      const t = seen.get(id);
      if (!t) {
        seen.set(id, { x: [x], z: [z], h: hd, dir: 0, sum: 0, lastSide: 0, lastAt: -99, pose, poseAt: -99, vx: NaN, vz: 0 }); // prettier-ignore
        continue;
      }
      const q = spun.get(id);
      if (!q || k >= q[0]) {
        if (q && q[1] > 2 * Math.PI && Math.hypot(x - q[2], z - q[3]) < 1.5) {
          n.spin++;
          if (process.env.TELL === 'spin') console.log(k, id, x.toFixed(1), z.toFixed(1), 'arch', P.arch[i], 'held', P.heldT[i].toFixed(1)); // prettier-ignore
        }
        spun.set(id, [k + 60, 0, x, z]);
      } else q[1] += Math.abs(turn(hd, t.h));
      const L = t.x.length;
      const vx = (x - t.x[L - 1]!) / dt;
      const vz = (z - t.z[L - 1]!) / dt;
      const v = Math.hypot(vx, vz);
      const why = (what: string): void => {
        const c = [
          P.dev[i] || P.slow[i] < 1 ? 'dodge' : '',
          P.asideX[i] || P.asideZ[i] ? 'aside' : '',
          P.heldT[i] > 0 ? 'wall' : '',
          P.trackX[i] || P.trackZ[i] ? 'track' : '',
          P.room[i] === 1 ? 'room' : '',
          P.waitT[i] > 0 ? 'wait' : '',
          P.s[i] < 2 ? 'newlink' : '',
        ].filter(Boolean);
        const key = `${what}:${c.join('+') || 'path'}`;
        by[key] = (by[key] ?? 0) + 1;
        if (process.env.TELL === what) {
          const row = told.get(id) ?? [];
          told.set(id, row);
          row.push(`${k} ${x.toFixed(2)},${z.toFixed(2)} v${v.toFixed(1)} h${(hd * DEG).toFixed(0)} dev${P.dev[i].toFixed(2)} slow${P.slow[i].toFixed(1)} lag${P.lag[i].toFixed(2)} s${P.s[i].toFixed(1)}/${pd.links.length[P.link[i]].toFixed(0)} l${P.link[i]} spd${P.spd[i].toFixed(2)} arch${P.arch[i]} feel${P.feelT[i].toFixed(1)} sep${P.sepX[i].toFixed(2)},${P.sepZ[i].toFixed(2)} still${P.still[i]} car${P.car[i]} held${P.heldT[i].toFixed(1)} round${P.round[i]} in${pd.solids.depth(x, z).toFixed(2)} to${(P.toX[i] - x).toFixed(1)},${(P.toZ[i] - z).toFixed(1)} lat${P.latNow[i].toFixed(2)}`); // prettier-ignore
        }
      };
      // legs
      if ((pose === 0) !== (t.pose === 0)) {
        if (k - t.poseAt <= 10) n.flick++;
        t.poseAt = k;
      }
      t.pose = pose;
      if (pose === 0 && v > 0.15) {
        walkS += dt;
        paceSum += (Math.min(v, 4) / (P.v[i] * w.weather.walk)) * dt;
        const d = turn(hd, t.h);
        if (Math.abs(d) * DEG > 25) {
          n.snap++;
          why('snap');
        }
        if (Math.abs(turn(Math.atan2(vz, vx), hd)) * DEG > 60) n.crab += dt;
        const side = Math.sign(d);
        if (side && side !== t.dir && Math.abs(d) * DEG > 0.5) {
          t.dir = side;
          t.sum = 0;
        }
        if (side === t.dir) t.sum += Math.abs(d) * DEG;
        if (t.sum >= 12 && t.lastSide !== t.dir) {
          if (t.lastSide && k - t.lastAt <= 15) {
            n.zigzag++;
            why('zigzag');
          }
          t.lastSide = t.dir;
        }
        if (t.sum >= 12) t.lastAt = k;
        if (L >= 6) {
          const ax = t.x[L - 1]! - t.x[L - 4]!;
          const az = t.z[L - 1]! - t.z[L - 4]!;
          const bx = x - t.x[L - 3]!;
          const bz = z - t.z[L - 3]!;
          if (Math.hypot(ax, az) > 0.1 && Math.hypot(bx, bz) > 0.1 && ax * bx + az * bz < 0) n.back++;
        }
      }
      if (!Number.isNaN(t.vx) && Math.hypot(vx - t.vx, vz - t.vz) / dt > 6) {
        n.jerk++;
        why('jerk');
      }
      t.vx = vx;
      t.vz = vz;
      t.h = hd;
      t.x.push(x);
      t.z.push(z);
      if (L > 12) {
        t.x.shift();
        t.z.shift();
      }
      const c = Math.floor(x) * 100003 + Math.floor(z);
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const j of cells.get(c + a * 100003 + b) ?? []) {
            const q = P.slot[j] * 4;
            const jw = (A.flags[P.slot[j]]! & POSE_MASK) >> POSE_SHIFT === 0;
            if ((pose === 0 || jw) && Math.hypot(pos[q]! - x, pos[q + 2]! - z) < 0.35) n.touch += dt;
          }
      const list = cells.get(c);
      if (list) list.push(i);
      else cells.set(c, [i]);
    }
  }
  const min = walkS / 60;
  const out = Object.fromEntries(
    Object.entries(n).map(([k, v]) => [k, +(k === 'crab' ? (100 * v) / walkS : v / min).toFixed(2)]),
  );
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12); // prettier-ignore
  console.log(JSON.stringify({ at: [cx, cz], people: Math.round(people / (TICKS - WARM)), walkMin: +min.toFixed(1), ...out, pace: +(paceSum / walkS).toFixed(2), msPeds: +(ms / (TICKS - WARM)).toFixed(2), by: Object.fromEntries(top) })); // prettier-ignore
  for (const [id, row] of [...told].sort((a, b) => b[1].length - a[1].length).slice(0, 4))
    console.log(`${id}: ${row.length}\n  ${row.slice(0, 14).join('\n  ')}`);
}
