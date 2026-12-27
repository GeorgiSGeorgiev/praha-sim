// The evening's ballet on the screen of the New Stage and on its poster: a dancer on the toes in a white and turquoise
// tutu with feathers, in a beam of light over a dark blue lake. Our own drawing, of nobody in particular.
type G = CanvasRenderingContext2D;

/** A limb: thick at the start, thinner at the end, through one bend. */
function limb(
  g: G,
  a: readonly [number, number],
  c: readonly [number, number],
  b: readonly [number, number],
  w0: number,
  w1: number,
): void {
  const n = 14;
  const at = (u: number): [number, number] => [
    (1 - u) ** 2 * a[0] + 2 * u * (1 - u) * c[0] + u * u * b[0],
    (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * c[1] + u * u * b[1],
  ];
  const [l, r]: [number, number][][] = [[], []];
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const [x, y] = at(u);
    const [p, q] = [at(Math.max(0, u - 0.02)), at(Math.min(1, u + 0.02))];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    // (fuller in the first third: thigh, calf, upper arm)
    const w = (w0 + (w1 - w0) * u) * (1 + 0.16 * Math.sin(Math.min(1, u * 1.7) * Math.PI));
    const [nx, ny] = [((q[1] - p[1]) / d) * w, (-(q[0] - p[0]) / d) * w];
    l!.push([x + nx, y + ny]);
    r!.push([x - nx, y - ny]);
  }
  g.beginPath();
  [...l!, ...r!.reverse()].forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}

/** One feather from (x, y) outwards along `way`, `long`. */
function feather(g: G, x: number, y: number, way: number, long: number, wide: number): void {
  const [c, s] = [Math.cos(way), Math.sin(way)];
  const P = (u: number, v: number): [number, number] => [x + c * u * long - s * v * wide, y + s * u * long + c * v * wide]; // prettier-ignore
  g.beginPath();
  g.moveTo(...P(0, 0));
  g.quadraticCurveTo(...P(0.5, -1), ...P(1, 0));
  g.quadraticCurveTo(...P(0.5, 1), ...P(0, 0));
  g.fill();
}

