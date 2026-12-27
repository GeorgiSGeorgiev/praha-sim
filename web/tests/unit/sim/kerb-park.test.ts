// Into a kerb space between two parked cars and out of it (kerb-park.ts): past it, back in, and nobody touched; the
// one behind leaves room for it. The way the bodies move is checked here, not by the driving code.
import { describe, expect, it } from 'vitest';
import { KIND } from '../../../src/sim/kinds';
import { OverlapCheck } from '../../lib/overlaps';
import { town, X, Z } from './town';

/** A street whose kerb is full but for one space; `free`: so many more behind it are free. */
function street(free = 0, other: number = KIND.car, pitch = 0) {
  const t = town(false, 1, false, 400);
  const { sys, w } = t;
  const P = sys.parking!;
  const l = t.link(-1, 0);
  const a = P.spStart[l]!;
  const b = P.spStart[l + 1]!;
  if (pitch) for (let k = a; k < b; k++) P.spS[k] = 90 + pitch * (k - a);
  // (in view: 200 m round the junction, and not the last of the street)
  let gap = a;
  while (P.spS[gap]! < 150) gap++;
  for (let k = a; k < b; k++)
    if (P.spS[k]! < 245 && k !== gap && !(k < gap && k >= gap - free)) {
      const s = w.agents.spawn(0, other, 0);
      P.occupy(w, k, s, other, l);
    }
  const check = new OverlapCheck();
  let deep = 0;
  let slide = 0;
  const was = new Map<number, [number, number, number]>();
  /** Steps until `over`, at most `secs`; how long it took. */
  const run = (over: () => boolean, secs: number): number => {
    for (let k = 0; k < secs * 10; k++) {
      if (over()) return k / 10;
      t.step();
      const A = w.agents;
      for (const p of check.find(A, [X - 190, Z - 60, X + 60, Z + 60], (s) => s, 0.02).vehicles)
        deep = Math.max(deep, p.depth);
      for (let s = 0; s < A.count; s++) {
        if (!A.id[s]) continue;
        const [x, z, h] = [A.pos[s * 4]!, A.pos[s * 4 + 2]!, A.pos[s * 4 + 3]!];
        const o = was.get(A.id[s]!);
        if (o) {
          const along = Math.abs((x - o[0]) * Math.cos(o[2]) + (z - o[1]) * Math.sin(o[2]));
          const side = Math.abs((z - o[1]) * Math.cos(o[2]) - (x - o[0]) * Math.sin(o[2]));
          slide = Math.max(slide, side - 0.4 * along, along - 1.7);
        }
        was.set(A.id[s]!, [x, z, h]);
      }
    }
    return Infinity;
  };
  return { ...t, P, l, gap, run, seen: () => [deep, slide] as const };
}

/** The car in slot `s` stands in the middle of its space, along the kerb. */
function straight(t: ReturnType<typeof street>, s: number): void {
  const o = s * 4;
  const A = t.w.agents;
  expect(Math.abs(A.pos[o]! - (X - 250 + t.P.spS[t.gap]!))).toBeLessThan(0.2);
  expect(Math.abs(A.pos[o + 2]! - (Z + t.P.kerbLat(t.l)))).toBeLessThan(0.1);
  expect(Math.abs(Math.atan2(Math.sin(A.pos[o + 3]!), Math.cos(A.pos[o + 3]!)))).toBeLessThan(0.03);
}

describe('parking at the kerb', () => {
  for (const [name, kind, other, free, pitch] of [
    ['a car between two cars', KIND.car, KIND.car, 0, 6.1],
    ['a car between two vans', KIND.car, KIND.van, 0, 6.7],
    ['a van between two cars', KIND.van, KIND.car, 0, 6.7],
    ['a car, free kerb behind the space', KIND.car, KIND.car, 4, 6.1],
  ] as const)
    it(`${name}: in, and out again`, () => {
      const t = street(free, other, pitch);
      const { V, P, sys, w } = t;
      const i = t.add(t.l, P.spS[t.gap]! - 60, t.link(1, 0, true), kind);
      const slot = V.slot[i]!;
      const j = t.add(t.l, P.spS[t.gap]! - 72, t.link(1, 0, true));
      P.reserve(t.gap, kind);
      V.park[i] = t.gap;
      sys.kerbs!.take(w, i);
      expect(V.park[i]).toBe(t.gap);
      expect(sys.kerbs!.back[i]! > 0).toBe(free === 0);
      expect(t.run(() => P.spSlot[t.gap] === slot, 60)).toBeLessThan(60);
      straight(t, slot);
      // the one behind waits and then drives on
      expect(t.run(() => V.link[j] !== t.l, 30)).toBeLessThan(30);
      t.run(() => false, 5);
      const out = (): boolean => sys['launch'](t.gap, t.l, slot) && P.vacate(t.gap) === slot;
      expect(out()).toBe(true);
      const me = (): number => V.slot.indexOf(slot);
      expect(t.run(() => me() < 0 || V.s[me()]! > P.spS[t.gap]! + 20, 40)).toBeLessThan(40);
      const [deep, slide] = t.seen();
      expect(deep).toBeLessThan(0.05);
      expect(slide).toBeLessThan(0.05);
    });

  it('two beside each other never pull out at once, and one held up for long is an ordinary car again', () => {
    const t = street(4, KIND.car, 6.1);
    const { P, V, sys, w } = t;
    const near = [0, 1, 2, 3, 4, 5, 6].map((q) => t.gap - q).filter((k) => P.spSlot[k]! >= 0);
    const k = near[0]!;
    const next = [k - 1, k + 1].find((q) => P.spSlot[q]! >= 0)!;
    const slot = P.spSlot[k]!;
    expect(sys['launch'](k, t.l, slot)).toBe(true);
    P.vacate(k);
    // (Masopust, 2026-12-27: they met in the middle of the street and stood there for good)
    expect(sys['launch'](next, t.l, P.spSlot[next]!)).toBe(false);
    const i = V.slot.indexOf(slot);
    expect(V.man[i]).toBe(1);
    // somebody parks across its way
    const o = slot * 4;
    const A = w.agents;
    const s = A.spawn(1, KIND.car);
    A.set(s, A.pos[o]! + 5.2, 0, A.pos[o + 2]! - 1.5, 0);
    t.run(() => V.man[i] !== 1, 30);
    expect(sys.kerbs!.busy(i)).toBe(false);
  });

  it('a space that is too short is left alone', () => {
    const t = street(0, KIND.van, 6);
    const i = t.add(t.l, t.P.spS[t.gap]! - 60, -1, KIND.truck35);
    t.P.reserve(t.gap, KIND.truck35);
    t.V.park[i] = t.gap;
    t.sys.kerbs!.take(t.w, i);
    expect(t.V.park[i]).toBe(-1);
    expect(t.P.spSlot[t.gap]).toBe(-1);
  });
});
