// The posters and boards of the film sets, painted once onto one sheet. Everything here is our own: the names of goods,
// evenings and shops are invented, the pictures are drawn for this city and copy nobody's.
import { FACE } from '../../lettering';
import { ballerina, lake } from './swan';

import { type Art, disc, line, poster, shape, sky, sky2 } from './poster-art';
import { POSTERS2 } from './posters2';

export const POSTERS: Record<string, Art> = {
  swan: poster(
    'swan',
    'Labutí jezero',
    'Balet o čtyřech dějstvích',
    'Dnes v 19.00',
    '#f2f8ff',
    FACE.serif,
    (g, w, h) => {
      lake(g, 0, 0, w, h, w * 0.5);
      ballerina(g, w * 0.5, h * 0.86, h * 0.52);
    },
  ),
  coffee: poster(
    'coffee',
    'Káva Vrána',
    'Pražíme každé ráno',
    'Dobré ráno začíná tady',
    '#fff1dc',
    FACE.serif,
    (g, w, h) => {
      sky(g, w, h, '#4a2413', '#7b3d1d', '#2c140b');
      const [x, y] = [w * 0.46, h * 0.63];
      disc(g, x + 8, y + 88, 96, '#1d0d07', 17);
      disc(g, x, y + 80, 92, '#efe4d2', 18);
      disc(g, x, y + 76, 62, '#cbbba2', 11);
      line(g, '#f7eee0', 15, [x + 66, y - 14], [x + 100, y - 8], [x + 98, y + 30], [x + 52, y + 46]);
      const cup = g.createLinearGradient(x - 74, 0, x + 74, 0);
      cup.addColorStop(0, '#d9ccb8');
      cup.addColorStop(0.4, '#fffaf0');
      cup.addColorStop(1, '#bfae95');
      shape(
        g,
        cup,
        [x - 74, y - 34],
        [x + 74, y - 34],
        [x + 62, y + 34],
        [x + 38, y + 74],
        [x - 38, y + 74],
        [x - 62, y + 34],
      );
      disc(g, x, y - 34, 74, '#f7eee0', 17);
      disc(g, x, y - 32, 65, '#3a1a0c', 13);
      disc(g, x - 8, y - 32, 34, '#a8683a', 6);
      for (const k of [-1, 0, 1]) {
        g.strokeStyle = 'rgba(255,240,220,0.4)';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(x + k * 26, y - 58);
        g.bezierCurveTo(x + k * 26 + 22, y - 84, x + k * 26 - 22, y - 104, x + k * 26 + 8, y - 132);
        g.stroke();
      }
    },
  ),
  train: poster(
    'train',
    'Noční vlak k moři',
    'Usnete doma, vzbudíte se u vln',
    'Odjezd každý večer',
    '#ffffff',
    FACE.narrow,
    (g, w, h) => {
      sky(g, w, h, '#0d1b3e', '#28447f', '#e08a5a', '#f6c684');
      disc(g, w * 0.7, h * 0.6, 34, '#fff0c8');
      shape(
        g,
        '#1b2a52',
        [0, h * 0.62],
        [w * 0.2, h * 0.5],
        [w * 0.42, h * 0.62],
        [w * 0.62, h * 0.54],
        [w, h * 0.64],
        [w, h * 0.7],
        [0, h * 0.7],
      );
      sky2(g, 0, h * 0.68, w, h * 0.32, '#2d5f8c', '#0b1c38');
      // the train comes round a bend towards the reader
      shape(
        g,
        '#0a1226',
        [0, h * 0.9],
        [w * 0.62, h * 0.78],
        [w, h * 0.74],
        [w, h * 0.78],
        [w * 0.7, h * 0.92],
        [0, h],
      );
      shape(
        g,
        '#c8263a',
        [w * 0.12, h * 0.6],
        [w * 0.36, h * 0.6],
        [w * 0.4, h * 0.86],
        [w * 0.08, h * 0.88],
      );
      shape(g, '#8e1628', [w * 0.36, h * 0.6], [w, h * 0.665], [w, h * 0.745], [w * 0.4, h * 0.86]);
      shape(
        g,
        '#152138',
        [w * 0.15, h * 0.625],
        [w * 0.335, h * 0.625],
        [w * 0.345, h * 0.7],
        [w * 0.14, h * 0.705],
      );
      for (let k = 0; k < 7; k++) {
        const u = 0.43 + k * 0.082;
        const d = 1 - k * 0.095;
        shape(
          g,
          '#ffdf9a',
          [w * u, h * (0.655 + k * 0.003)],
          [w * (u + 0.05 * d), h * (0.66 + k * 0.003)],
          [w * (u + 0.05 * d), h * (0.66 + 0.055 * d)],
          [w * u, h * (0.66 + 0.06 * d)],
        );
      }
      for (const u of [0.13, 0.33]) disc(g, w * u, h * 0.79, 9, '#fff6d0');
    },
  ),
  garden: poster(
    'garden',
    'Zimní zahrada',
    'Výstava skla a květin',
    'Do konce března',
    '#143d34',
    FACE.serif,
    (g, w, h) => {
      sky(g, w, h, '#eef5ec', '#cfe6d6');
      const [x, y] = [w / 2, h * 0.62];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        g.save();
        g.translate(x, y);
        g.rotate(a);
        const q = g.createLinearGradient(0, 0, 0, -118);
        q.addColorStop(0, '#b3123f');
        q.addColorStop(1, '#f58aa5');
        g.fillStyle = q;
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(-54, -44, -34, -112, 0, -118);
        g.bezierCurveTo(34, -112, 54, -44, 0, 0);
        g.fill();
        g.restore();
      }
      disc(g, x, y, 25, '#f7c93e');
      for (let k = 0; k < 13; k++)
        disc(g, x + Math.cos(k * 2.4) * 15, y + Math.sin(k * 2.4) * 15, 3.4, '#9a5a10');
      shape(g, '#2f7a56', [x - 5, y + 108], [x + 5, y + 108], [x + 9, h * 0.91], [x - 3, h * 0.91]);
    },
  ),
  jazz: poster(
    'jazz',
    'Jazz na lodi',
    'Pátek a sobota od 20.30',
    'Nástup u mostu',
    '#ffe9b8',
    FACE.narrow,
    (g, w, h) => {
      sky(g, w, h, '#1d0b36', '#5b1a56', '#c23f4d');
      disc(g, w * 0.5, h * 0.6, 92, 'rgba(255,196,96,0.92)');
      // a trumpet held up to the moon
      g.save();
      g.translate(w * 0.5, h * 0.62);
      g.rotate(-0.42);
      line(g, '#2a0f24', 13, [-96, 0], [58, 0]);
      line(g, '#2a0f24', 11, [-50, 0], [-58, 26], [-20, 34], [28, 32], [40, 12], [26, 0]);
      shape(g, '#2a0f24', [50, -8], [84, -20], [106, -42], [106, 42], [84, 20], [50, 8]);
      disc(g, 106, 0, 9, '#5d2748', 42);
      for (const k of [-26, -6, 14]) {
        line(g, '#2a0f24', 10, [k, -26], [k, 40]);
        line(g, '#2a0f24', 6, [k, -36], [k, -26]);
        disc(g, k, -38, 7, '#2a0f24', 4);
      }
      disc(g, -98, 0, 6, '#2a0f24', 10);
      g.restore();
      for (let k = 0; k < 9; k++)
        line(
          g,
          `rgba(255,214,150,${0.5 - k * 0.045})`,
          3,
          [w * (0.2 + 0.03 * (k % 3)), h * (0.83 + k * 0.009)],
          [w * (0.8 - 0.05 * (k % 4)), h * (0.83 + k * 0.009)],
        );
    },
  ),
  watch: poster(
    'watch',
    'Okamžik',
    'Hodinky na celý život',
    'Hodinářství od Vltavy',
    '#f3ead6',
    FACE.serif,
    (g, w, h) => {
      sky(g, w, h, '#101418', '#26313a', '#0b0e11');
      const [x, y] = [w / 2, h * 0.6];
      shape(g, '#5a3420', [x - 34, y - 138], [x + 34, y - 138], [x + 42, y - 60], [x - 42, y - 60]);
      shape(g, '#5a3420', [x - 42, y + 60], [x + 42, y + 60], [x + 34, y + 138], [x - 34, y + 138]);
      const rim = g.createLinearGradient(x - 88, y - 88, x + 88, y + 88);
      rim.addColorStop(0, '#f8f2e2');
      rim.addColorStop(0.5, '#8d8574');
      rim.addColorStop(1, '#eee6d2');
      disc(g, x, y, 90, rim);
      disc(g, x, y, 78, '#f6f1e4');
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        line(
          g,
          '#23262a',
          k % 3 ? 3 : 7,
          [x + Math.cos(a) * 60, y + Math.sin(a) * 60],
          [x + Math.cos(a) * 70, y + Math.sin(a) * 70],
        );
      }
      line(g, '#23262a', 7, [x, y], [x - 34, y - 24]);
      line(g, '#23262a', 5, [x, y], [x + 34, y - 48]);
      line(g, '#b3262e', 2, [x - 8, y - 16], [x + 26, y + 54]);
      disc(g, x, y, 6, '#23262a');
    },
  ),
  ...POSTERS2,
};