/** Her toe stands at (x, y); she is `h` px tall from the toe to the crown of her head. Arabesque: one leg out behind. */
export function ballerina(g: G, x: number, y: number, h: number): void {
  const P = (u: number, v: number): [number, number] => [x + u * h, y - v * h];
  const skin = (dark = 0): string => ['#f4d3c0', '#dfb39c'][dark]!;
  const satin = '#f3b9b6';
  g.save();
  g.lineCap = g.lineJoin = 'round';
  // the far arm, behind the body
  g.fillStyle = skin(1);
  limb(g, P(0.075, 0.79), P(0.2, 0.86), P(0.36, 0.93), h * 0.018, h * 0.009);
  // the leg behind: hip, knee a little bent up, pointed foot
  g.fillStyle = skin(1);
  limb(g, P(-0.01, 0.53), P(-0.2, 0.55), P(-0.42, 0.68), h * 0.042, h * 0.017);
  g.fillStyle = satin;
  limb(g, P(-0.405, 0.672), P(-0.46, 0.705), P(-0.525, 0.755), h * 0.018, h * 0.005);
  // the leg she stands on, right up on the toes
  g.fillStyle = skin();
  limb(g, P(0.012, 0.53), P(0.024, 0.3), P(0.004, 0.08), h * 0.044, h * 0.0165);
  g.fillStyle = satin;
  limb(g, P(0.004, 0.092), P(0.016, 0.045), P(0, 0), h * 0.0175, h * 0.0085);
  g.strokeStyle = satin;
  g.lineWidth = h * 0.006;
  g.beginPath();
  g.moveTo(...P(-0.012, 0.09));
  g.lineTo(...P(0.022, 0.125));
  g.moveTo(...P(0.022, 0.09));
  g.lineTo(...P(-0.01, 0.128));
  g.stroke();
  // the tutu: a flat dish of many layers, tipped up behind, feathers round its rim
  const [cx, cy] = P(0.0, 0.575);
  g.save();
  g.translate(cx, cy);
  g.rotate(0.2);
  const [rx, ry] = [h * 0.27, h * 0.062];
  for (let k = 7; k >= 0; k--) {
    const t = k / 7;
    g.fillStyle = `rgba(${Math.round(150 + 95 * (1 - t))},${Math.round(214 + 34 * (1 - t))},${Math.round(222 + 28 * (1 - t))},${0.5 + 0.35 * (1 - t)})`;
    for (let q = 0; q < 34; q++) {
      const a = (q / 34) * Math.PI * 2 + k * 0.09;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      feather(g, c * rx * 0.45, s * ry * 0.45 + t * h * 0.022, Math.atan2(s * ry * 1.6, c * rx), Math.hypot(c * rx, s * ry) * (0.6 + 0.05 * (q % 3)) + h * 0.02, h * 0.017); // prettier-ignore
    }
  }
  const dish = g.createRadialGradient(0, -ry * 0.2, 0, 0, 0, rx);
  dish.addColorStop(0, 'rgba(255,255,255,0.95)');
  dish.addColorStop(0.55, 'rgba(226,248,248,0.75)');
  dish.addColorStop(1, 'rgba(160,224,228,0)');
  g.fillStyle = dish;
  g.scale(1, ry / rx);
  g.beginPath();
  g.arc(0, -ry * 0.3, rx, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // the bodice: narrow at the waist, a line of light down its side
  const cloth = g.createLinearGradient(...P(-0.05, 0.7), ...P(0.12, 0.7));
  cloth.addColorStop(0, '#9fd8dc');
  cloth.addColorStop(0.55, '#f4fdfd');
  cloth.addColorStop(1, '#bfe8ea');
  g.fillStyle = cloth;
  g.beginPath();
  g.moveTo(...P(-0.034, 0.585));
  g.quadraticCurveTo(...P(-0.026, 0.66), ...P(-0.012, 0.735));
  g.quadraticCurveTo(...P(0.024, 0.75), ...P(0.052, 0.735));
  g.quadraticCurveTo(...P(0.098, 0.752), ...P(0.104, 0.728));
  g.quadraticCurveTo(...P(0.09, 0.65), ...P(0.052, 0.585));
  g.closePath();
  g.fill();
  // shoulders, neck
  g.fillStyle = skin();
  g.beginPath();
  g.moveTo(...P(-0.012, 0.735));
  g.quadraticCurveTo(...P(-0.01, 0.795), ...P(0.03, 0.805));
  g.lineTo(...P(0.045, 0.872));
  g.lineTo(...P(0.082, 0.872));
  g.quadraticCurveTo(...P(0.078, 0.815), ...P(0.104, 0.79));
  g.lineTo(...P(0.104, 0.728));
  g.quadraticCurveTo(...P(0.06, 0.752), ...P(-0.012, 0.735));
  g.fill();
  // the near arm, back and low, the wrist soft
  limb(g, P(0.0, 0.785), P(-0.16, 0.75), P(-0.3, 0.835), h * 0.0185, h * 0.009);
  limb(g, P(-0.297, 0.833), P(-0.325, 0.85), P(-0.362, 0.846), h * 0.009, h * 0.003);
  limb(g, P(0.357, 0.928), P(0.385, 0.945), P(0.42, 0.938), h * 0.009, h * 0.003);
  // the head in profile, the hair drawn back to a knot, feathers at the temple
  g.fillStyle = '#2a1b18';
  g.beginPath();
  g.ellipse(...P(0.064, 0.925), h * 0.044, h * 0.047, 0.2, 0, Math.PI * 2);
  g.ellipse(...P(0.008, 0.925), h * 0.021, h * 0.021, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = skin();
  g.beginPath();
  g.moveTo(...P(0.052, 0.95));
  g.quadraticCurveTo(...P(0.1, 0.975), ...P(0.111, 0.935));
  g.lineTo(...P(0.123, 0.915));
  g.lineTo(...P(0.11, 0.908));
  g.quadraticCurveTo(...P(0.115, 0.882), ...P(0.09, 0.87));
  g.quadraticCurveTo(...P(0.058, 0.876), ...P(0.05, 0.91));
  g.closePath();
  g.fill();
  g.strokeStyle = '#4a2a26';
  g.lineWidth = Math.max(1, h * 0.0045);
  g.beginPath();
  g.moveTo(...P(0.09, 0.927));
  g.lineTo(...P(0.107, 0.926));
  g.stroke();
  g.fillStyle = '#f6ffff';
  for (let k = 0; k < 6; k++) feather(g, ...P(0.066, 0.945), Math.PI - 0.55 + k * 0.24, h * (0.075 - 0.004 * k), h * 0.011); // prettier-ignore
  g.restore();
}

/** The stage: night-blue air, a beam from above, a moon in the water, feathers that drift. */
export function lake(g: G, x: number, y: number, w: number, h: number, bx: number): void {
  const sky = g.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, '#061233');
  sky.addColorStop(0.62, '#0f3a86');
  sky.addColorStop(0.8, '#1b5cae');
  sky.addColorStop(0.805, '#0b2f6c');
  sky.addColorStop(1, '#04102c');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  const beam = g.createRadialGradient(bx, y + h * 0.45, 0, bx, y + h * 0.45, h * 0.95);
  beam.addColorStop(0, 'rgba(170,215,255,0.75)');
  beam.addColorStop(0.4, 'rgba(90,150,235,0.35)');
  beam.addColorStop(1, 'rgba(30,70,170,0)');
  g.fillStyle = beam;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(200,228,255,0.10)';
  g.beginPath();
  g.moveTo(bx - h * 0.1, y);
  g.lineTo(bx + h * 0.1, y);
  g.lineTo(bx + h * 0.5, y + h * 0.95);
  g.lineTo(bx - h * 0.5, y + h * 0.95);
  g.fill();
  // light on the water
  for (let k = 0; k < 26; k++) {
    const v = (k + 0.5) / 26;
    const half = h * (0.1 + 0.62 * v) * (0.55 + 0.45 * Math.abs(Math.sin(k * 5.1)));
    g.fillStyle = `rgba(190,225,255,${0.3 * (1 - v)})`;
    g.fillRect(
      bx - half + Math.sin(k * 3.3) * h * 0.06,
      y + h * (0.86 + 0.13 * v),
      half * 2,
      Math.max(1, h * 0.0045),
    );
  }
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (let k = 0; k < 16; k++) {
    const [u, v] = [Math.abs(Math.sin(k * 12.99) * 43.7) % 1, Math.abs(Math.sin(k * 78.2) * 12.5) % 1];
    feather(g, x + w * u, y + h * (0.06 + 0.72 * v), k * 1.3, h * (0.02 + 0.02 * (k % 3)), h * 0.005);
  }
}
