// The stops and the metro stairs of the whole area (M9 part 4): nothing of them stands where a vehicle drives,
// and people wait at the posts, get in, and go down the stairs without walking through a barrier.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { StopsFile } from '../../src/render/props/stops';
import { inCarriageway } from '../../src/sim/traffic/carriageway';
import type { Signals } from '../../src/sim/traffic/signals';
import { SweptPaths } from '../../src/sim/swept';
import { EDGE_TUNNEL } from '../../src/sim/data/network';
import { hasPilot, pilotIndex, pilotSim } from './pilot';

const DIR = process.env.DATA ?? fileURLToPath(new URL('../../public/data/', import.meta.url));
const name = hasPilot ? pilotIndex().globals.stops : undefined;
/** (STOPS: a draft of `pp.py stops --out`, to check before the long pack) */
const file = (): StopsFile =>
  JSON.parse(readFileSync(process.env.STOPS ?? `${DIR}/${name}`, 'utf8')) as StopsFile;

/** Points round a rectangle from u0 to u1 along a, h to either side, a step of half a metre or less. */
function rim(x: number, z: number, a: number, u0: number, u1: number, h: number): [number, number][] {
  const out: [number, number][] = [];
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const nu = Math.ceil((u1 - u0) / 0.5);
  const nv = Math.ceil((2 * h) / 0.5);
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      if (i && i < nu && j && j < nv) continue;
      const [u, v] = [u0 + ((u1 - u0) * i) / nu, -h + (2 * h * j) / nv];
      out.push([x + u * c - v * s, z + u * s + v * c]);
    }
  return out;
}

describe.skipIf(!name)('stops and metro stairs of the pilot', () => {
  it('stand off every lane, track and swept body', async () => {
    const f = file();
    const things: { what: string; pts: [number, number][] }[] = [
      ...f.posts.map(([x, z, , , , n]) => ({ what: `post ${n}`, pts: [[x, z]] as [number, number][] })),
      ...f.shelters.map((r) => ({
        what: 'shelter',
        pts: rim(r[0]!, r[1]!, r[3]!, -r[5]! / 2, r[5]! / 2, r[4]! / 2),
      })),
      ...f.stairs
        .filter((r) => r[8])
        .map((r) => ({
          what: `stair ${r[7]}`,
          pts: rim(r[0], r[1], r[3], 0, r[5] + 0.25, r[4] / 2 + 0.25),
        })),
    ];
    expect(f.posts.length).toBeGreaterThan(300);
    expect(f.stairs.filter((r) => r[8]).length).toBeGreaterThan(30);
    const { sys } = await pilotSim(Date.UTC(2026, 5, 17, 10), { vehicles: 10, peds: 0, parked: 0 });
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    const tr: any = sys('traffic');
    const { net, links } = tr;
    // (a road in a tunnel, such as Blanka under Letná, is under what stands above it)
    const open = {
      ...links,
      valid: links.valid.map((v: number, l: number) => (net.edgeFlags[l >> 1] & EDGE_TUNNEL ? 0 : v)),
    };
    const swept = new SweptPaths({
      ctrlList: things.map((_, k) => k),
      ctrlX: things.map((t) => t.pts[0]![0]),
      ctrlZ: things.map((t) => t.pts[0]![1]),
    } as unknown as Signals);
    while (!swept.build(50_000, sys('transit').data, links, tr.path, net.nodeX, net.nodeZ));
    const bad: string[] = [];
    for (const t of things)
      for (const [x, z] of t.pts) {
        const road = inCarriageway(net, open, x, z, 0);
        if (!road && !swept.hit(x, z, 0.1)) continue;
        bad.push(
          `${t.what} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${road ? 'on a road' : 'in the way of a body'}`,
        );
        break;
      }
    // (four stand in a turn or close to one line, docs/m9-todo.md)
    const known = ['Bulovka - onkologie', 'post Klamovka', 'shelter at -1880.9, -1549.9', 'Hradčanská E5'];
    expect(bad.filter((b) => !known.some((k) => b.includes(k)))).toEqual([]);
  });

  it('people wait at the posts and get in and out; at the metro they go down the stairs, through no barrier', async () => {
    const f = file();
    const s = f.stairs.find((r) => r[8] && /Můstek|Muzeum|Karlovo/.test(r[7])) ?? f.stairs.find((r) => r[8])!;
    const { core, w, sys } = await pilotSim(
      Date.UTC(2026, 5, 17, 15),
      { vehicles: 0, peds: 700, parked: 0 },
      ['solids'],
    );
    const [x, z] = [s[0], s[1]];
    const r = 250;
    const view = {
      poly: [x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r],
      camX: x,
      camZ: z,
      camY: 300,
      draw: 700,
    };
    await core.handle({ t: 'jump', view });
    const [c, q] = [Math.cos(s[3]), Math.sin(s[3])];
    const half = s[4] / 2;
    const last = new Map<number, [number, number]>();
    let down = 0;
    const through: string[] = [];
    for (let t = 0; t < 6000; t++) {
      core.step(100, () => 0);
      const P = sys('peds').P;
      for (let i = 0; i < P.n; i++) {
        if (!P.alive[i] || P.far[i]) continue;
        const id = w.agents.id[P.slot[i]]!;
        const [dx, dz] = [P.dispX[i] - x, P.dispZ[i] - z];
        if (Math.abs(dx) > 12 || Math.abs(dz) > 12) {
          last.delete(id);
          continue;
        }
        const [u, v] = [dx * c + dz * q, dz * c - dx * q];
        const was = last.get(id);
        last.set(id, [u, v]);
        if (!was) continue;
        // over the line of a side barrier, between its ends
        const over = Math.abs(was[1]) > half !== Math.abs(v) > half;
        if (over && u > 0.3 && u < s[5] && was[0] > 0.3 && was[0] < s[5])
          through.push(`${t}: ${u.toFixed(1)}, ${v.toFixed(1)}`);
        if (Math.abs(v) < half && was[0] < 4 && u >= 4) down++;
      }
    }
    const n = sys('peds').stats();
    expect(through).toEqual([]);
    expect(down).toBeGreaterThan(0);
    expect(n.waited).toBeGreaterThan(0);
    expect(n.boarded + n.gotOut).toBeGreaterThan(0);
  }, 120_000);
});
