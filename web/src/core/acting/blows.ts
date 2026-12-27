// The fist or sole on the spot it hits, the arm that wards it off.
import { strikeAt, type Zone } from './moves';
import * as pose from './poses';
import { headOf, LEG_Z, newRig, onTrunk, R, RIG, type Rig, type V3, within } from './rig';
import { type Blow, clamp, DT, HZ, type Part, type Size, toBody, toWorld } from './scene';

/** The fist ends this far beyond the wrist, a sole beyond the ankle (m). */
const FIST = 0.085;

/** Where on somebody a blow lands, on the side that looks at (fx, fz) seen from them (their own frame). */
export function zoneOf(r: Rig, zone: Zone, fx: number, fz: number, out: V3): V3 {
  let deep = 0.13;
  if (zone === 'head') {
    headOf(r, out);
    deep = 0.1;
  } else if (zone === 'hand') {
    out[0] = r[R.handR]!;
    out[1] = r[R.handR + 1]!;
    out[2] = r[R.handR + 2]!;
    deep = 0.03;
  } else if (zone === 'thigh') {
    out[0] = r[R.hipX]! * 0.5 + r[R.footL]! * 0.5 + 0.1;
    out[1] = 0.52;
    out[2] = -LEG_Z;
    deep = 0.09;
  } else onTrunk(r, 0, zone === 'chest' ? 1.27 : zone === 'ribs' ? 1.14 : 1.0, 0, out);
  const l = Math.hypot(fx - out[0], fz - out[2]) || 1;
  out[0] += ((fx - out[0]) / l) * deep;
  out[2] += ((fz - out[2]) / l) * deep;
  return out;
}

