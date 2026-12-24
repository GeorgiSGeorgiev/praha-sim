// Sculpture and small ornament set on a facade (`figures` of a facade part): standing figures, groups,
// winged figures, urns, obelisks, crosses, cartouches, lamps. Plain forms of our own; no artwork is copied.
import { shade, shifted, type Frame, type Rgb } from '../geom';
import type { LandmarkPart } from '../types';
import type { LandmarkGeoms } from './index';
import { pairs, prism, type Look } from './roofs';
import { statueFigure } from './statue';
import { disc, GOLD } from './tiers';
import { cross } from './tops';
import { block, pt, type Wall } from './wall';

const BRONZE: Rgb = [0.06, 0.085, 0.07];

/** One piece: its place along the wall (0..1), foot (m above ground), height, distance in front of the wall. */
export interface FacadeFigure {
  form?: string;
  at: number;
  y: number;
  h: number;
  out?: number;
  of?: string;
}

function tone(of: string | undefined, look: Look): Rgb {
  if (of === 'bronze') return BRONZE;
  if (of === 'gilt') return GOLD;
  if (of === 'roof') return look.roof;
  return of === 'wall' ? look.wall : look.trim;
}

/** The ledge under a group: its side figures stand up to half its height away and hung in the air. It runs
 * back into the wall (figures in front of it) or down to the roof behind the wall's top. */
function plinth(G: LandmarkGeoms, f: Frame, y: number, h: number, out: number, c: Rgb): void {
  const front = 0.55 * h;
  const back = Math.max(0.42 * h, out + 0.15);
  const at = shifted(f, 0, (front - back) / 2);
  prism(G.main, at, 4, 1.24 * h, front + back, y - 0.16 * h, y + 0.03 * h, c);
}

export function figures(G: LandmarkGeoms, p: LandmarkPart, w: Wall, ground: number, look: Look): void {
  for (const q of p.figures ?? []) {
    const c = tone(q.of, look);
    const s = q.at * w.L;
    const y = ground + q.y;
    const { h } = q;
    const at = pt(w, s, q.out ?? 0.2, 0);
    const f: Frame = { x: at.x, z: at.z, fx: w.nx, fz: w.nz, rx: -w.nz, rz: w.nx };
    const L = { ...look, roof: c, trim: c };
    switch (q.form) {
      case 'urn':
        G.main.lathe(f, 8, h, h, pairs([0.3, y, 0.3, y + 0.12 * h, 0.14, y + 0.2 * h, 0.5, y + 0.5 * h, 0.56, y + 0.66 * h, 0.3, y + 0.74 * h, 0.36, y + 0.8 * h, 0, y + h]), c); // prettier-ignore
        break;
      case 'obelisk':
        G.main.lathe(f, 4, 0.36 * h, 0.36 * h, pairs([1, y, 1, y + 0.14 * h, 0.5, y + 0.18 * h, 0.24, y + 0.88 * h, 0, y + h]), c); // prettier-ignore
        break;
      case 'ball':
        G.main.lathe(f, 10, h, h, pairs([0.3, y, 0.3, y + 0.2 * h, 0.7, y + 0.4 * h, 0.7, y + 0.65 * h, 0.4, y + 0.9 * h, 0, y + h]), c); // prettier-ignore
        break;
      case 'cross':
        cross(G.main, f, y, y + h, c);
        break;
      case 'lamp':
        G.near.lathe(f, 6, 0.3 * h, 0.3 * h, pairs([0.4, y, 0.2, y + 0.1 * h, 0.2, y + 0.65 * h, 0.8, y + 0.7 * h]), c); // prettier-ignore
        G.near.lathe(f, 8, 0.4 * h, 0.4 * h, pairs([0.3, y + 0.68 * h, 1, y + 0.82 * h, 0, y + h]), [0.7, 0.66, 0.52]); // prettier-ignore
        break;
      case 'arms': {
        // a coat of arms or cartouche without its picture: an oval shield between two scrolls
        const o = (q.out ?? 0.2) + 0.05;
        disc(G, w, s, o, y + 0.5 * h, 0.42 * h, c);
        disc(G, w, s, o + 0.06, y + 0.5 * h, 0.28 * h, shade(c, 0.72));
        for (const e of [-1, 1])
          block(G.near, w, s + e * 0.52 * h - 0.14 * h, s + e * 0.52 * h + 0.14 * h, o, y + 0.1 * h, y + 0.62 * h, c); // prettier-ignore
        block(G.near, w, s - 0.2 * h, s + 0.2 * h, o + 0.1, y + 0.86 * h, y + h, c);
        break;
      }
      case 'winged': {
        statueFigure(G.main, f, 'standing', y, h, L);
        // two raised wings, each a pair of leaves seen from both sides
        for (const e of [-1, 1]) {
          const v = (u: number, t: number, o: number) => {
            const b = pt(w, s + e * u * h, (q.out ?? 0.2) + o, y + t * h);
            return b;
          };
          const leaf = [v(0.06, 0.62, -0.12), v(0.42, 1.02, -0.3), v(0.5, 0.72, -0.34), v(0.2, 0.42, -0.2)] as const; // prettier-ignore
          G.main.quad(leaf[0], leaf[1], leaf[2], leaf[3], c);
          G.main.quad(leaf[3], leaf[2], leaf[1], leaf[0], shade(c, 0.8));
        }
        break;
      }
      default:
        if (q.form === 'group') plinth(G, f, y, h, q.out ?? 0.2, c);
        statueFigure(G.main, f, q.form ?? 'standing', y, h, L, 0.45 * h);
    }
  }
}
