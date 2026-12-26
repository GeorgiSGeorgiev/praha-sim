// The parts of the way out of a jam, each by itself (M9 round 1, traffic steps 7 and 8).
import { describe, expect, it } from 'vitest';
import { deeper } from '../../../src/sim/obb';
import { MIN_TURN_R, steerHeading } from '../../../src/sim/traffic/path';
import { FairTurn } from '../../../src/sim/traffic/fair-turn';
import type { Move, Moves } from '../../../src/sim/traffic/moves';
import { Stuck } from '../../../src/sim/traffic/stuck';
import { type Vehicles, WHY_CAR, WHY_SIGNAL } from '../../../src/sim/traffic/vehicles';
import type { SimWorld } from '../../../src/sim/world';

describe('two bodies that touch', () => {
  it('do not creep into each other, however small the steps', () => {
    let x = 0;
    for (let k = 0; k < 2000; k++) {
      const to = x + 0.02;
      if (!deeper(to, 0, 0, 2.2, 0.9, 0.05, x, 0, 0, 4.6, 0.3, 0, 2.2, 0.9)) x = to;
    }
    expect(x).toBeLessThan(0.21);
  });
  it('may part', () => {
    expect(deeper(-0.1, 0, 0, 2.2, 0.9, 0.05, 0, 0, 0, 4.3, 0, 0, 2.2, 0.9)).toBe(false);
  });
});

describe('a car does not turn on the spot', () => {
  it('standing it keeps its heading; driving it turns as its wheels let it', () => {
    let h = 0;
    for (let k = 0; k < 500; k++) h = steerHeading(h, 1.5, 0, 0, 1);
    expect(h).toBe(0);
    expect(steerHeading(0, 1.5, 0, 0.45, 1)).toBeLessThan(0.45 / MIN_TURN_R + 0.005);
  });
});

describe('everybody gets a turn', () => {
  const V = { cap: 4, alive: [1, 1, 1, 1], kind: [1, 1, 1, 1], len: [4, 4, 4, 4] } as unknown as Vehicles;
  const way = (id: number, entry: number, out: number): Move =>
    ({ id, entry, lane: 0, outLane: 0, chain: [out] }) as unknown as Move;
  const [side, main, other] = [way(0, 1, 9), way(1, 2, 9), way(2, 3, 7)];
  const moves = {
    list: [side, main, other],
    meet: (a: Move, b: Move) => (a === other && b === side ? {} : null),
  };
  const waited = (room: boolean): [FairTurn, number] => {
    const f = new FairTurn(1, V, moves as unknown as Moves);
    let t = 0;
    for (; t < 29; t += 0.1) f.ask(0, 0, side, t, room);
    expect(f.before(0, 1, main, t)).toBe(-1);
    for (; t < 31; t += 0.1) f.ask(0, 0, side, t, room);
    return [f, t];
  };
  it('who waited half a minute is next; those whose way it crosses hold back, until it is gone', () => {
    const [f, t] = waited(true);
    expect(f.before(0, 1, main, t)).toBe(0);
    expect(f.before(0, 2, other, t)).toBe(0);
    expect(f.before(0, 0, side, t)).toBe(-1);
    expect(f.before(0, 1, main, t + 1)).toBe(-1);
  });
  it('with no room behind the junction only those who want the same room hold back', () => {
    const [f, t] = waited(false);
    expect(f.before(0, 1, main, t)).toBe(0);
    expect(f.before(0, 2, other, t)).toBe(-1);
  });
});

describe('the stuck watch', () => {
  /** Four vehicles in a row or a ring for so many seconds; who was taken away. */
  const run = (secs: number, why: number[], by: number[], hidden: boolean): [number[], Stuck] => {
    const n = why.length;
    const V = {
      n,
      alive: new Uint8Array(n).fill(1),
      slot: Int32Array.from({ length: n }, (_, i) => i),
      why,
      whySlot: by,
      hold: new Array(n).fill(Infinity),
      crash: new Uint8Array(n),
      park: new Int32Array(n).fill(-1),
      keep: new Uint8Array(n),
      man: new Uint8Array(n),
    } as unknown as Vehicles;
    const w = {
      tick: 0,
      dt: 0.1,
      agents: { id: Uint32Array.from({ length: n }, (_, i) => i + 1), pos: new Float32Array(n * 4), waitFor: new Int32Array(n).fill(-1) },
      window: { hidden: () => hidden },
    }; // prettier-ignore
    const s = new Stuck(n);
    const gone: number[] = [];
    for (; w.tick < secs * 10; w.tick++)
      s.tick(w as unknown as SimWorld, V, V.slot, new Uint8Array(n), w.tick / 10, (_, i) => {
        gone.push(i);
        V.alive[i] = 0;
      });
    return [gone, s];
  };
  it('a queue before a red light is no reason to worry', () => {
    const [gone, s] = run(400, [WHY_CAR, WHY_CAR, WHY_SIGNAL], [1, 2, -1], true);
    expect(gone).toEqual([]);
    expect(s.n.longest).toBe(0);
  });
  it('a closed circle, and who waits behind it, is; out of sight one is taken away after three minutes', () => {
    const [gone, s] = run(235, [WHY_CAR, WHY_CAR, WHY_CAR], [1, 0, 1], true);
    expect(s.n.longest).toBeGreaterThan(170);
    expect(gone.length).toBe(1);
    expect(s.n.removed).toBe(1);
    expect(run(200, [WHY_CAR, WHY_CAR], [1, 0], true)[0]).toEqual([]);
  });
  it('never where somebody sees it', () => {
    expect(run(400, [WHY_CAR, WHY_CAR], [1, 0], false)[0]).toEqual([]);
  });
});
