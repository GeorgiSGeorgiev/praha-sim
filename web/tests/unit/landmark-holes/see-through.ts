// Finds holes in a landmark model without a browser: every triangle is drawn into a small depth buffer from
// many directions, and where the nearest surface is seen from behind, one looks into the model. A closed
// model shows no back face from outside, so each patch of them is a hole, an open shell or a loose panel.
import type { Geom } from '../../../src/render/landmarks/geom';

export interface Hole {
  m2: number; // area of the patch as seen
  x: number;
  y: number; // absolute height
  z: number;
  az: number; // compass bearing the camera looks along, degrees
  pitch: number;
}

const SKIN = 1.3;
const CELL = 0.25; // metres per pixel

/** Patches of back faces of at least `min` m² seen from `views` (bearing, pitch). */
export function seeThrough(geoms: Geom[], ground: number, min: number, views: [number, number][]): Hole[] {
  const pos = geoms.flatMap((g) =>
    g.triangles ? [g.build().getAttribute('position').array as Float32Array] : [],
  );
  const out: Hole[] = [];
  for (const [az, pitch] of views) {
    const [a, p] = [(az * Math.PI) / 180, (pitch * Math.PI) / 180];
    // d: into the picture, r: right, u: up
    const d = [Math.sin(a) * Math.cos(p), -Math.sin(p), -Math.cos(a) * Math.cos(p)] as const;
    const r = [Math.cos(a), 0, Math.sin(a)] as const;
    const u = [Math.sin(a) * Math.sin(p), Math.cos(p), -Math.cos(a) * Math.sin(p)] as const;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    const proj = pos.map((q) => {
      const o = new Float32Array(q.length);
      for (let i = 0; i < q.length; i += 3) {
        const [x, y, z] = [q[i]!, q[i + 1]!, q[i + 2]!];
        const sx = x * r[0] + z * r[2];
        const sy = x * u[0] + y * u[1] + z * u[2];
        o[i] = sx;
        o[i + 1] = sy;
        o[i + 2] = x * d[0] + y * d[1] + z * d[2];
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
      return o;
    });
    const cell = Math.max(CELL, Math.max(x1 - x0, y1 - y0) / 600);
    const [w, h] = [Math.ceil((x1 - x0) / cell) + 2, Math.ceil((y1 - y0) / cell) + 2];
    const depth = new Float32Array(w * h).fill(Infinity);
    const back = new Uint8Array(w * h);
    const solid = new Float32Array(w * h).fill(Infinity); // the nearest front face
    for (const o of proj)
      for (let i = 0; i < o.length; i += 9) {
        // (plain numbers: this loop runs a few million times)
        const ax = (o[i]! - x0) / cell;
        const ay = (o[i + 1]! - y0) / cell;
        const bx = (o[i + 3]! - x0) / cell;
        const by = (o[i + 4]! - y0) / cell;
        const cx = (o[i + 6]! - x0) / cell;
        const cy = (o[i + 7]! - y0) / cell;
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (Math.abs(area) < 1e-6) continue;
        const front = area > 0;
        const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
        const i1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
        const j0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
        const j1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
        const za = o[i + 2]!;
        const zb = o[i + 5]! - za;
        const zc = o[i + 8]! - za;
        for (let j = j0; j <= j1; j++)
          for (let k = i0; k <= i1; k++) {
            const px = k + 0.5 - ax;
            const py = j + 0.5 - ay;
            const s = (px * (cy - ay) - py * (cx - ax)) / area;
            if (s < 0) continue;
            const t = ((bx - ax) * py - (by - ay) * px) / area;
            if (t < 0 || s + t > 1) continue;
            const z = za + s * zb + t * zc;
            const at = j * w + k;
            if (z < depth[at]!) {
              depth[at] = z;
              back[at] = front ? 0 : 1;
            }
            if (front && z < solid[at]!) solid[at] = z;
          }
      }
    // a panel, frame or moulding with the wall close behind it is no hole, whichever way it is wound
    for (let at = 0; at < back.length; at++) if (solid[at]! - depth[at]! < SKIN) back[at] = 0;
    // patches of back pixels, thinned by one pixel so slivers along edges do not count
    const keep = new Uint8Array(w * h);
    for (let j = 1; j < h - 1; j++)
      for (let k = 1; k < w - 1; k++) {
        const at = j * w + k;
        keep[at] = back[at]! & back[at - 1]! & back[at + 1]! & back[at - w]! & back[at + w]!;
      }
    const stack: number[] = [];
    for (let at = 0; at < keep.length; at++) {
      if (!keep[at]) continue;
      let [n, sx, sy, sz] = [0, 0, 0, 0];
      stack.push(at);
      keep[at] = 0;
      while (stack.length) {
        const q = stack.pop()!;
        n++;
        sx += q % w;
        sy += Math.floor(q / w);
        sz += depth[q]!;
        for (const e of [q - 1, q + 1, q - w, q + w])
          if (keep[e]) {
            keep[e] = 0;
            stack.push(e);
          }
      }
      const m2 = n * cell * cell;
      if (m2 < min) continue;
      const [mx, my, mz] = [x0 + (sx / n) * cell, y0 + (sy / n) * cell, sz / n];
      const y = my * u[1] + mz * d[1];
      if (y < ground + 0.5) continue;
      const round = (v: number) => Math.round(v * 10) / 10;
      out.push({
        m2: round(m2),
        x: round(mx * r[0] + my * u[0] + mz * d[0]),
        y: round(y),
        z: round(mx * r[2] + my * u[2] + mz * d[2]),
        az,
        pitch,
      });
    }
  }
  return out.sort((a, b) => b.m2 - a.m2);
}

export const VIEWS: [number, number][] = [0, 45, 90, 135, 180, 225, 270, 315].flatMap((az) => [
  [az + 10, 12],
  [az + 30, 50],
]);
