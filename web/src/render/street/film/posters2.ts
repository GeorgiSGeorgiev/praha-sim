// More posters of the film sets (posters.ts).
import { FACE } from '../../lettering';
import { type Art, disc, line, poster, shape, sky } from './poster-art';

export const POSTERS2: Record<string, Art> = {
  boots: poster(
    'boots',
    'Tulák',
    'Boty, které něco vydrží',
    'Vyrobeno pro dlouhé cesty',
    '#fff6e0',
    FACE.narrow,
    (g, w, h) => {
      sky(g, w, h, '#c9552a', '#e98a3c', '#f1b45a');
      shape(
        g,
        '#8a3a1c',
        [0, h * 0.74],
        [w * 0.3, h * 0.6],
        [w * 0.55, h * 0.7],
        [w * 0.8, h * 0.56],
        [w, h * 0.68],
        [w, h],
        [0, h],
      );
      const o = [w * 0.16, h * 0.5] as const;
      const B = (u: number, v: number): [number, number] => [o[0] + u, o[1] + v];
      shape(
        g,
        '#4b2814',
        B(14, 0),
        B(78, -4),
        B(82, 58),
        B(112, 82),
        B(158, 94),
        B(174, 116),
        B(172, 134),
        B(6, 134),
        B(4, 100),
        B(16, 60),
      );
      shape(
        g,
        '#1c1410',
        B(2, 132),
        B(176, 132),
        B(178, 150),
        B(108, 152),
        B(104, 146),
        B(58, 146),
        B(56, 154),
        B(4, 154),
      );
      shape(g, '#7a4524', B(20, 8), B(44, 6), B(50, 62), B(30, 96), B(12, 98), B(24, 60));
      for (let k = 0; k < 5; k++) {
        line(g, '#f0d9a4', 4, B(60 + k * 6, 16 + k * 15), B(84 + k * 8, 22 + k * 15));
        disc(g, ...B(58 + k * 6, 16 + k * 15), 3.6, '#d9b45a');
      }
    },
  ),
  books: poster(
    'books',
    'Knihy Lampa',
    'Otevřeno do půlnoci',
    'Čtěte, co vás baví',
    '#fff3cf',
    FACE.serif,
    (g, w, h) => {
      sky(g, w, h, '#0f2b33', '#17434a', '#0a1c22');
      const glow = g.createRadialGradient(w * 0.5, h * 0.46, 4, w * 0.5, h * 0.52, 150);
      glow.addColorStop(0, 'rgba(255,226,150,0.95)');
      glow.addColorStop(1, 'rgba(255,200,110,0)');
      g.fillStyle = glow;
      g.fillRect(0, h * 0.2, w, h * 0.7);
      shape(
        g,
        '#d8902e',
        [w * 0.38, h * 0.36],
        [w * 0.62, h * 0.36],
        [w * 0.74, h * 0.48],
        [w * 0.26, h * 0.48],
      );
      line(g, '#d9c08a', 7, [w * 0.5, h * 0.48], [w * 0.5, h * 0.7]);
      const c = ['#a8323a', '#2f6f8c', '#d8a43a', '#3d7a55', '#e6dcc4'];
      c.forEach((k, i) => {
        const y = h * (0.85 - i * 0.038);
        const o = [0, 14, -8, 8, -4][i]!;
        shape(g, k, [w * 0.17 + o, y], [w * 0.8 + o, y], [w * 0.8 + o, y + 16], [w * 0.17 + o, y + 16]);
        shape(
          g,
          '#f4ecd8',
          [w * 0.76 + o, y + 3],
          [w * 0.8 + o, y + 3],
          [w * 0.8 + o, y + 13],
          [w * 0.76 + o, y + 13],
        );
      });
    },
  ),
  peaks: poster(
    'peaks',
    'Hory čekají',
    'Vlakem na sníh za tři hodiny',
    'Jízdenka i s permanentkou',
    '#0f2c4a',
    FACE.narrow,
    (g, w, h) => {
      sky(g, w, h, '#bfe4f5', '#eaf7fb', '#ffffff');
      disc(g, w * 0.77, h * 0.36, 25, '#ffd76a');
      shape(
        g,
        '#7fa6c4',
        [0, h * 0.7],
        [w * 0.28, h * 0.42],
        [w * 0.5, h * 0.64],
        [w * 0.72, h * 0.46],
        [w, h * 0.68],
        [w, h],
        [0, h],
      );
      shape(
        g,
        '#ffffff',
        [w * 0.28, h * 0.42],
        [w * 0.38, h * 0.52],
        [w * 0.31, h * 0.51],
        [w * 0.26, h * 0.545],
        [w * 0.17, h * 0.53],
      );
      shape(
        g,
        '#ffffff',
        [w * 0.72, h * 0.46],
        [w * 0.83, h * 0.545],
        [w * 0.74, h * 0.535],
        [w * 0.68, h * 0.57],
        [w * 0.61, h * 0.55],
      );
      shape(g, '#f4fbff', [0, h * 0.74], [w, h * 0.62], [w, h], [0, h]);
      line(
        g,
        '#a9c9dd',
        4,
        [w * 0.95, h * 0.655],
        [w * 0.62, h * 0.76],
        [w * 0.75, h * 0.83],
        [w * 0.4, h * 0.895],
      );
      for (const [u, v, s] of [
        [0.1, 0.8, 1],
        [0.2, 0.83, 1.3],
        [0.9, 0.8, 1.2],
      ] as const)
        for (let k = 0; k < 3; k++)
          shape(
            g,
            '#1d5a4c',
            [w * u, h * v - 44 * s + k * 13 * s],
            [w * u + (9 + k * 5) * s, h * v - 20 * s + k * 13 * s],
            [w * u - (9 + k * 5) * s, h * v - 20 * s + k * 13 * s],
          );
    },
  ),
  circus: poster(
    'circus',
    'Cirkus Kometa',
    'Jen dvanáct večerů',
    'Letenská pláň',
    '#fff4d0',
    FACE.narrow,
    (g, w, h) => {
      sky(g, w, h, '#16224a', '#33407c');
      for (let k = 0; k < 26; k++)
        disc(g, (k * 97) % w, 120 + ((k * 61) % 150), 1.2 + (k % 3) * 0.7, '#fff4d0');
      const [x, top, y] = [w / 2, h * 0.4, h * 0.6];
      for (let k = 0; k < 10; k++) {
        const [a, b] = [-110 + k * 22, -88 + k * 22];
        shape(g, k % 2 ? '#f4ead2' : '#c92a35', [x, top], [x + b, y], [x + a, y]);
        shape(
          g,
          k % 2 ? '#e0d3b4' : '#a51f2b',
          [x + a, y],
          [x + b, y],
          [x + b * 0.94, h * 0.84],
          [x + a * 0.94, h * 0.84],
        );
        disc(g, x + a + 11, y, 11, k % 2 ? '#f4ead2' : '#c92a35', 8);
      }
      shape(g, '#1a1020', [x - 24, h * 0.84], [x - 8, h * 0.66], [x + 8, h * 0.66], [x + 24, h * 0.84]);
      line(g, '#fff4d0', 3, [x, top], [x, top - 26]);
      shape(g, '#f2b632', [x, top - 26], [x + 28, top - 18], [x, top - 10]);
      shape(g, '#24305e', [0, h * 0.84], [w, h * 0.84], [w, h], [0, h]);
    },
  ),
  bike: poster(
    'bike',
    'Kolo Vážka',
    'Lehké jako ranní vítr',
    'Zkušební jízda zdarma',
    '#12333a',
    FACE.plain,
    (g, w, h) => {
      sky(g, w, h, '#7fd6cf', '#c9f0e4', '#f7f3cf');
      const [a, b, y, r] = [w * 0.26, w * 0.74, h * 0.68, 48];
      disc(g, w / 2, y + 54, 112, 'rgba(18,51,58,0.18)', 8);
      for (const x of [a, b]) {
        g.strokeStyle = '#12333a';
        g.lineWidth = 6;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.stroke();
        for (let k = 0; k < 9; k++)
          line(
            g,
            'rgba(18,51,58,0.45)',
            1.2,
            [x, y],
            [x + Math.cos(k * 0.698) * r, y + Math.sin(k * 0.698) * r],
          );
      }
      const [c, s, f] = [
        [w * 0.47, y + 4],
        [w * 0.4, y - 66],
        [w * 0.665, y - 66],
      ] as [number, number][];
      line(g, '#e2452f', 7, [a, y], c!, s!, [a, y]);
      line(g, '#e2452f', 7, c!, f!, s!);
      line(g, '#e2452f', 7, [b, y], [w * 0.65, y - 84]);
      line(g, '#12333a', 6, [w * 0.65, y - 84], [w * 0.72, y - 92], [w * 0.74, y - 80]);
      line(g, '#12333a', 9, [w * 0.34, y - 78], [w * 0.45, y - 76]);
      disc(g, ...c!, 9, '#12333a');
    },
  ),
  soda: poster(
    'soda',
    'Šípkovka',
    'Limonáda z divokých šípků',
    'Dobře vychlazená',
    '#fff8ec',
    FACE.narrow,
    (g, w, h) => {
      sky(g, w, h, '#d92c48', '#f0593f', '#f9a24a');
      const x = w / 2;
      for (let k = 0; k < 9; k++)
        disc(
          g,
          x + Math.cos(k * 2.2) * 88,
          h * 0.62 + Math.sin(k * 3.1) * 96,
          8 + (k % 3) * 5,
          'rgba(255,255,255,0.22)',
        );
      const glass = g.createLinearGradient(x - 40, 0, x + 40, 0);
      glass.addColorStop(0, '#7d1022');
      glass.addColorStop(0.35, '#ff6a62');
      glass.addColorStop(1, '#8e1428');
      shape(
        g,
        glass,
        [x - 13, h * 0.4],
        [x + 13, h * 0.4],
        [x + 15, h * 0.48],
        [x + 39, h * 0.55],
        [x + 39, h * 0.86],
        [x + 33, h * 0.885],
        [x - 33, h * 0.885],
        [x - 39, h * 0.86],
        [x - 39, h * 0.55],
        [x - 15, h * 0.48],
      );
      shape(g, '#f3d9a0', [x - 15, h * 0.375], [x + 15, h * 0.375], [x + 15, h * 0.4], [x - 15, h * 0.4]);
      shape(g, '#fff6e2', [x - 39, h * 0.62], [x + 39, h * 0.62], [x + 39, h * 0.78], [x - 39, h * 0.78]);
      disc(g, x - 9, h * 0.7, 15, '#d3202f', 18);
      disc(g, x + 14, h * 0.715, 11, '#a91526', 14);
      shape(g, '#3b7a3f', [x - 6, h * 0.66], [x + 16, h * 0.64], [x + 8, h * 0.672]);
      shape(
        g,
        'rgba(255,255,255,0.45)',
        [x - 31, h * 0.56],
        [x - 24, h * 0.55],
        [x - 24, h * 0.61],
        [x - 31, h * 0.61],
      );
    },
  ),
};
