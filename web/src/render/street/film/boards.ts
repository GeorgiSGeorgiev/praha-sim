// The boards with letters of the film sets: one board each, in the typeface of its place and time.
import { FACE, LINE, write, type Field } from '../../lettering';
import type { Art } from './poster-art';
import { heart } from './heart';
import { skyline } from './skyline';
import { ballerina, lake } from './swan';

type G = CanvasRenderingContext2D;

const plate = (g: G, w: number, h: number, back: string, rim?: string, t = 4): void => {
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  if (!rim) return;
  g.strokeStyle = rim;
  g.lineWidth = t;
  g.strokeRect(t * 1.6, t * 1.6, w - t * 3.2, h - t * 3.2);
};

/** One line on a plain board. */
function board(
  id: string,
  w: number,
  h: number,
  text: string,
  back: string,
  colour: string,
  more: Partial<Field> = {},
  rim?: string,
): Art {
  return {
    w,
    h,
    draw(g) {
      plate(g, w, h, back, rim);
      write(g, `board:${id}`, text, { x: w / 2, y: h / 2, w, h, colour, margin: 0.1, ...more });
    },
  };
}

/** A tube of light in the shape of letters: a dark board, a halo, a hot core. */
function neon(
  id: string,
  w: number,
  h: number,
  text: string,
  colour: string,
  core: string,
  x = w / 2,
  wide = w,
  y = h / 2,
  high = h,
  wall = '#101116',
  lines = 1,
): Art {
  return {
    w,
    h,
    draw(g) {
      if (wall) plate(g, w, h, wall);
      const f = { x, y, w: wide, h: high, face: FACE.narrow, weight: '700', margin: 0.12, lines };
      for (let k = 0; k < 3; k++) write(g, `board:${id}`, text, { ...f, colour, glow: colour });
      const q = write(g, `board:${id}`, text, { ...f, colour });
      g.lineWidth = Math.max(1, q.size * 0.035);
      g.strokeStyle = core;
      g.textAlign = 'center';
      q.lines.forEach((l, i) => g.strokeText(l, x, y + (i - (q.lines.length - 1) / 2) * q.size * LINE + q.size * 0.04)); // prettier-ignore
    },
  };
}

const FORK = '#f2f4f6';

