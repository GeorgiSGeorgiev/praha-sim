// Landmark kinds: the steel lattice lookout tower, and the dispatch from a record to its parts.
// The TV tower and the Dancing House have their own generators (special.ts).
import { frame, Geom, rgb, shade } from './geom';
import { pairs, prism, tower, type Look } from './parts';
import { dancingHouse, tvTower } from './special';
import type { Landmark, LandmarkPart } from './types';

const LEVEL_M = 4; // lattice panel height
const LEG_M = 0.7; // beam thicknesses: legs, rings, braces
const RING_M = 0.4;
const BRACE_M = 0.28;

/** Opening style of the generic tower parts, by landmark kind. */
const STYLE: Record<string, string> = {
  'gate-tower': 'gate',
  'church-towers': 'church',
  'town-hall-tower': 'church',
};

/** The three detail bands of the landmark meshes (landmark-layer.ts). */
export interface LandmarkGeoms {
  main: Geom;
  near: Geom;
  far: Geom;
}

export function lookOf(lm: Landmark): Look {
  const c = lm.colours;
  const wall = rgb(c.wall, '#c9bfa8');
  return {
    wall,
    roof: rgb(c.roof, '#4f5356'),
    trim: c.trim ? rgb(c.trim, '#d8d0bc') : shade(wall, 1.08),
    dark: [0.012, 0.012, 0.014],
  };
}

/** Width across flats at absolute height y along a [height above ground, width] profile. */
function widthAt(prof: [number, number][], ground: number, y: number): number {
  const h = y - ground;
  if (h <= prof[0]![0]) return prof[0]![1];
  for (let i = 1; i < prof.length; i++) {
    const [h1, w1] = prof[i]!;
    const [h0, w0] = prof[i - 1]!;
    if (h <= h1) return w0 + ((w1 - w0) * (h - h0)) / Math.max(h1 - h0, 1e-6);
  }
  return prof[prof.length - 1]![1];
}

/**
 * Octagonal steel lattice tower: legs, rings and X braces along the tapering profile (near band;
 * far away a see-through shell over the same profile takes over), a structural ring, the stair
 * core, the glazed cabin, its cap and the mast.
 */
function lattice(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const f = frame(p.x, p.z, p.az);
  const sides = p.plan === 'octagon' ? 8 : 4;
  const k = 1 / Math.cos(Math.PI / sides);
  const e = p.extra ?? {};
  const g0 = p.y0;
  const total = lm.ground + (p.roofTop ?? lm.height ?? 60);
  const cabin0 = lm.ground + (e.cabin_bottom_m ?? 0.87 * (total - lm.ground));
  const cabin1 = lm.ground + (e.cabin_top_m ?? cabin0 - lm.ground + 4);
  const prof: [number, number][] = p.profile?.length
    ? p.profile
    : [
        [0, p.w],
        [cabin0 - lm.ground, 0.25 * p.w],
      ];
  const top = lm.ground + prof[prof.length - 1]![0];
  const steel = look.wall;
  const corner = (i: number, y: number) => {
    const r = (widthAt(prof, lm.ground, y) / 2) * k;
    const a = (2 * Math.PI * i) / sides + Math.PI / sides;
    const u = Math.cos(a) * r;
    const v = Math.sin(a) * r;
    return { x: f.x + u * f.rx + v * f.fx, y, z: f.z + u * f.rz + v * f.fz };
  };
  // lattice panels, segment by segment of the profile so the legs bend where the taper changes
  for (let s = 1; s < prof.length; s++) {
    const ya = lm.ground + prof[s - 1]![0];
    const yb = lm.ground + prof[s]![0];
    const n = Math.max(1, Math.round((yb - ya) / LEVEL_M));
    for (let l = 0; l < n; l++) {
      const y0 = ya + ((yb - ya) * l) / n;
      const y1 = ya + ((yb - ya) * (l + 1)) / n;
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        G.near.beam(corner(i, y0), corner(i, y1), LEG_M, steel);
        G.near.beam(corner(i, y1), corner(j, y1), RING_M, steel);
        G.near.beam(corner(i, y0), corner(j, y1), BRACE_M, steel);
        G.near.beam(corner(j, y0), corner(i, y1), BRACE_M, steel);
      }
    }
  }
  const w0 = prof[0]![1];
  G.far.lathe(
    f,
    sides,
    w0,
    w0,
    prof.map(([h, w]) => [w / w0, lm.ground + h]),
    steel,
    false,
  );
  // the structural ring: a deck and its railing
  if (e.ring_m !== undefined) {
    const y = lm.ground + e.ring_m;
    const rw = e.ring_w_m ?? widthAt(prof, lm.ground, y) * 1.3;
    prism(g, f, sides, rw, rw, y - 0.4, y, shade(steel, 0.9));
    prism(g, f, sides, rw, rw, y, y + 1.1, steel, 1, false);
  }
  // stair and lift core up to the cabin
  const core = Math.min(3.6, 0.8 * widthAt(prof, lm.ground, cabin0));
  prism(g, f, sides, core, core, g0, cabin0, shade(steel, 0.8));
  // glazed cabin with a railing, its cap, and the mast
  const cw = Math.max(widthAt(prof, lm.ground, cabin0), 3) * 1.1;
  prism(g, f, sides, cw * 1.25, cw * 1.25, cabin0 - 0.3, cabin0, shade(steel, 0.9));
  prism(g, f, sides, cw * 1.25, cw * 1.25, cabin0, cabin0 + 1.1, steel, 1, false);
  prism(g, f, sides, cw, cw, cabin0, cabin1, [0.05, 0.07, 0.08]);
  const capTop = Math.max(total, cabin1 + 1, top);
  g.lathe(f, sides, cw, cw, pairs([1.1, cabin1, 0, capTop]), look.roof);
  const mast = e.mast_top_m !== undefined ? lm.ground + e.mast_top_m : capTop;
  if (mast > capTop + 0.5) g.beam({ x: f.x, y: capTop - 1, z: f.z }, { x: f.x, y: mast, z: f.z }, 0.5, steel);
}

/** Every part of one landmark into the geometry bands. */
export function buildLandmark(G: LandmarkGeoms, lm: Landmark): void {
  const look = lookOf(lm);
  const g = G.main;
  if (lm.kind === 'tv-tower') return tvTower(g, lm, look);
  if (lm.kind === 'dancing-house') return dancingHouse(g, lm, look);
  const style = STYLE[lm.kind] ?? 'none';
  let tallest = -1;
  lm.parts.forEach((p, i) => {
    if (tallest < 0 || (p.roofTop ?? 0) > (lm.parts[tallest]!.roofTop ?? 0)) tallest = i;
  });
  lm.parts.forEach((p, i) => {
    if (lm.kind === 'lattice-tower' && i === 0) lattice(G, lm, p, look);
    else tower(g, lm, p, look, style, i === tallest);
  });
}
