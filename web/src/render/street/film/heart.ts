// The tall banner of the exhibition in Miami (Casino Royale set, docs/film-shoots.md): a painted heart, ours.
import { FACE, write } from '../../lettering';

type G = CanvasRenderingContext2D;

function tube(g: G, wide: number, dark: string, light: string, ...p: number[]): void {
  const path = new Path2D();
  path.moveTo(p[0]!, p[1]!);
  for (let k = 2; k + 5 < p.length; k += 6) path.bezierCurveTo(p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!, p[k + 4]!, p[k + 5]!); // prettier-ignore
  g.lineCap = 'round';
  for (const [w, c] of [
    [wide, dark],
    [wide * 0.72, light],
    [wide * 0.2, 'rgba(255,235,215,0.35)'],
  ] as const) {
    // prettier-ignore
    g.strokeStyle = c;
    g.lineWidth = w;
    g.stroke(path);
  }
}

export function heart(g: G, w: number, h: number): void {
  const back = g.createRadialGradient(w / 2, h * 0.4, 20, w / 2, h * 0.42, h * 0.55);
  back.addColorStop(0, '#8e2a30');
  back.addColorStop(0.55, '#3c0f1c');
  back.addColorStop(1, '#16060e');
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.save();
  g.translate(w / 2, h * 0.4);
  g.scale(w / 300, w / 300);
  // the great vessels behind, then the body of it, then what runs over it
  tube(g, 30, '#23406e', '#4a78b4', -58, -40, -62, -90, -60, -130, -58, -176);
  tube(g, 40, '#7e1a18', '#d8483a', 4, -30, 0, -110, 22, -150, 56, -128, 88, -108, 84, -70, 82, -40);
  tube(g, 16, '#7e1a18', '#d8483a', 14, -128, 10, -150, 8, -165, 8, -184);
  tube(g, 14, '#7e1a18', '#d8483a', 44, -136, 46, -155, 50, -168, 54, -182);
  tube(g, 30, '#23406e', '#5a88c0', 30, -20, 30, -60, 60, -78, 112, -82);
  const body = new Path2D();
  body.moveTo(-74, -58);
  body.bezierCurveTo(-120, -20, -112, 60, -58, 112);
  body.bezierCurveTo(-24, 146, 22, 172, 50, 166);
  body.bezierCurveTo(96, 150, 118, 60, 100, -6);
  body.bezierCurveTo(90, -46, 54, -58, 22, -46);
  body.bezierCurveTo(-6, -70, -46, -80, -74, -58);
  const flesh = g.createRadialGradient(-26, -4, 10, 6, 40, 150);
  flesh.addColorStop(0, '#f2806a');
  flesh.addColorStop(0.45, '#c93a34');
  flesh.addColorStop(1, '#6e1418');
  g.fillStyle = flesh;
  g.fill(body);
  g.save();
  g.clip(body);
  tube(g, 9, '#5a1016', '#e8604a', 30, -48, 6, 0, 20, 70, 52, 168);
  for (const [x, y, x1, y1] of [
    [14, 14, -46, 44],
    [18, 52, -30, 96],
    [18, 30, 74, 58],
    [28, 80, 88, 92],
    [12, -8, 66, 10],
  ] as const)
    // prettier-ignore
    tube(g, 5, '#5a1016', '#e8604a', x, y, (x + x1) / 2, y - 6, (2 * x1 + x) / 3, y1 - 12, x1, y1);
  g.fillStyle = 'rgba(255,220,200,0.22)';
  g.beginPath();
  g.ellipse(-58, -10, 16, 42, 0.35, 0, 7);
  g.fill();
  g.restore();
  g.restore();
  write(g, 'banner:heart', 'THE HUMAN BODY', { x: w / 2, y: h * 0.735, w: w * 0.92, h: h * 0.15, face: FACE.serif, weight: '700', lines: 2, colour: '#ffe3c0' }); // prettier-ignore
  g.fillStyle = '#d8483a';
  g.fillRect(w * 0.3, h * 0.825, w * 0.4, 3);
  write(g, 'banner:heart', 'MIAMI', { x: w / 2, y: h * 0.885, w: w * 0.86, h: h * 0.1, face: FACE.narrow, weight: '700', colour: '#ffb48a' }); // prettier-ignore
}