export const BOARDS: Record<string, Art> = {
  // (on the barriers at the ways into a set: nobody but the cast and the crew, venue.ts)
  noentry: {
    w: 256,
    h: 144,
    draw(g) {
      plate(g, 256, 144, '#f2f0e6', '#b3202a', 6);
      const f = { x: 128, w: 236, h: 62, colour: '#1b1b1d', margin: 0.08 };
      write(g, 'board:noentry1', 'NATÁČENÍ', { ...f, y: 46 });
      write(g, 'board:noentry2', 'FILMING · NO ENTRY', { ...f, y: 102, h: 46, colour: '#b3202a' });
    },
  },
  /** The screen over the entrance (9.7 × 2.7 m). */
  swanlake: {
    w: 1536,
    h: 425,
    draw(g, w, h) {
      lake(g, 0, 0, w, h, w * 0.77);
      ballerina(g, w * 0.77, h * 0.94, h * 0.88);
      write(g, 'screen:swan', 'SWAN LAKE', { x: w * 0.31, y: h * 0.36, w: w * 0.58, h: h * 0.4, face: FACE.serif, weight: '400', colour: '#f6faff', glow: '#6fb2ff' }); // prettier-ignore
      g.fillStyle = 'rgba(190,220,255,0.8)';
      g.fillRect(w * 0.16, h * 0.575, w * 0.3, 2.5);
      write(g, 'screen:swan', 'TATIANA JEREMENKO', { x: w * 0.31, y: h * 0.69, w: w * 0.5, h: h * 0.18, face: FACE.serif, weight: '400', colour: '#cfe6ff' }); // prettier-ignore
    },
  },
  // ---- Casino Royale: an exhibition in Miami
  heart: { w: 300, h: 844, draw: heart },
  longbody: board('longbody', 840, 128, 'THE HUMAN BODY', '#6b2430', '#ffe3c0', {
    face: FACE.serif,
    weight: '700',
  }),
  bodies: {
    w: 120,
    h: 640,
    draw(g, w, h) {
      plate(g, w, h, '#6b2430');
      'BODIES'.split('').forEach((c, k) => write(g, `board:bodies${k}`, c, { x: w / 2, y: h * (0.1 + 0.16 * k), w, h: h * 0.155, face: FACE.serif, weight: '700', colour: '#ffb48a' })); // prettier-ignore
    },
  },
  // ---- Bourne: Zürich
  bahnhof: board('bahnhof', 300, 76, 'Bahnhof', '#f1efe8', '#17181b', { weight: '700' }),
  strasse: board('strasse', 540, 90, 'Bahnhofstrasse', '#1f3f86', '#f6f6f2', { weight: '700' }, '#f6f6f2'),
  konsulat: board('konsulat', 200, 176, 'Consulate General', '#b8902f', '#3a2a0c', { face: FACE.serif, weight: '700', lines: 2 }, '#7a5a1c'), // prettier-ignore
  // ---- Blade Runner 2099: invented
  noodles: neon('noodles', 600, 120, 'NOODLES', '#35e070', '#e9fff0', 245, 470),
  soup: neon('soup', 220, 98, 'HOT SOUP', '#ff4a90', '#fff0f6'),
  open: neon('open', 220, 98, 'OPEN 24 H', '#30c8ff', '#f0fbff'),
  repairs: neon('repairs', 250, 177, 'ROBOT REPAIRS', '#ff4a90', '#fff0f6', 125, 250, 88, 177, '#101a1c', 2),
  hotel: {
    w: 120,
    h: 648,
    draw(g, w, h) {
      'HOTEL'.split('').forEach((c, k) => neon('hotel', w, h, c, '#ff4a90', '#fff0f6', w / 2, w, h * (0.1 + 0.2 * k), h * 0.195, k ? '' : '#15161c').draw(g, w, h)); // prettier-ignore
    },
  },
  skyline: { w: 700, h: 520, draw: skyline },
  rooms: neon('rooms', 300, 100, 'ROOMS', '#a060ff', '#f4ecff'),
  // ---- New York
  west: board('west', 330, 84, 'W 46 St', '#0b6b3a', FORK, { weight: '700' }, FORK),
  avenue: board('avenue', 330, 84, '9 Av', '#0b6b3a', FORK, { weight: '700' }, FORK),
  oneway: {
    w: 330,
    h: 110,
    draw(g, w, h) {
      plate(g, w, h, '#17181b', FORK);
      g.fillStyle = FORK;
      g.beginPath();
      [[24, 38], [240, 38], [240, 18], [308, 55], [240, 92], [240, 72], [24, 72]].forEach(([x, y], k) => (k ? g.lineTo(x!, y!) : g.moveTo(x!, y!))); // prettier-ignore
      g.fill();
      write(g, 'board:oneway', 'ONE WAY', { x: 134, y: 55, w: 212, h: 36, colour: '#17181b', weight: '700' });
    },
  },
  noparking: {
    w: 150,
    h: 226,
    draw(g, w, h) {
      plate(g, w, h, FORK, '#b3202a');
      write(g, 'board:noparking', 'NO PARKING', { x: w / 2, y: h * 0.27, w: w * 0.86, h: h * 0.38, colour: '#b3202a', weight: '700', lines: 2 }); // prettier-ignore
      write(g, 'board:noparking', '8 AM – 6 PM', { x: w / 2, y: h * 0.56, w: w * 0.86, h: h * 0.14, colour: '#b3202a', weight: '700' }); // prettier-ignore
      write(g, 'board:noparking', 'EXCEPT SUNDAY', { x: w / 2, y: h * 0.74, w: w * 0.86, h: h * 0.12, colour: '#b3202a', weight: '700' }); // prettier-ignore
    },
  },
  nyplate: board('nyplate', 150, 76, 'KTR 4816', '#e6a81c', '#14233f', { weight: '700' }, '#14233f'),
  taxi: board('taxi', 220, 84, 'TAXI', '#f6c12a', '#17181b', { weight: '700' }),
  news: board('news', 200, 72, 'Evening Star', '#1d3f8a', '#f6f6f2', { face: FACE.serif, weight: '700' }),
};
