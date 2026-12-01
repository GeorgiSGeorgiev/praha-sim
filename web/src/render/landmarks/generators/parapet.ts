// Parapet generator (part type `parapet`, Charles Bridge): the statue groups standing on the bridge
// parapets, each on its own pedestal, facing the walkway. The parapet walls themselves are drawn
// with every bridge deck (render/worker/ribbon-details.ts); positions come from OSM, the figures are
// our own stylised groups, never reproductions of the sculptures.
import { shade } from '../geom';
import type { Landmark, LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import type { Look } from './roofs';
import { statueFigure } from './statue';

const PEDESTAL_ALONG = 2.4;
const PEDESTAL_ACROSS = 1.8;

export function parapet(G: LandmarkGeoms, lm: Landmark, p: LandmarkPart, look: Look): void {
  const list = p.statues ?? [];
  const ped = p.pedestalH ?? 2;
  const fig = p.statueH ?? 3.5;
  const top = p.parapetH ?? 1;
  for (const [x, z, nx, nz, y] of list) {
    // frame facing the walkway: front = (nx, nz), right = front turned clockwise
    const f = { x, z, fx: nx, fz: nz, rx: -nz, rz: nx };
    const y0 = y + top - 0.2;
    G.main.box(f, PEDESTAL_ALONG, PEDESTAL_ACROSS, y - 0.5, y0 + ped, look.wall);
    G.main.box(
      f,
      PEDESTAL_ALONG * 1.08,
      PEDESTAL_ACROSS * 1.08,
      y0 + ped - 0.25,
      y0 + ped,
      shade(look.wall, 1.1),
    );
    statueFigure(G.main, f, 'group', y0 + ped, fig, look);
  }
  void lm;
}
