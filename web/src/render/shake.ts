// A blast nearby jolts the camera a little (user 2026-12-27). Only the picture moves, never the camera's own place, and
// not at all for who asked for less motion.
import type { PerspectiveCamera } from 'three';

const MOST_RAD = 0.007;
const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let [dx, dy] = [0, 0];
let cam: PerspectiveCamera | null = null;

const back = (): void => {
  cam!.rotateY(-dy);
  cam!.rotateX(-dx);
  cam!.updateMatrixWorld();
};

/** Turns the camera by a hair as long as `much` (0–1) lasts; call what comes back when the picture is drawn. */
export function shaken(c: PerspectiveCamera, much: number, now: number): (() => void) | null {
  if (much < 0.01 || calm?.matches || document.documentElement.classList.contains('reduced-motion'))
    return null;
  const t = now / 1000;
  dx = MOST_RAD * much * Math.sin(t * 61) * Math.cos(t * 23);
  dy = MOST_RAD * much * Math.sin(t * 53 + 1) * Math.cos(t * 19);
  cam = c;
  c.rotateX(dx);
  c.rotateY(dy);
  c.updateMatrixWorld();
  return back;
}
