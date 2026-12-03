// A library of generated paintings (user request 2026-12-03): low-resolution pictures in the manner of
// old oil paintings (landscapes, seascapes, still lifes, portraits, river views of a city of spires,
// flower pieces), made here from simple shapes, a seeded random layout and a brush-stroke pass. None
// is a copy of a real work. Drawn once into a canvas atlas (ATLAS × ATLAS cells of CELL px).
import { Rng } from '../../core/rng';

export const CELL = 128;
export const ATLAS = 4;
export const PAINTINGS = ATLAS * ATLAS;
export const GENRES = ['landscape', 'seascape', 'stillLife', 'portrait', 'cityView', 'flowers'] as const;

type Ctx = CanvasRenderingContext2D;

const hsl = (h: number, s: number, l: number) => `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;

function sky(c: Ctx, r: Rng, horizon: number, dusk: boolean): void {
  const g = c.createLinearGradient(0, 0, 0, horizon);
  const h = dusk ? r.range(20, 40) : r.range(195, 215);
  g.addColorStop(0, hsl(dusk ? 215 : h, 35, dusk ? 30 : 48));
  g.addColorStop(1, hsl(h, dusk ? 70 : 30, dusk ? 68 : 78));
  c.fillStyle = g;
  c.fillRect(0, 0, CELL, horizon);
  // clouds: soft lumps
  for (let k = r.int(2, 6); k > 0; k--) {
    const x = r.range(0, CELL);
    const y = r.range(8, horizon * 0.6);
    c.fillStyle = `rgba(255, ${dusk ? 214 : 246}, ${dusk ? 170 : 236}, ${r.range(0.25, 0.55).toFixed(2)})`;
    for (let j = 0; j < 4; j++) {
      c.beginPath();
      c.ellipse(x + j * r.range(6, 11), y + r.range(-3, 3), r.range(7, 14), r.range(3, 6), 0, 0, Math.PI * 2);
      c.fill();
    }
  }
}

function hills(c: Ctx, r: Rng, y0: number, layers: number, hue: number): void {
  for (let l = 0; l < layers; l++) {
    const y = y0 + l * 9;
    c.fillStyle = hsl(hue + l * 8, 30 + l * 6, 52 - l * 9);
    c.beginPath();
    c.moveTo(0, CELL);
    for (let x = 0; x <= CELL; x += 8)
      c.lineTo(x, y - Math.sin(x * r.range(0.02, 0.06) + l) * r.range(3, 10));
    c.lineTo(CELL, CELL);
    c.fill();
  }
}

function tree(c: Ctx, r: Rng, x: number, y: number, s: number): void {
  c.fillStyle = hsl(25, 30, 18);
  c.fillRect(x - s * 0.06, y - s * 0.5, s * 0.12, s * 0.5);
  c.fillStyle = hsl(r.range(85, 120), 35, r.range(16, 28));
  for (let k = 0; k < 5; k++) {
    c.beginPath();
    c.arc(x + r.range(-0.25, 0.25) * s, y - s * r.range(0.55, 0.95), s * r.range(0.18, 0.3), 0, Math.PI * 2);
    c.fill();
  }
}

function landscape(c: Ctx, r: Rng): void {
  const hz = r.range(55, 75);
  sky(c, r, hz + 10, r.next() < 0.5);
  hills(c, r, hz, 3, r.range(70, 100));
  // a river winding to the horizon
  c.fillStyle = 'rgba(150, 175, 190, 0.8)';
  c.beginPath();
  c.moveTo(CELL * r.range(0.3, 0.5), hz + 14);
  c.quadraticCurveTo(CELL * r.range(0.1, 0.9), CELL * 0.8, CELL * r.range(0.2, 0.8), CELL);
  c.lineTo(CELL * r.range(0.55, 0.9), CELL);
  c.quadraticCurveTo(CELL * 0.6, CELL * 0.8, CELL * r.range(0.4, 0.55), hz + 14);
  c.fill();
  for (let k = r.int(2, 5); k > 0; k--)
    tree(c, r, r.range(5, CELL - 5), r.range(hz + 25, CELL - 4), r.range(22, 40));
}

function seascape(c: Ctx, r: Rng): void {
  const hz = r.range(60, 80);
  sky(c, r, hz, r.next() < 0.4);
  const g = c.createLinearGradient(0, hz, 0, CELL);
  g.addColorStop(0, hsl(200, 25, 45));
  g.addColorStop(1, hsl(195, 35, 22));
  c.fillStyle = g;
  c.fillRect(0, hz, CELL, CELL - hz);
  c.strokeStyle = 'rgba(235, 240, 230, 0.35)';
  for (let k = 0; k < 18; k++) {
    const y = r.range(hz + 4, CELL);
    const x = r.range(0, CELL);
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + 5, y - 2, x + 10, y);
    c.stroke();
  }
  // a sailing ship: hull and three sails
  const x = r.range(30, 95);
  const y = hz + r.range(8, 20);
  const s = r.range(0.7, 1.2);
  c.fillStyle = hsl(20, 35, 20);
  c.beginPath();
  c.moveTo(x - 18 * s, y);
  c.lineTo(x + 18 * s, y);
  c.lineTo(x + 12 * s, y + 6 * s);
  c.lineTo(x - 14 * s, y + 6 * s);
  c.fill();
  c.fillStyle = hsl(40, 30, 85);
  for (const dx of [-10, 0, 10]) {
    c.beginPath();
    c.moveTo(x + dx * s, y - 2);
    c.lineTo(x + dx * s, y - 26 * s);
    c.lineTo(x + (dx + 7) * s, y - 6 * s);
    c.fill();
  }
}

function darkGround(c: Ctx, r: Rng): void {
  const g = c.createRadialGradient(CELL * 0.4, CELL * 0.35, 5, CELL / 2, CELL / 2, CELL * 0.8);
  g.addColorStop(0, hsl(r.range(25, 40), 30, 26));
  g.addColorStop(1, hsl(25, 30, 7));
  c.fillStyle = g;
  c.fillRect(0, 0, CELL, CELL);
}

function stillLife(c: Ctx, r: Rng): void {
  darkGround(c, r);
  const ty = r.range(78, 92);
  c.fillStyle = hsl(r.range(15, 30), 35, 22);
  c.fillRect(0, ty, CELL, CELL - ty);
  c.fillStyle = hsl(30, 20, 70); // a cloth over the table edge
  c.fillRect(r.range(0, 30), ty - 2, r.range(40, 70), 10);
  // a jug
  const jx = r.range(30, 60);
  c.fillStyle = hsl(r.range(20, 210), 25, 40);
  c.beginPath();
  c.ellipse(jx, ty - 18, 13, 19, 0, 0, Math.PI * 2);
  c.fill();
  c.fillRect(jx - 5, ty - 46, 10, 14);
  // fruit
  for (let k = r.int(3, 7); k > 0; k--) {
    c.fillStyle = hsl([10, 35, 50, 90, 0][r.int(0, 5)]!, 65, r.range(35, 55));
    c.beginPath();
    c.arc(r.range(55, 110), ty - r.range(4, 9), r.range(5, 9), 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = 'rgba(255, 240, 210, 0.5)'; // highlights
  c.beginPath();
  c.arc(jx - 5, ty - 25, 3, 0, Math.PI * 2);
  c.fill();
}

function portrait(c: Ctx, r: Rng): void {
  darkGround(c, r);
  const cx = CELL / 2 + r.range(-8, 8);
  // shoulders and dress
  c.fillStyle = hsl(r.range(0, 360), r.range(20, 45), r.range(12, 30));
  c.beginPath();
  c.ellipse(cx, CELL + 10, 48, 50, 0, Math.PI, 0);
  c.fill();
  // collar
  c.fillStyle = hsl(40, 20, 82);
  c.beginPath();
  c.ellipse(cx, CELL - 38, 18, 6, 0, 0, Math.PI * 2);
  c.fill();
  // neck and head (no features beyond shading: nobody in particular)
  const skin = hsl(r.range(20, 32), 40, r.range(62, 72));
  c.fillStyle = skin;
  c.fillRect(cx - 6, CELL - 52, 12, 14);
  c.beginPath();
  c.ellipse(cx, CELL - 66, 15, 19, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(60, 35, 20, 0.35)';
  c.beginPath();
  c.ellipse(cx + 6, CELL - 64, 8, 16, 0, 0, Math.PI * 2);
  c.fill();
  // hair or a cap
  c.fillStyle = hsl(r.range(15, 35), 35, r.range(8, 30));
  c.beginPath();
  c.ellipse(cx, CELL - 78, 17, 10, 0, Math.PI, 0);
  c.fill();
}

function cityView(c: Ctx, r: Rng): void {
  const hz = r.range(55, 70);
  sky(c, r, hz + 20, r.next() < 0.6);
  // skyline: houses, towers with pointed spires and a domed church
  for (let x = 0; x < CELL;) {
    const w = r.range(6, 14);
    const h = r.range(8, 22);
    c.fillStyle = hsl(r.range(20, 40), 25, r.range(35, 55));
    c.fillRect(x, hz + 20 - h, w, h + 30);
    c.fillStyle = hsl(10, 45, 32);
    c.beginPath();
    c.moveTo(x, hz + 20 - h);
    c.lineTo(x + w / 2, hz + 14 - h);
    c.lineTo(x + w, hz + 20 - h);
    c.fill();
    if (r.next() < 0.2) {
      c.fillStyle = hsl(150, 15, 30);
      c.fillRect(x + w / 2 - 2, hz - h - 6, 4, 22);
      c.beginPath();
      c.moveTo(x + w / 2 - 3, hz - h - 6);
      c.lineTo(x + w / 2, hz - h - 26);
      c.lineTo(x + w / 2 + 3, hz - h - 6);
      c.fill();
    }
    x += w;
  }
  // river and an arched bridge
  c.fillStyle = hsl(205, 20, 40);
  c.fillRect(0, hz + 40, CELL, CELL);
  c.fillStyle = hsl(35, 20, 45);
  const by = hz + 38;
  c.fillRect(0, by, CELL, 6);
  c.fillStyle = hsl(205, 20, 30);
  for (let x = 6; x < CELL; x += 20) {
    c.beginPath();
    c.ellipse(x + 7, by + 14, 7, 8, 0, Math.PI, 0);
    c.fill();
  }
}

function flowers(c: Ctx, r: Rng): void {
  darkGround(c, r);
  const vx = CELL / 2 + r.range(-10, 10);
  c.fillStyle = hsl(r.range(30, 220), 20, 35);
  c.beginPath();
  c.ellipse(vx, CELL - 22, 14, 20, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = hsl(100, 35, 20);
  for (let k = 0; k < 16; k++) {
    c.beginPath();
    c.ellipse(vx + r.range(-28, 28), r.range(30, 85), 3, 9, r.range(0, 3), 0, Math.PI * 2);
    c.fill();
  }
  for (let k = r.int(10, 18); k > 0; k--) {
    c.fillStyle = hsl([0, 10, 45, 55, 300, 330, 210][r.int(0, 7)]!, r.range(45, 75), r.range(45, 75));
    c.beginPath();
    c.arc(vx + r.range(-32, 32), r.range(22, 75), r.range(4, 8), 0, Math.PI * 2);
    c.fill();
  }
}

const DRAW = [landscape, seascape, stillLife, portrait, cityView, flowers];

/** Paint brush strokes over the cell in its own colours, then a varnish tint and a dark vignette. */
function oil(c: Ctx, r: Rng, ox: number, oy: number): void {
  const img = c.getImageData(ox, oy, CELL, CELL);
  const d = img.data;
  for (let k = 0; k < 900; k++) {
    const x = r.int(0, CELL);
    const y = r.int(0, CELL);
    const i = (y * CELL + x) * 4;
    c.fillStyle = `rgba(${d[i]}, ${d[i + 1]}, ${d[i + 2]}, 0.55)`;
    c.save();
    c.translate(ox + x, oy + y);
    c.rotate(r.range(-0.6, 0.6));
    c.fillRect(-r.range(1.5, 3.5), -0.8, r.range(3, 7), 1.6);
    c.restore();
  }
  c.fillStyle = 'rgba(150, 110, 40, 0.16)';
  c.fillRect(ox, oy, CELL, CELL);
  const v = c.createRadialGradient(
    ox + CELL / 2,
    oy + CELL / 2,
    CELL * 0.3,
    ox + CELL / 2,
    oy + CELL / 2,
    CELL * 0.75,
  );
  v.addColorStop(0, 'rgba(0, 0, 0, 0)');
  v.addColorStop(1, 'rgba(20, 10, 0, 0.45)');
  c.fillStyle = v;
  c.fillRect(ox, oy, CELL, CELL);
}

/** The genre of painting i of the library. */
export const genreOf = (i: number) => GENRES[i % GENRES.length]!;

/** Draw the whole library into a canvas (ATLAS·CELL square); the same every time (seeded). */
export function paintLibrary(canvas: HTMLCanvasElement | OffscreenCanvas): void {
  canvas.width = canvas.height = ATLAS * CELL;
  const c = canvas.getContext('2d') as Ctx;
  for (let i = 0; i < PAINTINGS; i++) {
    const ox = (i % ATLAS) * CELL;
    const oy = Math.floor(i / ATLAS) * CELL;
    const r = new Rng(0x5eed + i * 7919);
    c.save();
    c.beginPath();
    c.rect(ox, oy, CELL, CELL);
    c.clip();
    c.translate(ox, oy);
    DRAW[i % DRAW.length]!(c, r);
    c.restore();
    c.save();
    c.beginPath();
    c.rect(ox, oy, CELL, CELL);
    c.clip();
    oil(c, r, ox, oy);
    c.restore();
  }
}
