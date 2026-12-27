// The large screen of the Blade Runner set: an invented advertisement for journeys by night (docs/film-shoots.md).
import { FACE, write } from '../../lettering';

/** Left edge and height of the towers, as shares of the picture. */
const FAR = [[0, 0.3], [0.09, 0.42], [0.17, 0.34], [0.26, 0.5], [0.33, 0.36], [0.62, 0.4], [0.7, 0.52], [0.79, 0.38], [0.88, 0.46], [0.95, 0.33]] as const; // prettier-ignore
const NEAR = [
  [0, 0.46],
  [0.12, 0.3],
  [0.21, 0.24],
  [0.74, 0.26],
  [0.83, 0.58],
  [0.93, 0.4],
] as const;

function towers(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  rows: readonly (readonly [number, number])[],
  wide: number,
  colour: string,
  lit: string,
): void {
  // prettier-ignore
  const foot = h * 0.76;
  rows.forEach(([x, up], k) => {
    const [x0, y0, tw] = [x * w, foot - up * h * 0.86, wide * w * (0.8 + 0.12 * (k % 4))];
    g.fillStyle = colour;
    g.fillRect(x0, y0, tw, foot - y0);
    g.fillRect(x0 + tw * 0.3, y0 - h * 0.025, tw * 0.4, h * 0.03);
    g.fillRect(x0 + tw * 0.49, y0 - h * 0.075, 2, h * 0.07);
    g.fillStyle = lit;
    for (let r = 0; r < (foot - y0) / 11 - 1; r++)
      for (let c = 0; c < tw / 8 - 1; c++)
        if ((r * 7 + c * 13 + k * 5 + r * c) % 6 < 2) g.fillRect(x0 + 4 + c * 8, y0 + 6 + r * 11, 4, 5);
  });
}

export function skyline(g: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = g.createLinearGradient(0, 0, 0, h * 0.76);
  sky.addColorStop(0, '#241046');
  sky.addColorStop(0.45, '#8a1f6e');
  sky.addColorStop(0.8, '#f0603c');
  sky.addColorStop(1, '#ffc060');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h * 0.76);
  const [sx, sy, r] = [w * 0.5, h * 0.44, h * 0.235];
  const glow = g.createRadialGradient(sx, sy, r * 0.8, sx, sy, r * 2.2);
  glow.addColorStop(0, 'rgba(255,214,140,0.75)');
  glow.addColorStop(1, 'rgba(255,150,90,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h * 0.76);
  const disc = g.createLinearGradient(0, sy - r, 0, sy + r);
  disc.addColorStop(0, '#fff2c0');
  disc.addColorStop(1, '#ff9a4a');
  g.fillStyle = disc;
  g.beginPath();
  g.arc(sx, sy, r, 0, 7);
  g.fill();
  towers(g, w, h, FAR, 0.075, '#5a1f52', 'rgba(255,190,120,0.55)');
  towers(g, w, h, NEAR, 0.1, '#1c0c26', 'rgba(255,214,150,0.9)');
  // a ship that rises past the sun, its trail behind it
  const trail = g.createLinearGradient(w * 0.3, h * 0.6, w * 0.56, h * 0.31);
  trail.addColorStop(0, 'rgba(255,255,255,0)');
  trail.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = trail;
  g.beginPath();
  g.moveTo(w * 0.3, h * 0.62);
  g.quadraticCurveTo(w * 0.47, h * 0.5, w * 0.562, h * 0.305);
  g.lineTo(w * 0.575, h * 0.32);
  g.quadraticCurveTo(w * 0.48, h * 0.53, w * 0.3, h * 0.62);
  g.fill();
  g.fillStyle = '#20102c';
  g.beginPath();
  g.moveTo(w * 0.602, h * 0.215);
  g.quadraticCurveTo(w * 0.6, h * 0.27, w * 0.58, h * 0.325);
  g.lineTo(w * 0.557, h * 0.3);
  g.quadraticCurveTo(w * 0.575, h * 0.245, w * 0.602, h * 0.215);
  g.fill();
  g.fillStyle = '#140a1e';
  g.fillRect(0, h * 0.76, w, h * 0.24);
  write(g, 'screen:skyline', 'NIGHT FLIGHTS', { x: w / 2, y: h * 0.845, w: w * 0.92, h: h * 0.14, face: FACE.narrow, weight: '700', colour: '#6ff0ff', glow: '#18a8d0' }); // prettier-ignore
  write(g, 'screen:skyline', 'Every hour from the river pier', { x: w / 2, y: h * 0.945, w: w * 0.8, h: h * 0.075, colour: '#ffd9b0' }); // prettier-ignore
}
