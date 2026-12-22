// Tunnel mouths without grass inside (user item 8, 2026-12-03): the terrain is a 10 m height field,
// so behind a portal's headwall it slopes from the cutting up to the hill raised over the tube, and
// that slope ran through the tube: lit grass showed inside the arch. The ground shader now drops the
// terrain inside the tube of the nearest portals (between the track and the crown, from the
// headwall to the end of the drawn tube), so the opening shows the tube's walls, vault and floor
// (worker/tunnel-portal.ts). Portal positions and heights come from data/portals.json (14_pack).
import * as THREE from 'three';

/** Portals masked at once (the nearest to the camera). */
export const PORTAL_N = 8;
/** Length of the drawn tube behind the headwall (worker/tunnel-portal.ts TUBE_M). */
export const PORTAL_TUBE_M = 14;
/** Portals farther than this from the camera target are not masked (m). */
const REACH_M = 700;
/** The nearest set is chosen again after the camera target moved this far (m). */
const RESORT_M = 25;

export interface PortalRec {
  x: number;
  z: number;
  dx: number;
  dz: number;
  half: number;
  y: number | null;
  crown: number | null;
}

/** x, z, dx, dz per masked portal. */
export const PORTAL_A = { value: Array.from({ length: PORTAL_N }, () => new THREE.Vector4(0, 0, 1, 0)) };
/** track, crown, half width, tube length (0: unused slot). */
export const PORTAL_B = { value: Array.from({ length: PORTAL_N }, () => new THREE.Vector4(0, 0, 0, 0)) };

/**
 * Every tunnel mouth of the area (also those without heights, which are not masked): x, z, dx, dz,
 * half width per mouth, for the agent layer's "still in the mouth" test. The 8 masked portals are only
 * the nearest to the camera target; a train at the next mouth over vanished at the headwall instead
 * of entering it (user 2026-12-09).
 */
export const MOUTHS = { n: 0, a: new Float32Array(0) };

/** Along a tunnel's axis (m, into the hill): from where in front of the mouth, and how far in, liftAt rules. */
const LIFT_OUT_M = 12;
const LIFT_FREE_M = 3;
const LIFT_IN_M = 90;

/**
 * How much of the drawn ground's height over a vehicle's own counts at (x, z): 1 in the open, 0 at a tunnel's
 * mouth and in the tunnel, where the drawn ground is the hill over it. Vehicles were lifted onto the
 * hill as they drove in ("teleport to the top of the tunnel", user 2026-12-22).
 */
export function liftAt(x: number, z: number): number {
  const M = MOUTHS.a;
  let share = 1;
  for (let o = 0; o < MOUTHS.n * 5; o += 5) {
    const rx = x - M[o]!;
    const rz = z - M[o + 1]!;
    const along = rx * M[o + 2]! + rz * M[o + 3]!;
    if (along < -LIFT_OUT_M || along > LIFT_IN_M) continue;
    if (Math.abs(rz * M[o + 2]! - rx * M[o + 3]!) > M[o + 4]! + 2) continue;
    share = Math.min(share, Math.max(0, (-along - LIFT_FREE_M) / (LIFT_OUT_M - LIFT_FREE_M)));
  }
  return share;
}

export const PORTAL_DECL = /* glsl */ `
uniform vec4 uPortA[${PORTAL_N}];
uniform vec4 uPortB[${PORTAL_N}];
`;

/** Needs `vGroundWp` (world position of the fragment). */
export const PORTAL_DISCARD = /* glsl */ `
for (int i = 0; i < ${PORTAL_N}; i++) {
  vec4 pa = uPortA[i];
  vec4 pb = uPortB[i];
  if (pb.w <= 0.0) continue;
  vec2 pr = vGroundWp.xz - pa.xy;
  float pAlong = dot(pr, pa.zw);
  float pSide = abs(pr.y * pa.z - pr.x * pa.w);
  if (pAlong > 0.0 && pAlong < pb.w && pSide < pb.z && vGroundWp.y > pb.x + 0.15 && vGroundWp.y < pb.y + 0.3) discard;
}
`;

export class PortalMask {
  private readonly list: PortalRec[];
  private lastX = Infinity;
  private lastZ = Infinity;
  private readonly order: number[];
  private readonly dist: Float64Array;

  constructor(portals: PortalRec[]) {
    MOUTHS.n = portals.length;
    MOUTHS.a = new Float32Array(portals.length * 5);
    portals.forEach((p, i) => MOUTHS.a.set([p.x, p.z, p.dx, p.dz, p.half], i * 5));
    this.list = portals.filter((p) => p.y !== null && p.crown !== null);
    this.order = this.list.map((_, i) => i);
    this.dist = new Float64Array(this.list.length);
  }

  /** Choose the portals nearest to (x, z) when it moved far enough. */
  update(x: number, z: number): void {
    if (Math.hypot(x - this.lastX, z - this.lastZ) < RESORT_M) return;
    this.lastX = x;
    this.lastZ = z;
    for (let i = 0; i < this.list.length; i++) {
      const p = this.list[i]!;
      this.dist[i] = Math.hypot(p.x - x, p.z - z);
    }
    this.order.sort((a, b) => this.dist[a]! - this.dist[b]!);
    for (let k = 0; k < PORTAL_N; k++) {
      const i = this.order[k];
      const b = PORTAL_B.value[k]!;
      if (i === undefined || this.dist[i]! > REACH_M) {
        b.w = 0;
        continue;
      }
      const p = this.list[i]!;
      PORTAL_A.value[k]!.set(p.x, p.z, p.dx, p.dz);
      b.set(p.y!, p.crown!, p.half - 0.05, PORTAL_TUBE_M);
    }
  }
}
