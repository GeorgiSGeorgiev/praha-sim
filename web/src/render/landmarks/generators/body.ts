// Body generator (part type `body`): the landmark's own building, drawn once by its model. The pipeline
// (landmarks/body.py) sends the measured roof faces, cut out under the towers and domes standing on them,
// and the walls under every edge; the composed fronts stand a hand in front of those walls.
import { rgb } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';

export function body(G: LandmarkGeoms, _lm: Landmark, p: LandmarkPart, look: Look): void {
  const g = G.main;
  const v = (a: readonly number[], i: number) => ({ x: a[i]!, y: a[i + 1]!, z: a[i + 2]! });
  for (const a of p.areas ?? [])
    body(
      G,
      _lm,
      { ...p, ...a, areas: undefined },
      {
        ...look,
        wall: a.colours.wall ? rgb(a.colours.wall, '#c9bfa8') : look.wall,
        roof: a.colours.roof ? rgb(a.colours.roof, '#8a5a44') : look.roof,
      },
    );
  for (const t of p.roofTris ?? []) g.tri(v(t, 0), v(t, 3), v(t, 6), look.roof);
  for (const w of p.walls ?? []) {
    const [x0, z0, y0, x1, z1, y1, b0, b1] = w as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    g.quad(
      { x: x1, y: b1, z: z1 },
      { x: x0, y: b0, z: z0 },
      { x: x0, y: y0, z: z0 },
      { x: x1, y: y1, z: z1 },
      look.wall,
    );
  }
}
