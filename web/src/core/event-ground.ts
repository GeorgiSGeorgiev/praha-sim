// How much ground an event of the street takes, and how far two of them are from each other: no two on one place.
import type { StreetEventDef } from './street-events';

/** The grounds of two at once stay this far apart (m). */
export const APART_M = 25;

/** The ground an event takes, as points (x, z), and how far each reaches (m). */
export function spots(d: StreetEventDef): [number[], number] {
  const out: number[] = [];
  if (d.course) for (let k = 0; k < d.course.length; k += 8) out.push(d.course[k]!, d.course[k + 1]!);
  else if (d.track) {
    for (let k = 0; k < d.track.length; k += 6) out.push(d.track[k]!, d.track[k + 1]!);
    for (const q of d.things ?? []) out.push(q[1], q[2]);
  } else {
    let r = 20;
    // (of a film: with its lorries and barriers, and those who look on)
    const S = [...(d.stand ?? []), ...(d.ground ?? []), ...(d.things ?? []).flatMap((q) => [q[1], q[2]])];
    for (let k = 0; k < S.length; k += 2) r = Math.max(r, Math.hypot(S[k]! - d.x, S[k + 1]! - d.z));
    return [[d.x, d.z], r];
  }
  return [out, 10];
}

/** Metres between the grounds of two events. */
export function apart(a: StreetEventDef, b: StreetEventDef): number {
  const [A, ra] = spots(a);
  const [B, rb] = spots(b);
  let d = Infinity;
  for (let i = 0; i < A.length; i += 2)
    for (let k = 0; k < B.length; k += 2) d = Math.min(d, Math.hypot(A[i]! - B[k]!, A[i + 1]! - B[k + 1]!));
  return d - ra - rb;
}
