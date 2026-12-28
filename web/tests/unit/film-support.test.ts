// Nothing of a set hangs in the air (user 2026-12-28: signs that float): every part of every piece reaches the ground,
// the wall it hangs on or, through its own parts, one of them; and every painted sign lies on a panel of its piece.
import { describe, expect, it } from 'vitest';
import { GeoBuilder } from '../../src/render/agents/geo-builder';
import { FILM_PIECES } from '../../src/render/street/film/pieces';
import { FACES } from '../../src/render/street/film/signs';
import { SET_PIECES } from '../../src/render/street/set-pieces';

type Box = [number, number, number, number, number, number];
const PIECES = { ...SET_PIECES, ...FILM_PIECES };
/** Parts that nearly touch belong together (m). */
const TOUCH_M = 0.04;
/** Lie on the water; hangs on the car it belongs to. */
const AFLOAT = new Set(['ahab', 'safeboat']);
const ON_A_CAR = new Set(['minitrim', 'opendoor', 'beacon']);

function parts(name: string): Box[] {
  const g = new GeoBuilder();
  PIECES[name]!(g);
  const p = g.build(1, 1, 1).getAttribute('position').array;
  const out: Box[] = [];
  for (let i = 0; i < p.length; i += 9) {
    const b: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 9; k++) {
      b[k % 3] = Math.min(b[k % 3]!, p[i + k]!);
      b[(k % 3) + 3] = Math.max(b[(k % 3) + 3]!, p[i + k]!);
    }
    out.push(b);
  }
  return out;
}
const near = (a: Box, b: Box): boolean =>
  [0, 1, 2].every((j) => a[j]! <= b[j + 3]! + TOUCH_M && b[j]! <= a[j + 3]! + TOUCH_M);

/** The parts that nothing holds. */
function loose(all: Box[], held: (b: Box) => boolean): string[] {
  const open = new Set(all.keys());
  const next = all.flatMap((b, i) => (held(b) ? [i] : []));
  for (const i of next) open.delete(i);
  const spread = (): Box | null => {
    let m: Box | null = null;
    while (next.length) {
      const b = all[next.pop()!]!;
      m = m ? ([0, 1, 2, 3, 4, 5].map((k) => (k < 3 ? Math.min : Math.max)(m![k]!, b[k]!)) as Box) : b;
      for (const j of open)
        if (near(b, all[j]!)) {
          open.delete(j);
          next.push(j);
        }
    }
    return m;
  };
  spread();
  const out: string[] = [];
  while (open.size) {
    const i = [...open][0]!;
    open.delete(i);
    next.push(i);
    out.push(
      spread()!
        .map((v) => v.toFixed(2))
        .join(' '),
    );
  }
  return out;
}

describe('what a set is made of', () => {
  for (const name of Object.keys(PIECES)) {
    if (ON_A_CAR.has(name)) continue;
    it(`${name} holds together`, () => {
      const all = parts(name);
      const low = Math.min(...all.map((b) => b[1]));
      const back = Math.min(...all.map((b) => b[0]));
      const onGround = low < 0.15;
      expect(
        loose(all, (b) =>
          onGround ? b[1] < (AFLOAT.has(name) ? 0.3 : Math.max(0, low) + 0.06) : b[0] < back + 0.06,
        ),
      ).toEqual([]);
    });
  }
  it('every sign lies on its piece', () => {
    const off: string[] = [];
    for (const [name, list] of Object.entries(FACES)) {
      if (!PIECES[name]) continue;
      const all = parts(name);
      for (const s of list) {
        const at: Box = [s.x, s.y - 0.05, s.z - 0.05, s.x, s.y + 0.05, s.z + 0.05];
        if (!all.some((b) => near(at, b))) off.push(`${name} ${s.art}`);
      }
    }
    expect(off).toEqual([]);
  });
});
