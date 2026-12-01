// Portico generator (part type `portico`): a stepped base, a row of columns across the front, the
// entablature and a pediment (or a flat attic) roofed back to the facade behind it.
import { frame, shade, shifted } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { prism, type Look } from './roofs';

const BASE_H = 0.8;
const ENTABLATURE_H = 1.4;

export function portico(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const f = frame(p.x, p.z, p.az);
  const n = Math.max(2, p.columns ?? 4);
  const colH = p.colH ?? 10;
  const y0 = p.y0;
  const top = y0 + BASE_H + colH;
  g.box(f, p.w, p.d, y0, y0 + BASE_H, shade(look.wall, 0.9));
  const dia = Math.min(1.4, (0.55 * p.w) / n);
  for (let i = 0; i < n; i++) {
    const u = -p.w / 2 + dia + ((p.w - 2 * dia) * i) / (n - 1);
    const c = shifted(f, u, p.d / 2 - dia);
    prism(g, c, 10, dia, dia, y0 + BASE_H, top - 0.5, look.trim);
    prism(g, c, 4, dia * 1.35, dia * 1.35, top - 0.5, top, look.trim); // capital
  }
  g.box(f, p.w, p.d, top, top + ENTABLATURE_H, look.wall);
  const ph = p.pedimentH ?? 0;
  if (ph <= 0) {
    g.box(f, p.w * 0.98, p.d * 0.98, top + ENTABLATURE_H, top + ENTABLATURE_H + 1.2, look.wall);
    return;
  }
  const y1 = top + ENTABLATURE_H;
  const at = (u: number, v: number, y: number) => ({
    x: f.x + u * f.rx + v * f.fx,
    y,
    z: f.z + u * f.rz + v * f.fz,
  });
  const hw = p.w / 2;
  const hd = p.d / 2;
  g.tri(at(-hw, hd, y1), at(hw, hd, y1), at(0, hd, y1 + ph), look.wall); // tympanum
  g.tri(at(hw, -hd, y1), at(-hw, -hd, y1), at(0, -hd, y1 + ph), look.wall);
  g.quad(at(-hw, -hd, y1), at(-hw, hd, y1), at(0, hd, y1 + ph), at(0, -hd, y1 + ph), look.roof);
  g.quad(at(hw, hd, y1), at(hw, -hd, y1), at(0, -hd, y1 + ph), at(0, hd, y1 + ph), look.roof);
  void lm;
}
