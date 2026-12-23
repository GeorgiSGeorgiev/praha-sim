// Landmarks with their own shape: the Žižkov TV tower (three tubes, pods spanning them, antenna
// and mast); the Dancing House has its own file (dancing.ts).
// The parts carry a `role` in the curated record; sizes are the record's, the shapes our own.
import { frame, Geom, shade, type Rgb } from '../geom';
import { pairs, prism, type Look } from './roofs';
import type { Landmark } from '../types';

const SILVER: Rgb = [0.6, 0.62, 0.64];
const GLASS_DARK: Rgb = [0.04, 0.06, 0.08];
const WHITE: Rgb = [0.8, 0.8, 0.78];

const byRole = (lm: Landmark, role: string) => lm.parts.filter((p) => p.role === role);
const num = (v: number | string | undefined, d: number): number => (typeof v === 'number' ? v : d);

/** Žižkov TV tower: vertical tubes, pods hung across all three, an open platform, antenna and mast. */
export function tvTower(g: Geom, lm: Landmark, look: Look): void {
  const tubes = byRole(lm, 'tube');
  for (const t of tubes) {
    const f = frame(t.x, t.z, 0);
    prism(g, f, 20, t.w, t.w, t.y0, lm.ground + (t.bodyTop ?? 130), look.wall);
  }
  if (!tubes.length) return;
  let cx = 0;
  let cz = 0;
  for (const t of tubes) {
    cx += t.x / tubes.length;
    cz += t.z / tubes.length;
  }
  for (const p of byRole(lm, 'pods')) {
    const span = p.extra?.span_m ?? 27;
    const arm = 0.42 * span; // each arm a rounded cabin reaching span/2 out from the centre
    for (const pod of p.pods ?? []) {
      const y0 = lm.ground + num(pod.bottom_m, 60);
      const y1 = lm.ground + num(pod.top_m, num(pod.bottom_m, 60) + 9);
      prism(g, frame(cx, cz, 0), 12, 0.35 * span, 0.35 * span, y0, y1, SILVER);
      for (const t of tubes) {
        const dx = t.x - cx;
        const dz = t.z - cz;
        const l = Math.hypot(dx, dz) || 1;
        const c = frame(cx + (dx / l) * (span / 2 - arm / 2), cz + (dz / l) * (span / 2 - arm / 2), 0);
        prism(g, c, 16, arm, arm, y0, y1, SILVER);
        // a glazed band around the cabin
        const mid = (y0 + y1) / 2;
        prism(g, c, 16, arm, arm, mid - 0.18 * (y1 - y0), mid + 0.22 * (y1 - y0), GLASS_DARK, 1.012, false);
      }
    }
    for (const [h, w] of p.platforms ?? []) {
      const y = lm.ground + h;
      const pw = w > 0 ? w : 16;
      prism(g, frame(cx, cz, 0), 16, pw, pw, y - 0.5, y, shade(look.wall, 0.9));
      prism(g, frame(cx, cz, 0), 16, pw, pw, y, y + 1.1, look.trim, 1, false);
    }
  }
  for (const a of byRole(lm, 'antenna')) {
    const f = frame(a.x, a.z, 0);
    const y0 = lm.ground + (a.extra?.bottom_m ?? 130);
    const y1 = lm.ground + (a.bodyTop ?? 175);
    prism(g, f, 20, a.w, a.w, y0, y1, WHITE);
    const md = a.extra?.mast_d_m ?? 3;
    const top = lm.ground + (a.roofTop ?? lm.height ?? 216);
    g.lathe(f, 12, md, md, pairs([1, y1, 0.75, y1 + 0.5 * (top - y1), 0.3, top]), look.trim);
  }
  for (const b of byRole(lm, 'base')) {
    prism(g, frame(b.x, b.z, b.az), 4, b.w, b.d, b.y0, lm.ground + (b.bodyTop ?? 8), shade(look.wall, 0.9));
  }
}
