// One species' body and coat from its row in zoo.json.
import * as THREE from 'three';
import { bird, type Plumage } from './birds';
import { Body, type Frame } from './body';
import { BIRDS, COAT, CRAWLERS, QUADS, type Look } from './coats';
import type { SpeciesRow } from './data';
import { quadruped, type Coat } from './mammals';
import { crawler, kangaroo, seal, upright } from './others';
import { MAMMALS, PLUMAGES } from './species';

export interface Grown {
  geometry: THREE.BufferGeometry;
  frame: Frame;
  /** Texel 4 of its pose: the coat's colour and size; and the kind of coat. */
  coat: readonly [number, number, number, number];
  kind: number;
  /** 0 walks, 1 hops, 2 on two legs (animal-look.ts). */
  gait: number;
}

export const lookOf = (id: string): Look | undefined => MAMMALS[id] ?? PLUMAGES[id];

/** Whether males have a body of their own. */
export const twoLooks = (id: string): boolean => !!lookOf(id)?.male;

const PLAIN: Coat = { back: 0x8a7a66, belly: 0xb5a891 };

/** `fine`: 1 near, 0.5 far. */
export function grow(id: string, row: SpeciesRow, male: boolean, fine: number): Grown {
  const look = lookOf(id) ?? {};
  const m = male ? look.male : undefined;
  const b = new Body(fine);
  const [L, H] = [row.L, row.H];
  let frame: Frame;
  let gait = 0;
  const wing = BIRDS[row.form];
  const crawl = CRAWLERS[row.form];
  if (wing) {
    const p = {
      ...(look.p ?? { back: 0x8a7a66, belly: 0xb5a891, beak: 0x3a332b, legs: 0x5a5046 }),
      ...m?.p,
    } as Plumage;
    frame = bird(b, { ...wing, ...look.b, ...m?.b }, p, L, H);
    gait = 2;
  } else {
    const c = { ...(look.c ?? PLAIN), ...m?.c } as Coat;
    if (crawl) frame = crawler(b, crawl, c, L, H);
    else if (row.form === 'kangaroo') [frame, gait] = [kangaroo(b, c, L, H), 1];
    else if (row.form === 'sealion') frame = seal(b, c, L, H);
    else if (row.form === 'meerkat') [frame, gait] = [upright(b, c, L, H, 0.24), 2];
    else if (row.form === 'gibbon') [frame, gait] = [upright(b, c, L * 0.8, H, 0.52), 2];
    else {
      const q = { ...(QUADS[row.form] ?? QUADS.antelope!), ...look.q, ...m?.q };
      // antlers and a mane that only males have
      if (!male && row.form === 'deer' && id !== 'sob') delete q.horns;
      if (!male && row.form === 'moose') delete q.horns;
      frame = quadruped(b, q, c, L, H);
    }
  }
  const coat = m?.coat ?? look.coat ?? (wing ? [COAT.feathers, m?.p?.wing ?? look.p?.wing ?? 0x4a4038, 0.05 * Math.max(0.6, L)] : [COAT.fur, look.c?.back ?? 0x8a7a66, 0.08 * H]); // prettier-ignore
  const k = new THREE.Color(coat[1]);
  // (plain fur is only mottled a little)
  const dim = m?.coat || look.coat ? 1 : 0.72;
  return {
    geometry: b.geometry(),
    frame,
    coat: [k.r * dim, k.g * dim, k.b * dim, coat[2]],
    kind: coat[0],
    gait,
  };
}

/** Writes what stays the same of a slot's pose. */
export function still(
  p: { set(slot: number, texel: number, a: number, b: number, c: number, d: number): void },
  slot: number,
  g: Grown,
): void {
  // prettier-ignore
  p.set(slot, 3, g.frame.front, g.frame.hind, g.frame.belly, g.kind + Math.min(0.95, g.frame.stretch / 8));
  p.set(slot, 4, ...g.coat);
}
