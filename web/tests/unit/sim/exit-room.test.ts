// Junctions and zebras stay clear (M9 round 1, traffic step 5): nobody drives in who cannot stand clear behind it.
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { town, X, Z, type Town } from './town';

/** Metres of the junction's middle that body i covers (0: it stands clear). */
function inBox(t: Town, i: number): boolean {
  const o = t.V.slot[i]! * 4;
  const P = t.w.agents.pos;
  const half = t.V.len[i]! / 2;
  for (let d = -half; d <= half; d += 0.5) {
    const x = P[o]! + Math.cos(P[o + 3]!) * d - X;
    const z = P[o + 2]! + Math.sin(P[o + 3]!) * d - Z;
    if (Math.max(Math.abs(x), Math.abs(z)) < 3) return true;
  }
  return false;
}

/** The last car of a queue stands `rear` m past the junction on the way out to the east. */
function queue(t: Town, rear: number, until: number): void {
  const out = t.link(1, 0, true);
  const i = t.add(out, rear + 4.5);
  t.V.hold[i] = t.V.s[i]!;
  let k = 0;
  t.after = () => {
    if (k++ > until * 10) t.V.hold[i] = Infinity;
  };
}

describe('room behind the junction', () => {
  for (const lights of [false, true])
    it.each([
      ['a car', KIND.car, 8],
      ['a lorry', KIND.truck18, 14],
    ])(`%s waits before it, and the street across stays open (lights: ${lights})`, (_, kind, rear) => {
      const t = town(false, 1, lights);
      queue(t, rear, 60);
      const a = t.add(t.link(-1, 0), 215, t.link(1, 0, true), kind);
      const b = t.add(t.link(0, -1), 170, t.link(0, 1, true));
      let stood = 0;
      let k = 0;
      let crossed = false;
      t.until(() => {
        if (t.V.v[a]! < 0.1 && inBox(t, a)) stood += 0.1;
        crossed ||= t.V.link[b] === t.link(0, 1, true) && t.V.s[b]! > 15;
        return crossed && ++k > 300;
      }, 58);
      expect(stood).toBe(0);
      expect(crossed).toBe(true);
      // (then the queue moves on, and it goes)
      const gone = t.until(() => t.V.link[a] === t.link(1, 0, true) && t.V.s[a]! > 25, 100);
      expect(gone).toBeLessThan(99);
      t.check();
    });

  it('of two who want into the last place only one drives in', () => {
    const t = town();
    queue(t, 14, 40);
    const out = t.link(1, 0, true);
    const a = t.add(t.link(-1, 0), 225, out);
    const b = t.add(t.link(0, 1), 225, out);
    let both = 0;
    t.until(() => {
      if ([a, b].filter((i) => t.V.link[i] === out || inBox(t, i)).length > 1) both += 0.1;
      return false;
    }, 38);
    expect(both).toBe(0);
    expect(t.until(() => [a, b].every((i) => t.V.link[i] === out && t.V.s[i]! > 20), 60)).toBeLessThan(59);
    t.check();
  });

  it('in a queue one stops before a zebra, and goes on when there is room behind it', () => {
    const t = town();
    const l = t.link(-1, 0);
    t.sys.exits!['add'](l, 180, 184.4);
    const front = t.add(l, 192);
    t.V.hold[front] = 192;
    const me = t.add(l, 140);
    t.until(() => t.V.stopT[me]! > 3, 30);
    expect(t.V.s[me]!).toBeLessThan(180.5);
    expect(t.V.s[me]!).toBeGreaterThan(174);
    t.V.hold[front] = 200;
    t.until(() => t.V.stopT[me]! > 3 && t.V.s[me]! > 181, 30);
    expect(t.V.s[me]! - t.V.len[me]!).toBeGreaterThan(184);
    t.check();
  });
});