/** The arm or leg of one blow, for as long as it takes; the hands of the one who wards it off. */
export function land(
  q: Part,
  root: readonly Float32Array[],
  rig: readonly Float32Array[],
  sizes: readonly Size[],
  n: number,
  stands: readonly Uint8Array[],
): Blow {
  const { a, b, move: m, reply } = q;
  const hitF = clamp(Math.round(q.t * HZ), 0, n - 1);
  const frame = (i: number, f: number): Rig => rig[i]!.subarray(f * RIG, f * RIG + RIG);
  const local: V3 = [0, 0, 0];
  const spot: V3 = [0, 0, 0];
  const where = (f: number, out: V3): V3 => {
    toBody(root[b]!, f, sizes[b]!, [root[a]![f * 4]!, 0, root[a]![f * 4 + 1]!], local);
    const [fx, fz] = [local[0], local[2]];
    let r = frame(b, f);
    if (reply === 'ducks' || reply === 'sways') {
      // where the head was a moment ago
      r = pose.guard(newRig(), f * DT, b);
      if (reply === 'sways') r[R.hipX] = r[R.hipX]! - 0.06;
    }
    zoneOf(r, m.zone, fx, fz, local);
    if (reply === 'blocks') {
      const l = Math.hypot(fx - local[0], fz - local[2]) || 1;
      local[0] += ((fx - local[0]) / l) * 0.17;
      local[2] += ((fz - local[2]) / l) * 0.17;
    }
    return toWorld(root[b]!, f, sizes[b]!, local, out);
  };
  where(hitF, spot);
  const hold = m.hold ?? 0;
  const f0 = Math.max(0, Math.floor((q.t - m.wind) * HZ));
  const f1 = Math.min(n - 1, Math.ceil((q.t + (m.hold ?? 0.05) + m.back) * HZ));
  const limbs = m.limb === 'both' ? (['handL', 'handR'] as const) : ([m.limb] as const);
  const to: V3 = [0, 0, 0];
  const from: V3 = [0, 0, 0];
  let off = 0;
  for (let f = f0; f <= f1; f++) {
    const s = f * DT - q.t;
    const { back, out } = strikeAt(m, s);
    const r = frame(a, f);
    // a grip goes along with what it holds
    toBody(root[a]!, f, sizes[a]!, s > 0 && hold > 0.05 && s < hold ? where(f, [0, 0, 0]) : spot, to);
    const aim = Math.atan2(to[2], to[0] - r[R.hipX]!);
    for (const limb of limbs) {
      const foot = limb.startsWith('foot');
      const k =
        limb === 'handL' ? R.handL : limb === 'handR' ? R.handR : limb === 'footL' ? R.footL : R.footR;
      const sd = limb.endsWith('L') ? -1 : 1;
      const flip = m.limb === 'both' && sd < 0 ? -1 : 1;
      if (foot) [from[0], from[1], from[2]] = [m.from[0], m.from[1], m.from[2] * (sd < 0 ? -1 : 1)];
      else onTrunk(r, m.from[0], m.from[1], m.from[2] * flip, from);
      // the limb ends before the spot: the wrist a fist's length, the hand a stick's
      const end = m.tool ? m.tool : foot ? 0.09 : FIST;
      const up = m.tool ? (q.name === 'strike' ? -0.5 : q.name === 'low' ? -0.8 : -0.12) : 0;
      const mark: V3 = [
        to[0] - Math.cos(aim) * Math.cos(up) * end,
        to[1] - Math.sin(up) * end,
        to[2] - Math.sin(aim) * Math.cos(up) * end + (m.limb === 'both' ? sd * 0.09 : 0),
      ];
      const swing = Math.sin(Math.PI * Math.min(1, out)) * (s < 0 ? 1 : 0.5);
      for (let j = 0; j < 3; j++) {
        const drawn = r[k + j]! + (from[j]! - r[k + j]!) * back;
        r[k + j] = drawn + (mark[j]! - drawn) * out;
      }
      if (m.arc) {
        r[k + 2] = r[k + 2]! + m.arc[0] * swing * sd;
        r[k + 1] = r[k + 1]! + m.arc[1] * swing;
      }
      if (foot) stands[a]![f]! &= sd < 0 ? 2 : 1;
      if (foot) r[k + 3] = r[k + 3]! + (m.zone === 'belly' ? -1.2 : 0.7) * Math.max(out, back * 0.4);
      else if (m.arc && m.arc[0]) r[limb === 'handL' ? R.elbowL : R.elbowR] = Math.max(back, out);
      if (m.tool) {
        // up and behind, then along the line to where it hits
        const raised = m.arc && m.arc[1] ? 1.9 : 0.7;
        r[R.aimUp] = r[R.aimUp]! + (raised - r[R.aimUp]!) * back * (1 - out) + (up - r[R.aimUp]!) * out;
        r[R.aimTo] = (m.arc && m.arc[0] ? 1.7 : 0) * back * (1 - out) + aim * out;
      }
      if (f === hitF && limb !== 'handL') {
        const c = r.slice();
        within(c);
        off = Math.max(off, Math.hypot(c[k]! - mark[0], c[k + 1]! - mark[1], c[k + 2]! - mark[2]));
      }
    }
  }
  if (reply === 'blocks') guardOff(q, spot, root, rig, sizes, n);
  return { t: q.t, a, b, move: q.name, reply, at: [...spot], off };
}

/** The forearm (both, against a kick) is where the blow comes. */
export function guardOff(
  q: Part,
  spot: V3,
  root: readonly Float32Array[],
  rig: readonly Float32Array[],
  sizes: readonly Size[],
  n: number,
): void {
  const kick = q.move.limb.startsWith('foot');
  for (let f = Math.max(0, Math.round((q.t - 0.24) * HZ)); f < Math.min(n, (q.t + 0.36) * HZ); f++) {
    const s = f * DT - q.t;
    const w = s < 0 ? pose.ease(1 + s / 0.22) : pose.ease(1 - s / 0.34);
    const r = rig[q.b]!.subarray(f * RIG, f * RIG + RIG);
    const p: V3 = [0, 0, 0];
    toBody(root[q.b]!, f, sizes[q.b]!, spot, p);
    for (const [k, sd] of [
      [R.handL, -1],
      [R.handR, 1],
    ] as const) {
      // prettier-ignore
      if (sd > 0 && !kick) continue;
      const to = [p[0] - 0.03, p[1] + 0.05, p[2] + (kick ? sd * 0.07 : 0.05)] as const;
      for (let j = 0; j < 3; j++) r[k + j] = r[k + j]! + (to[j]! - r[k + j]!) * w;
    }
  }
}
