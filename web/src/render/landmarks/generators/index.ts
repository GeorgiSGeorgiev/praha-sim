// Landmark generators: one per part type (docs/landmark-models.md). `buildLandmark` picks the
// generator of every part of a landmark; a new part type is a new file here plus its entry in
// GENERATORS (and its keys in pipeline/prague_pipeline/landmarks/). The TV tower and the Dancing
// House are one-off generators chosen by the landmark's kind.
import { rgb, shade, type Geom } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import { body } from './body';
import { crest } from './crest';
import { dormers } from './dormers';
import { facade } from './facade';
import { hall } from './hall';
import { lattice } from './lattice';
import { parapet } from './parapet';
import { portico } from './portico';
import { embankment, stairs } from './riverside';
import { shed } from './shed';
import type { Look } from './roofs';
import { dancingHouse } from './dancing';
import { tvTower } from './special';
import { statue } from './statue';
import { tower } from './tower';
import { works } from './works';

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
    dark: [0.034, 0.044, 0.054],
  };
}

/** Context a generator gets besides its part: the opening style and whether it is the tallest tower. */
export interface GenContext {
  style: string;
  tallest: boolean;
}

export type Generator = (
  G: LandmarkGeoms,
  lm: Landmark,
  p: LandmarkPart,
  look: Look,
  ctx: GenContext,
) => void;

export const GENERATORS: Record<string, Generator> = {
  tower: (G, lm, p, look, ctx) => tower(G, lm, p, look, ctx.style, ctx.tallest),
  lattice: (G, lm, p, look) => lattice(G, lm, p, look),
  hall,
  shed,
  facade,
  portico,
  statue,
  parapet,
  crest,
  body,
  dormers,
  embankment,
  stairs,
  works,
};

/** The generator name of a part (older landmarks.json files carry no type: towers). */
export function typeOf(lm: Landmark, p: LandmarkPart, i: number): string {
  if (p.type && p.type in GENERATORS) return p.type;
  return lm.kind === 'lattice-tower' && i === 0 ? 'lattice' : 'tower';
}

function partLook(look: Look, c: LandmarkPart['colours']): Look {
  if (!c) return look;
  return {
    wall: c.wall ? rgb(c.wall, '#c9bfa8') : look.wall,
    roof: c.roof ? rgb(c.roof, '#4f5356') : look.roof,
    trim: c.trim ? rgb(c.trim, '#d8d0bc') : look.trim,
    ribs: c.ribs ? rgb(c.ribs, '#c9a227') : look.ribs,
    dark: look.dark,
  };
}

/** The surface pattern of a landmark's materials (`Geom.mat`). */
export function patternOf(m: Record<string, string> | undefined): number {
  const wall = m?.wall ?? '';
  const stone = /^(sandstone|stone|limestone|opuka)$/.test(wall);
  return (
    (stone ? 1 : wall === 'brick' ? 2 : wall === 'sgraffito' ? 3 : 0) +
    (/tile|slate/.test(m?.roof ?? '') ? 4 : 0)
  );
}

/** Every part of one landmark into the geometry bands. */
export function buildLandmark(G: LandmarkGeoms, lm: Landmark): void {
  const look = lookOf(lm);
  const pattern = lm.kind === 'monument' || lm.kind === 'bridge' ? 0 : patternOf(lm.materials);
  G.main.mat = G.near.mat = G.far.mat = pattern;
  if (lm.kind === 'tv-tower') return tvTower(G.main, lm, look);
  if (lm.kind === 'dancing-house') return dancingHouse(G, lm, look);
  const style = STYLE[lm.kind] ?? 'none';
  let tallest = -1;
  lm.parts.forEach((p, i) => {
    if (typeOf(lm, p, i) !== 'tower') return;
    if (tallest < 0 || (p.roofTop ?? 0) > (lm.parts[tallest]!.roofTop ?? 0)) tallest = i;
  });
  lm.parts.forEach((p, i) => {
    const type = typeOf(lm, p, i);
    G.main.mat = G.near.mat =
      type === 'statue' || type === 'parapet' ? 0 : p.materials ? patternOf(p.materials) : pattern;
    // (+ 8: not floodlit at night; a river wall has only the light of the street above)
    if (type === 'embankment' || type === 'works') G.main.mat = G.near.mat += 8;
    const gen = GENERATORS[type];
    gen?.(G, lm, p, partLook(look, p.colours), { style: p.openings ?? style, tallest: i === tallest });
  });
}

export type { Geom };
