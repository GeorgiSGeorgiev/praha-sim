// Pure helpers for drawing agents between snapshots (no Three.js, unit-tested):
// interpolation per slot, and the dither ranges that blend a model, its far sprite and its dissolve.
//
// Every agent pixel keeps the shared dither noise n ∈ [0, 1) (render/fade.ts) only inside its range
// [lo, hi). With presence f (spawn, leave and distance fades multiplied) and model share m (1 near,
// 0 far), the model keeps [0, f·m) and the sprite [f·m, f): each pixel shows at most one of them,
// so the swap between the two never doubles up or pops, and the same id is kept throughout.

/** Shortest-path lerp of an angle (radians). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Distance presence: 1 within 75 % of the draw distance, dissolving to 0 at the draw distance. */
export function distancePresence(d: number, draw: number): number {
  return 1 - smoothstep(draw * 0.75, draw, d);
}

/** Model share: 1 nearer than `modelDist` − band, 0 beyond + band. */
export function modelShare(d: number, modelDist: number, band = 40): number {
  return 1 - smoothstep(modelDist - band, modelDist + band, d);
}

/** Dissolve time of spawns at sources and of leaving agents (seconds). */
export const AGENT_FADE_S = 0.6;
