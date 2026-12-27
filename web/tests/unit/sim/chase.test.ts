import { describe, expect, it } from 'vitest';
import { KIND, KIND_LOOK } from '../../../src/sim/kinds';
import { AgentPool } from '../../../src/sim/agents';
import { Chase, CUE, Script } from '../../../src/sim/events/chase';
import { FLAG_PARKED, FLAG_WRECK } from '../../../src/sim/protocol';
import type { SimWorld } from '../../../src/sim/world';
import { SLUNG_S, TOW_S, towPose } from '../../../src/sim/events/chase-tow';
import { overlapObb } from './helpers-obb';

// the loop of the shoot (round Josefov), every 24 m as `pp.py gatherings` prints it
const WAY =
  '-321,-474 -302,-488 -282,-502 -261,-514 -244,-505 -234,-482 -227,-460 -242,-441 -260,-426 -279,-411 -297,-395 -313,-378 -326,-357 -339,-337 -351,-316 -358,-293 -365,-270 -372,-247 -378,-224 -376,-203 -354,-194 -331,-187 -309,-178 -286,-172 -262,-168 -239,-174 -217,-183 -195,-192 -173,-201 -150,-210 -128,-218 -107,-230 -86,-242 -77,-260 -85,-282 -78,-298 -55,-303 -53,-325 -54,-349 -57,-373 -59,-397 -61,-420 -63,-444 -64,-468 -66,-492 -70,-516 -75,-539 -80,-563 -91,-581 -115,-577 -138,-569 -160,-560 -182,-551 -204,-541 -226,-531 -247,-521 -269,-510 -289,-497 -309,-483';

const track = (() => {
  const p = WAY.split(' ').map((s) => s.split(',').map(Number) as [number, number]);
  const out: number[] = [];
  p.forEach(([x, z], k) => {
    const [a, b] = p[(k + 1) % p.length]!;
    const steps = k === p.length - 1 ? 2 : 3;
    for (let q = 0; q < steps; q++) out.push(x + ((a - x) * q) / steps, z + ((b - z) * q) / steps, 3.1);
  });
  return out;
})();
const S = new Script(track);
const KINDS = [
  KIND.hyper,
  KIND.suv,
  KIND.saloon,
  KIND.suv,
  KIND.saloon,
  KIND.car,
  KIND.carSmall,
  KIND.estate,
  KIND.van,
];
const at = (k: number, t: number) => S.pose(k, t, { x: 0, z: 0, h: 0 });

describe('the agent chase', () => {
  it('lasts long enough to watch, not too long', () => {
    expect(S.time).toBeGreaterThan(60);
    expect(S.time).toBeLessThan(110);
  });

  it('moves without a jump: speeds of cars, no sudden turn', () => {
    const DT = 0.1;
    for (let k = 0; k < 9; k++) {
      let p = at(k, 0);
      let fast = 0;
      let last = 0;
      for (let t = DT; t < S.time + 10; t += DT) {
        const q = at(k, t);
        const v = Math.hypot(q.x - p.x, q.z - p.z) / DT;
        fast = Math.max(fast, v);
        expect(Math.abs(v - last), `car ${k} at ${t.toFixed(1)}: speed`).toBeLessThan(
          k >= 2 && k < 5 ? 4 : 1.6,
        );
        last = v;
        const turn = Math.abs(Math.atan2(Math.sin(q.h - p.h), Math.cos(q.h - p.h))) / DT;
        expect(turn, `car ${k} at ${t.toFixed(1)}`).toBeLessThan(k >= 2 && k < 5 ? 5 : 2.6);
        p = q;
      }
      expect(fast, `car ${k}`).toBeLessThan(33);
    }
  });

  it('no two cars stand or drive in each other', () => {
    for (let t = 0; t < S.time + 10; t += 0.1)
      for (let a = 0; a < 9; a++)
        for (let b = a + 1; b < 9; b++) {
          const [p, q] = [at(a, t), at(b, t)];
          if (Math.hypot(p.x - q.x, p.z - q.z) > 6) continue;
          const [A, B] = [KIND_LOOK[KINDS[a]!]!, KIND_LOOK[KINDS[b]!]!];
          expect(overlapObb(p, A, q, B), `cars ${a} and ${b} at ${t.toFixed(1)} s`).toBe(false);
        }
  });

  it('drifts in its corners and keeps to the street', () => {
    let drift = 0;
    for (let t = 0; t < S.time; t += 0.1) {
      const p = at(0, t);
      const i = Math.round(S.along(0, t));
      drift = Math.max(
        drift,
        Math.abs(Math.atan2(Math.sin(p.h - S.line.h[i]!), Math.cos(p.h - S.line.h[i]!))),
      );
      expect(Math.hypot(p.x - S.line.x[i]!, p.z - S.line.z[i]!)).toBeLessThan(3.4);
    }
    expect(drift).toBeGreaterThan(0.25);
  });

  it('has its wrecks towed away, past everything that still stands there', () => {
    const o = KIND_LOOK[KIND.tow]!;
    for (let k = 0; k < 3; k++) {
      let seen = 0;
      for (let a = 0; a < TOW_S; a += 0.2) {
        const p = towPose(S, k, a, { x: 0, z: 0, h: 0 });
        if (!p) continue;
        seen++;
        for (let b = 0; b < 9; b++) {
          if (b === 2 + k && a > SLUNG_S) continue;
          const q = at(b, S.time + a);
          expect(
            overlapObb(p, o, q, KIND_LOOK[KINDS[b]!]!),
            `truck ${k} and car ${b} at ${a.toFixed(1)}`,
          ).toBe(false);
        }
      }
      expect(seen).toBeGreaterThan(100);
    }
  });

  it('loses the three black cars one after the other, each by another gadget', () => {
    const t = S.lost.map((l) => l.t);
    expect(t[1]! - t[0]!).toBeGreaterThan(8);
    expect(t[2]! - t[1]!).toBeGreaterThan(8);
    const kinds = new Set<number>();
    for (let k = 0; k < S.cues.length; k += 7) kinds.add(S.cues[k]!);
    expect([...kinds].sort()).toEqual([CUE.rocket, CUE.smoke, CUE.blast, CUE.slick, CUE.steam]);
    // a wreck stands where it came to rest
    for (let k = 2; k < 5; k++) {
      const [p, q] = [at(k, S.lost[k - 2]!.t + 5), at(k, S.lost[k - 2]!.t + 12)];
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.01);
    }
  });

  it('leaves wrecks in their own paint: dented, never marked as cars left in a flood', () => {
    const agents = new AgentPool(64);
    const w = { agents, tick: 0, signals: null } as unknown as SimWorld;
    const chase = new Chase(S, 5);
    const until = S.lost[2]!.t + 6;
    for (let n = 0; n < 6000 && chase.t < until; n++, w.tick++) chase.tick(w, 0.1);
    expect(chase.t).toBeGreaterThanOrEqual(until);
    for (const s of chase.view().cars.slice(2, 5)) {
      expect(agents.flags[s]! & FLAG_WRECK).toBe(FLAG_WRECK);
      expect(agents.flags[s]! & FLAG_PARKED).toBe(0);
    }
  });
});
