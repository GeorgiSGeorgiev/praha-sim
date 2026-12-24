// What synth.ts and bird-calls.ts share.
export const SR = 22050;

/** Brings the loudest sample to `peak`. */
export function level(a: Float32Array, peak = 0.9): Float32Array {
  let m = 0;
  for (const v of a) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < a.length; i++) a[i]! *= peak / m;
  return a;
}
