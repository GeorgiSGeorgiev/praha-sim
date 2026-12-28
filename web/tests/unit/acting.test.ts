import { describe, expect, it } from 'vitest';
import { bake, HZ, type Play, sample, type Size } from '../../src/core/acting/bake';
import { faults } from '../../src/core/acting/check';
import { MOVES, REPLIES } from '../../src/core/acting/moves';
import { newRig, R } from '../../src/core/acting/rig';
import { ACT, type Step } from '../../src/core/film-take';

const ONE: Size = { wide: 1, high: 1, hold: 0 };
const flat = (x: number): number => x * 0;
const slope = (x: number): number => -0.2 * x;
/** Treads of 30 cm, 16 cm each, down along x from 0. */
const stairs = (x: number): number => -0.16 * Math.min(14, Math.max(0, Math.floor(x / 0.3) + 1));
const up = (x: number): number => stairs(5 - x);
const player = (...steps: Step[]) => ({ card: -1, look: 'suit', steps });
const run = (play: Play, ground = flat) => {
  const sizes = play.acts!.map(() => ONE);
  const b = bake(play, sizes, ground);
  const act = (i: number, t: number): number => {
    const s = play.acts![i]!.steps;
    let a = s[0]![4];
    for (const q of s) if (q[0] <= t) a = q[4];
    return a;
  };
  const bad = faults(b, sizes, ground, act);
  return { b, bad: bad.map((q) => `${q.who} ${q.what} ${q.m.toFixed(3)} at ${q.t}`) };
};

describe('those who play a scene', () => {
  it.each([
    ['level', flat],
    ['down a slope', slope],
    ['down stairs', stairs],
    ['up stairs', up],
  ] as const)('walk, turn, run and stop with feet that stand (%s)', (_, ground) => {
    const { b, bad } = run(
      { len: 16, acts: [player([0, 0, 0, 0, ACT.stand], [1, 0, 0, null, ACT.walk], [5, 5, 0, null, ACT.walk], [8, 5, 4, null, ACT.run], [11, -4, 6, null, ACT.stand])] }, // prettier-ignore
      ground,
    );
    expect(bad).toEqual([]);
    // both feet are used, and neither is off the ground for long
    const s = b.stands[0]!;
    expect([...s].filter((v) => v === 1).length).toBeGreaterThan(40);
    expect([...s].filter((v) => v === 2).length).toBeGreaterThan(40);
  });

  it.each(Object.keys(MOVES))('%s lands where it should, with every answer', (move) => {
    for (const reply of REPLIES) {
      if ((reply === 'thrown') !== (move === 'throw')) continue;
      const { b, bad } = run({
        len: 6,
        acts: [player([0, 0, 0, 0, ACT.fight], [6, 0, 0, 0, ACT.fight]), player([0, 1.6, 0.4, Math.PI, ACT.fight], [6, 1.6, 0.4, 0, ACT.fight])], // prettier-ignore
        fights: [
          [1.5, 1, 0, 'jab', 'blocks'],
          [2.6, 0, 1, move, reply],
        ],
      });
      expect(bad, `${move} ${reply}`).toEqual([]);
      expect(b.blows).toHaveLength(2);
    }
  });

  it('who is knocked down lies on the ground, and stands again when they get up', () => {
    const { b, bad } = run({
      len: 9,
      acts: [player([0, 0, 0, 0, ACT.fight], [9, 0, 0, 0, ACT.fight]), player([0, 1.2, 0, Math.PI, ACT.fight], [9, 1.2, 0, Math.PI, ACT.fight])], // prettier-ignore
      fights: [
        [1.5, 0, 1, 'cross', 'drops'],
        [5, 1, -1, 'rise', ''],
      ],
    });
    expect(bad).toEqual([]);
    const r = newRig();
    const p = { x: 0, y: 0, z: 0, h: 0 };
    sample(b, 1, 3.5, p, r);
    expect(r[R.hipY]).toBeLessThan(0.16);
    expect(r[R.lean]).toBeLessThan(-1.3);
    sample(b, 1, 7.5, p, r);
    expect(r[R.hipY]).toBeGreaterThan(0.7);
  });

  it('the barrel points at what is hit, and the muzzle is where the hand is', () => {
    const { b } = run({
      len: 4,
      acts: [player([0, 0, 0, 0, ACT.stand], [0.5, 0, 0, 0, ACT.aim]), player([0, 5, 3, Math.PI, ACT.stand])],
      shots: [
        [1.5, 0, 1, 0, 0, 0, 'person'],
        [2.6, 0, -1, 6, -2, 0.7, 'metal'],
      ],
    });
    for (const s of b.shots) {
      const d = s.hit.map((v, k) => v - s.muzzle[k]!) as [number, number, number];
      const r = newRig();
      const p = { x: 0, y: 0, z: 0, h: 0 };
      sample(b, 0, Math.round(s.t * HZ) / HZ, p, r);
      const to = p.h + r[R.aimTo]!;
      expect(Math.abs(Math.atan2(Math.sin(to - Math.atan2(d[2], d[0])), Math.cos(to - Math.atan2(d[2], d[0]))))).toBeLessThan(0.02); // prettier-ignore
      expect(r[R.aimUp]!).toBeCloseTo(Math.atan2(d[1], Math.hypot(d[0], d[2])), 1);
      expect(Math.hypot(s.muzzle[0], s.muzzle[2])).toBeLessThan(0.95);
      expect(s.muzzle[1]).toBeGreaterThan(1.2);
    }
  });
});
