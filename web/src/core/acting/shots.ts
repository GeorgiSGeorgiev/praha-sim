// Arms, eyes and barrel on what is shot at, the kick after the shot.
import { MUZZLE } from './held';
import { ease } from './poses';
import { onTrunk, R, RIG, type Rig, type V3 } from './rig';
import { clamp, DT, HZ, type ShotRow, type Size, toBody, toWorld } from './scene';

/** The shot somebody aims for now: the next one, or the last. */
export function shotOf(shots: readonly ShotRow[], i: number, t: number): ShotRow | null {
  let last: ShotRow | null = null;
  for (const s of shots) {
    if (s[1] !== i) continue;
    last = s;
    if (s[0] >= t - 0.22) break;
  }
  return last;
}

/** What a shot is at: the chest of somebody, or a place. */
export function target(
  s: ShotRow,
  f: number,
  root: readonly Float32Array[],
  rig: readonly Float32Array[],
  sizes: readonly Size[],
  out: V3,
): V3 {
  if (s[2] < 0) {
    out[0] = s[3];
    out[1] = s[5];
    out[2] = s[4];
    return out;
  }
  const r = rig[s[2]]!.subarray(f * RIG, f * RIG + RIG);
  onTrunk(r, 0.08, 1.28, 0.04, out);
  return toWorld(root[s[2]]!, f, sizes[s[2]]!, [out[0], out[1], out[2]], out);
}

export function aimAt(
  r: Rig,
  i: number,
  f: number,
  s: ShotRow,
  shots: readonly ShotRow[],
  root: readonly Float32Array[],
  rig: readonly Float32Array[],
  sizes: readonly Size[],
): void {
  const p: V3 = [0, 0, 0];
  // (once hit, what goes down is not followed by the barrel)
  const g = Math.min(f, Math.round(s[0] * HZ));
  target(s, s[2] >= 0 ? g : f, root, rig, sizes, p);
  toBody(root[i]!, f, sizes[i]!, p, p);
  const [e0, y0] = [r[R.hipX]! + 0.05, r[R.hipY]! + 0.57];
  const far = Math.max(0.5, Math.hypot(p[0] - e0, p[2]));
  const up = clamp(Math.atan2(p[1] - y0, far), -0.6, 0.6);
  const to = clamp(Math.atan2(p[2], p[0] - e0), -0.7, 0.7);
  let kick = 0;
  for (const q of shots) {
    const e = f * DT - q[0];
    if (q[1] === i && e >= 0 && e < 0.6) kick += e < 0.035 ? 1 : Math.exp(-(e - 0.035) / 0.085);
  }
  const reach = 0.47 - 0.07 * kick;
  const [cu, su] = [Math.cos(up), Math.sin(up)];
  for (const [k, z] of [
    [R.handR, 0.035],
    [R.handL, -0.03],
  ] as const) {
    // prettier-ignore
    r[k] = e0 + reach * cu * Math.cos(to);
    r[k + 1] = y0 - 0.02 + reach * su + 0.05 * kick;
    r[k + 2] = z + reach * cu * Math.sin(to);
  }
  r[R.handL]! -= 0.02;
  // along the line from the hand to what it hits, the muzzle up for a moment after it
  const d = [p[0] - r[R.handR]!, p[1] - r[R.handR + 1]! - MUZZLE.over, p[2] - r[R.handR + 2]!] as const;
  const calm = f * DT - s[0] >= -0.01 && kick > 0.98 ? 0 : kick;
  r[R.aimUp] = Math.atan2(d[1], Math.hypot(d[0], d[2])) + 0.3 * calm;
  r[R.aimTo] = Math.atan2(d[2], d[0]);
  r[R.lean]! -= 0.05 * kick;
  r[R.nod] = clamp(-up, -0.5, 0.5);
  r[R.look] = to - r[R.twist]!;
}

/** Out of cover with one hand, over the right shoulder, for the moment of each shot. */
export function overShoulder(
  r: Rig,
  i: number,
  f: number,
  shots: readonly ShotRow[],
  root: readonly Float32Array[],
  rig: readonly Float32Array[],
  sizes: readonly Size[],
): void {
  const t = f * DT;
  let [k, kick] = [0, 0];
  let s: ShotRow | null = null;
  for (const q of shots) {
    if (q[1] !== i) continue;
    const e = t - q[0];
    const w = ease(e < 0 ? 1 + (e + 0.08) / 0.24 : 1 - (e - 0.16) / 0.26);
    if (w > k) [k, s] = [w, q];
    if (e >= 0 && e < 0.6) kick += e < 0.035 ? 1 : Math.exp(-(e - 0.035) / 0.085);
  }
  if (!s) return;
  const p: V3 = [0, 0, 0];
  target(s, f, root, rig, sizes, p);
  toBody(root[i]!, f, sizes[i]!, p, p);
  // (up on the heels, so that the arm comes over the roof)
  r[R.hipY] = r[R.hipY]! + 0.34 * k;
  r[R.lean] = r[R.lean]! - 0.16 * k;
  r[R.twist] = r[R.twist]! + 0.55 * k;
  r[R.nod] = r[R.nod]! - 0.3 * k;
  // the right shoulder of a back turned so far
  const a = r[R.twist]!;
  const [x0, y0, z0] = [r[R.hipX]! - 0.19 * Math.sin(a), r[R.hipY]! + 0.5, 0.19 * Math.cos(a)];
  const d = [p[0] - x0, p[1] - y0, p[2] - z0] as const;
  const far = Math.hypot(d[0], d[1], d[2]) || 1;
  const reach = 0.5 - 0.07 * kick;
  const j = R.handR;
  const at = [
    x0 + (d[0] / far) * reach,
    Math.max(y0 + (d[1] / far) * reach, 1.46) + 0.05 * kick,
    z0 + (d[2] / far) * reach,
  ];
  for (let q = 0; q < 3; q++) r[j + q] = r[j + q]! + (at[q]! - r[j + q]!) * k;
  const to = Math.atan2(d[2], d[0]);
  const up = Math.atan2(p[1] - at[1]! - MUZZLE.over, Math.hypot(p[0] - at[0]!, p[2] - at[2]!));
  r[R.aimUp] = r[R.aimUp]! + (up + (kick > 0.98 ? 0 : 0.3 * kick) - r[R.aimUp]!) * k;
  r[R.aimTo] = to * k;
  r[R.look] = Math.min(1.25, to - a) * k;
}
