// The panels of the mobile flood barriers, PANEL_M apart along their lines, and in which order each section's
// are put up. The drawing (render/fx/flood-layer.ts) and the streets they close (traffic/gates.ts) share it.
import type { FloodData } from './flood';
import type { FloodSections } from './flood-sections';

export const PANEL_M = 2.5;

export interface FloodPanels {
  n: number;
  /** Middle, direction (rad) and top (m) of each panel. */
  x: Float32Array;
  z: Float32Array;
  a: Float32Array;
  top: Float32Array;
  /** Its section, and when it stands: the share of the section built by then (0–1). */
  sec: Int8Array;
  at: Float32Array;
}

export function floodPanels(d: FloodData, s: FloodSections): FloodPanels {
  const xs: number[] = [];
  const zs: number[] = [];
  const as: number[] = [];
  const tops: number[] = [];
  const secs: number[] = [];
  for (let b = 0; b + 1 < d.barStart.length; b++) {
    if (!d.barMobile[b]) continue;
    for (let v = d.barStart[b]!; v + 1 < d.barStart[b + 1]!; v++) {
      const ax = d.barX[v]!;
      const az = d.barZ[v]!;
      const ex = d.barX[v + 1]! - ax;
      const ez = d.barZ[v + 1]! - az;
      const n = Math.max(1, Math.round(Math.hypot(ex, ez) / PANEL_M));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        xs.push(ax + t * ex);
        zs.push(az + t * ez);
        as.push(Math.atan2(-ez, ex));
        tops.push(d.barTop[b]!);
        secs.push(s.ofLine[b]!);
      }
    }
  }
  const count = new Map<number, number>();
  const nth = secs.map((q) => {
    const k = count.get(q) ?? 0;
    count.set(q, k + 1);
    return k;
  });
  return {
    n: xs.length,
    x: Float32Array.from(xs),
    z: Float32Array.from(zs),
    a: Float32Array.from(as),
    top: Float32Array.from(tops),
    sec: Int8Array.from(secs),
    at: Float32Array.from(nth, (k, i) => (k + 0.5) / count.get(secs[i]!)!),
  };
}
