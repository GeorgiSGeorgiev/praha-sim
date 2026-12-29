// Where the small things of a park stand: seeded by place, so that a spot looks the same whenever one comes back.
// What grows is decided by the ground's class; how much of it, by noise (estimates). No three.js.
import { SHORE_THING } from '../worker/shore';

export const THING = { ...SHORE_THING, tuft: 5, under: 6, sapling: 7, butterfly: 8 } as const;
export const THINGS = 9;
/** x, y, z, turn, size, kind. */
export const ROW = 6;
/** Seen to this far (m), by kind; they come up out of the ground over the last fifth of it. */
export const REACH_M = [150, 230, 230, 120, 170, 42, 120, 170, 40] as const;

const LAWN = new Set([15, 17, 18, 19, 20, 21, 24, 25]);
const MEADOW = 33;
const WOOD = new Set([16, 34]);
const CANOPY = 128;

const hash = (x: number, z: number, k: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

export interface Ground {
  /** Class of the ground with the flag of the crowns over it; 255: none. */
  classAt(x: number, z: number): number;
  heightAt(x: number, z: number): number;
}

/** Everything of one kind of cell in the square from (x0, z0), `size` wide. `fine`: tufts, else undergrowth. */
export function sow(g: Ground, x0: number, z0: number, size: number, fine: boolean): Float32Array {
  const out: number[] = [];
  const step = fine ? 0.8 : 2.1;
  const n = Math.round(size / step);
  const d = size / n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const cx = x0 + i * d;
      const cz = z0 + j * d;
      const x = cx + d * hash(cx, cz, 1);
      const z = cz + d * hash(cx, cz, 2);
      const c = g.classAt(x, z);
      if (c === 255) continue;
      const under = c & ~CANOPY;
      const r = hash(cx, cz, 3);
      let kind = -1;
      let tall = 0;
      if (fine) {
        if (under === MEADOW && r < 0.85) [kind, tall] = [THING.tuft, 0.45 + 0.35 * hash(cx, cz, 4)];
        else if (LAWN.has(under) && r < (c & CANOPY ? 0.3 : 0.6))
          [kind, tall] = [THING.tuft, 0.06 + 0.07 * hash(cx, cz, 4)];
        else if (WOOD.has(under) && r < 0.16) [kind, tall] = [THING.tuft, 0.25 + 0.2 * hash(cx, cz, 4)];
      } else if (WOOD.has(under)) {
        // thickets and open places
        const thick = hash(Math.floor(x / 9), Math.floor(z / 9), 5) * 0.6 + 0.12;
        if (r < thick) [kind, tall] = [THING.under, 0.45 + 0.9 * hash(cx, cz, 4)];
        else if (r > 0.94) [kind, tall] = [THING.sapling, 0.8 + 0.9 * hash(cx, cz, 4)];
        else if (r > 0.925) [kind, tall] = [THING.stone, 0.2 + 0.35 * hash(cx, cz, 4)];
      } else if (under === MEADOW && r > 0.985) [kind, tall] = [THING.under, 0.5 + 0.4 * hash(cx, cz, 4)];
      if (fine && kind < 0 && hash(cx, cz, 9) > (under === MEADOW ? 0.991 : LAWN.has(under) ? 0.9985 : 1))
        [kind, tall] = [THING.butterfly, 0.8 + 0.4 * hash(cx, cz, 4)];
      if (kind < 0) continue;
      const y = g.heightAt(x, z);
      if (Number.isFinite(y)) out.push(x, y - 0.03, z, hash(cx, cz, 6) * Math.PI * 2, tall, kind);
    }
  return Float32Array.from(out);
}
