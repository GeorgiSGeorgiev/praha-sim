// The outline on the ground of every drawn vehicle, taken from the model the renderer draws (M9 round 1,
// traffic step 2): not from the sizes the simulation drives by. The overlap check (overlaps.ts) uses these
// alone, so a mistake in the driving code's own shapes cannot hide a collision from the tests.
import type * as THREE from 'three';
import {
  bikeShape,
  motoShape,
  OPT_BICYCLE,
  OPT_ESCOOTER,
  OPT_MOPED,
  OPT_MOTORCYCLE,
} from '../../src/render/agents/bike-shapes';
import { detailBatches } from '../../src/render/agents/detail-batches';
import { convexHull } from '../../src/render/agents/footprint';
import { KIND, kindLook } from '../../src/sim/kinds';

export interface Outline {
  /** Corners in metres: x along the heading, z to the right. */
  readonly x: Float64Array;
  readonly z: Float64Array;
  /** Farthest corner from the middle (m). */
  readonly r: number;
}

/** Parts higher than this (m) are over people and cars: a pantograph, a ladder (every body is lower). */
const TOP_M = 3;

function hullOf(geo: THREE.BufferGeometry, kind: number, mask: number): Outline {
  const look = kindLook(kind);
  const p = geo.getAttribute('position');
  const opt = geo.getAttribute('aOpt') as THREE.BufferAttribute | undefined;
  const pts: [number, number][] = [];
  for (let i = 0; i < p.count; i++) {
    const o = opt ? Math.round(opt.getX(i)) : 0;
    if (o && !(o & mask)) continue;
    if (p.getY(i) * look.height > TOP_M) continue;
    pts.push([p.getX(i) * look.length, p.getZ(i) * look.width]);
  }
  const h = convexHull(pts);
  return {
    x: Float64Array.from(h, (q) => q[0]),
    z: Float64Array.from(h, (q) => q[1]),
    r: Math.max(...h.map((q) => Math.hypot(q[0], q[1]))),
  };
}

let batches: ReturnType<typeof detailBatches> | null = null;
const cache = new Map<number, Outline>();

/** The outline of a vehicle of `kind` as it is drawn. */
export function outlineOf(kind: number): Outline {
  let o = cache.get(kind);
  if (o) return o;
  batches ??= detailBatches(1);
  const b = batches.kindDetail[kind];
  if (b) o = hullOf(b.mesh.geometry, kind, batches.kindMask[kind]!);
  else if (kind === KIND.motorcycle || kind === KIND.moped) {
    // (one batch for the two, scaled as the motorcycle: riders.ts)
    const mask = kind === KIND.moped ? OPT_MOPED : OPT_MOTORCYCLE;
    o = hullOf(motoShape(kindLook(KIND.motorcycle)), KIND.motorcycle, mask);
  } else if (kind === KIND.bicycle || kind === KIND.escooter || kind === 29) {
    const mask = kind === KIND.escooter ? OPT_ESCOOTER : OPT_BICYCLE;
    o = hullOf(bikeShape(kindLook(KIND.bicycle)), KIND.bicycle, mask);
  } else throw new Error(`no model for kind ${kind}`);
  cache.set(kind, o);
  return o;
}
