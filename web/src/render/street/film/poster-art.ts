// How the posters of the film sets are painted: a few shapes, and the lay-out they all share.
import { FACE, write } from '../../lettering';

export type G = CanvasRenderingContext2D;
/** One picture of the sheet: its size (px) and how it is painted with its corner at (0, 0). */
export interface Art {
  w: number;
  h: number;
  draw(g: G, w: number, h: number): void;
}

const [PW, PH] = [248, 460];
export const sky = (g: G, w: number, h: number, ...c: string[]): void => {
  const q = g.createLinearGradient(0, 0, 0, h);
  c.forEach((k, i) => q.addColorStop(i / (c.length - 1), k));
  g.fillStyle = q;
  g.fillRect(0, 0, w, h);
};
export const disc = (g: G, x: number, y: number, r: number, c: string | CanvasGradient, ry = r): void => {
  g.fillStyle = c;
  g.beginPath();
  g.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
  g.fill();
};
export const shape = (g: G, c: string | CanvasGradient, ...p: [number, number][]): void => {
  g.fillStyle = c;
  g.beginPath();
  p.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
};
export const line = (g: G, c: string, w: number, ...p: [number, number][]): void => {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  p.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
};

/** A poster: a picture, a title, one line under it, the small print at its foot. */
export function poster(
  id: string,
  title: string,
  line2: string,
  foot: string,
  ink: string,
  face: string,
  picture: (g: G, w: number, h: number) => void,
  titleAt = 0.11,
  weight = '700',
): Art {
  return {
    w: PW,
    h: PH,
    draw(g, w, h) {
      picture(g, w, h);
      const put = (t: string, y: number, high: number, lines: number, f = face, k = weight, max = 90): void =>
        void write(g, `poster:${id}`, t, { x: w / 2, y: h * y, w, h: h * high, face: f, weight: k, colour: ink, lines, max, margin: 0.07 }); // prettier-ignore
      put(title, titleAt, 0.19, 2);
      put(line2, titleAt + 0.125, 0.065, 1, FACE.plain, '600', 24);
      put(foot, 0.95, 0.06, 1, FACE.plain, '600', 20);
    },
  };
}

/** A strip of the sheet below y, coloured down. */
export function sky2(g: G, x: number, y: number, w: number, h: number, a: string, b: string): void {
  const q = g.createLinearGradient(0, y, 0, y + h);
  q.addColorStop(0, a);
  q.addColorStop(1, b);
  g.fillStyle = q;
  g.fillRect(x, y, w, h);
}
