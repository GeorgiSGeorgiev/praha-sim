// Every signalled junction of the built area (M9 round 1, traffic step 3), second by second through its whole cycle:
// ways that cross never have green together, nobody walks across cars going straight or across a tram, and every
// way, track and crossing gets its green. Crossing is judged here by the drawn lines alone, not by the program's own
// measure.
import { beforeAll, describe, expect, it } from 'vitest';
import { AMBER, GREEN, RED, type Signals } from '../../src/sim/traffic/signals';
import { type Item, TRAM, WALK } from '../../src/sim/traffic/signal-program';
import type { Way } from '../../src/sim/traffic/signal-paths';
import { hasPilot, pilotSim } from './pilot';

const angle = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Where p→q crosses a→b, as the share along p→q, or -1. */
function cut(
  px: number,
  pz: number,
  qx: number,
  qz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const [rx, rz, sx, sz] = [qx - px, qz - pz, bx - ax, bz - az];
  const d = rx * sz - rz * sx;
  if (Math.abs(d) < 1e-9) return -1;
  const t = ((ax - px) * sz - (az - pz) * sx) / d;
  const u = ((ax - px) * rz - (az - pz) * rx) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}

function waysCross(a: Way, b: Way): boolean {
  const p = a.p;
  const q = b.p;
  for (let i = 0; i + 1 < a.out; i++)
    for (let j = 0; j + 1 < b.out; j++) {
      if (angle(p[3 * i + 2]!, q[3 * j + 2]!) < 0.4) continue;
      const [x, z] = [p[3 * i]!, p[3 * i + 1]!];
      if (Math.abs(x - q[3 * j]!) > 6 || Math.abs(z - q[3 * j + 1]!) > 6) continue;
      if (
        cut(x, z, p[3 * i + 3]!, p[3 * i + 4]!, q[3 * j]!, q[3 * j + 1]!, q[3 * j + 3]!, q[3 * j + 4]!) >= 0
      )
        return true;
    }
  return false;
}

/** A way goes over the crossing without having turned (a tram: at all). */
function straightOver(m: Item, w: Item): boolean {
  return m.ways.some((a) => {
    for (let i = 0; i + 1 < a.p.length / 3; i++)
      for (const [ax, az, bx, bz] of w.lines!) {
        const [x, z, h] = [a.p[3 * i]!, a.p[3 * i + 1]!, a.p[3 * i + 2]!];
        if (cut(x, z, a.p[3 * i + 3]!, a.p[3 * i + 4]!, ax!, az!, bx!, bz!) < 0) continue;
        if (m.type === TRAM || angle(h, a.h) < 0.6) return true;
      }
    return false;
  });
}

describe.skipIf(!hasPilot)('the lights of every junction', () => {
  let sig: Signals;
  const at = new Map<number, number[]>();
  beforeAll(async () => {
    const { core, w, sys } = await pilotSim(Date.UTC(2026, 11, 2, 7, 0), { vehicles: 1, peds: 1, parked: 0 });
    for (let k = 0; k < 400 && !sys('transit').rail; k++) core.step(0.1);
    core.step(0.1);
    expect(sys('transit').rail).toBeTruthy();
    expect(sys('peds').xsig).toBeTruthy();
    sig = w.signals!;
    sig.items.forEach((i, n) => at.set(i.c, [...(at.get(i.c) ?? []), n]));
  }, 120_000);

  const where = (c: number): string => {
    const k = Array.from(sig.ctrlList).indexOf(c);
    return `(${sig.ctrlX[k]!.toFixed(0)}, ${sig.ctrlZ[k]!.toFixed(0)})`;
  };

  it('never send two ways that cross, or people and what goes straight over them', () => {
    const bad: string[] = [];
    let pairs = 0;
    for (const [c, list] of at) {
      const cycle = sig.stages.cycle[c]!;
      for (const a of list)
        for (const b of list) {
          if (b <= a) continue;
          let [i, j] = [sig.items[a]!, sig.items[b]!];
          if (i.type === WALK) [i, j] = [j, i];
          if (i.type === WALK || (i.from >= 0 && i.from === j.from)) continue;
          const meet =
            j.type === WALK ? straightOver(i, j) : i.ways.some((p) => j.ways.some((q) => waysCross(p, q)));
          if (!meet) continue;
          pairs++;
          for (let t = 0; t < cycle; t += 1)
            if (sig.phase(a, t) !== RED && sig.phase(b, t) !== RED) {
              bad.push(
                `${where(c)}: ${a} type ${i.type} from ${i.from} with ${b} type ${j.type} from ${j.from}`,
              );
              break;
            }
        }
    }
    console.log(`${at.size} junctions, ${pairs} pairs that cross, ${bad.length} together`);
    expect(bad).toEqual([]);
  });

  it('gives everyone a green in each cycle, with amber and a time all red after it', () => {
    const never: string[] = [];
    const cycles: number[] = [];
    for (const [c, list] of at) {
      const cycle = sig.stages.cycle[c]!;
      cycles.push(cycle);
      for (const n of list) {
        let green = 0;
        let was = sig.phase(n, -0.5);
        for (let t = 0; t < cycle; t += 0.5) {
          const s = sig.phase(n, t);
          if (s === GREEN) green += 0.5;
          if (was === GREEN && s === RED) never.push(`${where(c)}: ${n} from green to red`);
          if (was === RED && s === AMBER) never.push(`${where(c)}: ${n} from red to amber`);
          was = s;
        }
        if (green < 6)
          never.push(`${where(c)}: ${n} type ${sig.items[n]!.type} green ${green} s of ${cycle}`);
      }
    }
    cycles.sort((a, b) => a - b);
    const a = sig.audit();
    console.log(
      `cycles ${cycles[0]} to ${cycles[cycles.length - 1]} s, half under ${cycles[cycles.length >> 1]}; junctions by stages ${JSON.stringify(a.stages)}`,
    );
    expect(never).toEqual([]);
    expect([a.cross, a.never]).toEqual([[], []]);
    // (a junction of the east with many arms takes 185 s)
    expect(cycles[cycles.length - 1]).toBeLessThan(190);
  });

  it('lets people walk over every crossing with a light', async () => {
    const X = (sig as unknown as { items: Item[] }).items.filter((i) => i.type === WALK);
    const short = X.filter((i) => {
      const need = i.walk! / 1.25 - 3 - sig.stages.allRed[i.c]!;
      for (let t = 0; t < sig.stages.cycle[i.c]!; t++)
        if (sig.left(sig.items.indexOf(i), t) > need + 4) return false;
      return true;
    });
    expect(short.map((i) => `${where(i.c)}: ${i.walk!.toFixed(0)} m`)).toEqual([]);
  });
});
