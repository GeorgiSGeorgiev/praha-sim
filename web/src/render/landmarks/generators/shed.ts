// Train-shed generator (part type `shed`): an arched steel-and-glass hall over platforms, or a low
// platform canopy. The arch (a circle segment) spans `w` across and runs `d` along the tracks; it
// springs from the column tops (bodyTop) and peaks at roofTop. The band round the crown (extra.glazed
// of the span) is glass, the rest sheet metal. Ribs and columns stand every extra.bay metres. The ends
// carry a glazed screen in the arch down to extra.clear above the ground and are open below it, where
// the trains run. extra.rows: 2 rows of columns at the sides (a hall, the default) or 1 central row
// (a canopy). Colours: wall = steelwork, roof = glass, trim = sheet metal. The pipeline hides the
// mapped body inside the rectangle, as for a hall.
import { frame, shade, shifted, type Frame } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';

const SEGS = 16; // segments of the arch
const RIB_T = 0.45; // rib and girder thickness (m)

function at(f: Frame, u: number, v: number, y: number) {
  return { x: f.x + u * f.rx + v * f.fx, y, z: f.z + u * f.rz + v * f.fz };
}

export function shed(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const f = frame(p.x, p.z, p.az);
  const e = p.extra ?? {};
  const base = p.y0;
  const spring = base + Math.max(p.bodyTop ?? 8, 2);
  const crown = Math.max(base + (p.roofTop ?? (p.bodyTop ?? 8) + p.w / 4), spring + 0.3);
  const bay = Math.max(e.bay ?? 10, 3);
  const glazed = Math.min(Math.max(e.glazed ?? 0.6, 0), 1);
  const rows = e.rows === 1 ? 1 : 2;
  const clear = Math.max(base + (e.clear ?? spring - base), spring);
  const steel = look.wall;
  const glass = look.roof;
  const metal = look.trim;
  const hw = p.w / 2;
  const hd = p.d / 2;
  // the arch: a circle through the springing points (±hw, spring) and the crown (0, crown)
  const rise = crown - spring;
  const R = (rise * rise + hw * hw) / (2 * rise);
  const cy = crown - R;
  const th = Math.asin(Math.min(hw / R, 1));
  const us: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= SEGS; i++) {
    const a = -th + (2 * th * i) / SEGS;
    us.push(R * Math.sin(a));
    ys.push(cy + R * Math.cos(a));
  }
  const g = G.main;
  // skin: glass round the crown, sheet metal towards the eaves
  for (let i = 0; i < SEGS; i++) {
    const mid = Math.abs(us[i]! + us[i + 1]!) / 2;
    const col = mid < glazed * hw ? glass : metal;
    g.quad(
      at(f, us[i]!, -hd, ys[i]!),
      at(f, us[i + 1]!, -hd, ys[i + 1]!),
      at(f, us[i + 1]!, hd, ys[i + 1]!),
      at(f, us[i]!, hd, ys[i]!),
      col,
    );
  }
  // ribs (arched girders) and columns every bay; purlins along the length
  const n = Math.max(1, Math.round(p.d / bay));
  for (let k = 0; k <= n; k++) {
    const v = -hd + (p.d * k) / n;
    for (let i = 0; i < SEGS; i++)
      g.beam(at(f, us[i]!, v, ys[i]! + 0.2), at(f, us[i + 1]!, v, ys[i + 1]! + 0.2), RIB_T, steel);
    if (rows === 2) {
      g.box(shifted(f, -hw, v), 0.6, 0.6, base, spring, steel);
      g.box(shifted(f, hw, v), 0.6, 0.6, base, spring, steel);
    } else g.box(shifted(f, 0, v), 0.5, 0.5, base, crown, steel);
  }
  for (let i = 1; i < SEGS; i++)
    G.near.beam(at(f, us[i]!, -hd, ys[i]! + 0.25), at(f, us[i]!, hd, ys[i]! + 0.25), 0.2, steel);
  if (rows === 2) {
    // eave girders along both sides
    g.box(shifted(f, -hw, 0), 0.8, p.d, spring - 1, spring + 0.2, steel);
    g.box(shifted(f, hw, 0), 0.8, p.d, spring - 1, spring + 0.2, steel);
  }
  if (rows === 1 || crown - clear < 1) return;
  // end screens: glass in the arch above the clearance, a transom and mullions
  const pane = shade(glass, 0.85);
  for (const v of [-hd, hd]) {
    for (let i = 0; i < SEGS; i++) {
      if (ys[i]! <= clear || ys[i + 1]! <= clear) continue;
      g.quad(
        at(f, us[i]!, v, clear),
        at(f, us[i + 1]!, v, clear),
        at(f, us[i + 1]!, v, ys[i + 1]!),
        at(f, us[i]!, v, ys[i]!),
        pane,
      );
      if (i > 0) G.near.beam(at(f, us[i]!, v, clear), at(f, us[i]!, v, ys[i]!), 0.2, steel);
    }
    g.beam(at(f, -hw, v, clear), at(f, hw, v, clear), 0.7, steel);
  }
}
