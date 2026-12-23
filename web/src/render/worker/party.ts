// Party walls between buildings of one tile: exact shared footprint edges (quantized vertices).
import { BFLAG, type Tile } from '../../data/tile';

const GONE = BFLAG.landmarkHide | BFLAG.landmarkClip;

/**
 * Party walls: for every footprint edge (indexed by its first vertex), the highest roofMin (m above
 * base) of the *other* buildings in the tile that share that exact edge, or -Infinity. A wall is only
 * built above its neighbours, so walls between adjoining buildings cost nothing. M2b's facade edge
 * roles (party / exposed party) start from the same matching. A neighbour a landmark model replaces or
 * cuts hides nothing: its model stands on a plan of its own, and beside the Jindřišská tower one looked
 * through the missing end wall into the house (user 2026-12-23).
 */
export function partyTops(tile: Tile): Float32Array {
  const B = tile.buildings;
  const nv = B.xz.length / 2;
  const owner = new Map<string, number[]>(); // edge key -> [building, roofMin, building, roofMin, ...]
  const keys: string[] = new Array(nv);
  const bOf = new Uint32Array(nv);
  let ring = 0;
  let v = 0;
  for (let b = 0; b < B.count; b++) {
    const top = B.flags[b]! & GONE ? -Infinity : B.roofMin[b]! / 100;
    for (let r = 0; r < B.rings[b]!; r++, ring++) {
      const n = B.ringVerts[ring]!;
      for (let i = 0; i < n; i++) {
        const a = v + i;
        const c = v + ((i + 1) % n);
        const ka = B.xz[2 * a]! * 65536 + B.xz[2 * a + 1]!;
        const kc = B.xz[2 * c]! * 65536 + B.xz[2 * c + 1]!;
        const key = ka < kc ? `${ka},${kc}` : `${kc},${ka}`;
        keys[a] = key;
        bOf[a] = b;
        const list = owner.get(key);
        if (list) list.push(b, top);
        else owner.set(key, [b, top]);
      }
      v += n;
    }
  }
  const out = new Float32Array(nv).fill(-Infinity);
  for (let a = 0; a < nv; a++) {
    const list = owner.get(keys[a]!)!;
    if (list.length < 4) continue;
    let best = -Infinity;
    for (let k = 0; k < list.length; k += 2)
      if (list[k] !== bOf[a] && list[k + 1]! > best) best = list[k + 1]!;
    out[a] = best;
  }
  return out;
}
