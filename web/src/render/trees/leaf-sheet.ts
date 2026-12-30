// The pictures on the leaf cards, drawn here once at the start: sprays of leaves on their twigs, one layer per
// sprite. Red: leaf, green: twig, blue: light and shade on the leaf, alpha: the leaf's place in the order in which
// leaves open and fall. A spray grows from the middle of the lower edge.
import * as THREE from 'three';
import { hash } from '../fx/crowd-util';
import { SPRITES, type Sprite } from './kinds';

export const LEAF_PX = 256;
type Ctx = CanvasRenderingContext2D;

const blade = (c: Ctx, l: number, w: number): void => {
  c.moveTo(0, 0);
  c.quadraticCurveTo(w, -l * 0.35, 0, -l);
  c.quadraticCurveTo(-w, -l * 0.35, 0, 0);
};

/** One leaf with its foot in the origin, growing upwards, `l` long. */
const LEAF: Record<Sprite, (c: Ctx, l: number) => void> = {
  round: (c, l) => blade(c, l, l * 0.78),
  fine: (c, l) => blade(c, l, l * 0.62),
  lobed: (c, l) => {
    c.moveTo(0, 0);
    for (const s of [1, -1])
      for (let i = 0; i <= 8; i++) {
        const t = s > 0 ? i / 8 : 1 - i / 8;
        const w = l * (0.14 + 0.24 * Math.sin(Math.PI * Math.min(1, t * 1.05))) * (i % 2 ? 1.25 : 0.72);
        c.lineTo(s * w, -l * (0.06 + 0.94 * t));
      }
  },
  palmate: (c, l) => {
    for (let i = 0; i < 11; i++) {
      const a = ((i - 5) / 5) * 2.25;
      const r = l * (i % 2 ? 0.9 - 0.07 * Math.abs(i - 5) : 0.42);
      c.lineTo(Math.sin(a) * r, -l * 0.25 - Math.cos(a) * r * 0.78);
    }
  },
  fingered: (c, l) => {
    for (let i = -3; i <= 3; i++) {
      c.save();
      c.rotate(i * 0.42);
      blade(c, l * (1 - 0.1 * Math.abs(i)), l * 0.26);
      c.restore();
    }
  },
  feather: (c, l) => {
    for (let i = 0; i < 6; i++)
      for (const s of [1, -1]) {
        c.save();
        c.translate(0, -l * (0.12 + 0.14 * i));
        c.rotate(s * 1.05);
        blade(c, l * 0.34, l * 0.13);
        c.restore();
      }
  },
  strand: (c, l) => blade(c, l, l * 0.2),
  spray: (c, l) => {
    for (let i = 0; i < 12; i++)
      for (const s of [1, -1]) {
        c.save();
        c.translate(0, -l * (i / 12));
        c.rotate(s * 0.95);
        c.rect(-l * 0.028, -l * 0.3, l * 0.056, l * 0.3);
        c.restore();
      }
  },
  tuft: (c, l) => {
    for (let i = -8; i <= 8; i++) {
      c.save();
      c.rotate(i * 0.2);
      c.rect(-l * 0.018, -l * (1 - 0.03 * Math.abs(i)), l * 0.036, l * (1 - 0.03 * Math.abs(i)));
      c.restore();
    }
  },
  plume: (c, l) => {
    for (let i = 0; i < 11; i++)
      for (const s of [1, -1]) {
        c.save();
        c.translate(0, -l * (i / 11));
        c.rotate(s * 1.25);
        blade(c, l * 0.34 * (1 - i / 16), l * 0.05);
        c.restore();
      }
  },
};

/** Twigs of a spray: how many side twigs, how long a leaf is, leaves per twig (shares of the picture). */
const SPRAY: Record<Sprite, { twigs: number; leaf: number; per: number; spread: number }> = {
  round: { twigs: 11, leaf: 0.17, per: 7, spread: 1 },
  lobed: { twigs: 10, leaf: 0.21, per: 6, spread: 1 },
  palmate: { twigs: 9, leaf: 0.21, per: 5, spread: 1 },
  fingered: { twigs: 7, leaf: 0.27, per: 4, spread: 1 },
  feather: { twigs: 9, leaf: 0.3, per: 4, spread: 1 },
  fine: { twigs: 13, leaf: 0.115, per: 10, spread: 1 },
  strand: { twigs: 9, leaf: 0.11, per: 26, spread: 0 },
  spray: { twigs: 11, leaf: 0.27, per: 4, spread: 0.85 },
  tuft: { twigs: 9, leaf: 0.27, per: 3, spread: 1 },
  plume: { twigs: 12, leaf: 0.27, per: 4, spread: 0.8 },
};

interface Twig {
  p: [number, number, number, number]; // from, to (shares of the picture, y up)
  w: number;
}

/** The twigs of a sprite: a stem and side twigs, or a curtain of strands. */
export function twigsOf(s: Sprite): Twig[] {
  const { twigs, spread } = SPRAY[s];
  const seed = SPRITES.indexOf(s) + 1;
  const out: Twig[] = [];
  if (s === 'strand') {
    for (let i = 0; i < twigs; i++) {
      const x = 0.08 + (0.84 * (i + 0.5)) / twigs;
      out.push({ p: [x, 0, x + 0.07 * (hash(i, seed) - 0.5), 0.68 + 0.3 * hash(i, seed + 1)], w: 0.007 });
    }
    return out;
  }
  out.push({ p: [0.5, 0, 0.5 + 0.06 * (hash(1, seed) - 0.5), 0.84], w: 0.018 });
  for (let i = 0; i < twigs; i++) {
    const y = 0.04 + (0.7 * i) / twigs;
    const a = (i % 2 ? 1 : -1) * (0.5 + 0.55 * hash(i, seed + 2)) * spread;
    const l = 0.46 * (1 - 0.35 * (i / twigs)) * (0.75 + 0.35 * hash(i, seed + 3));
    out.push({ p: [0.5, y, 0.5 + Math.sin(a) * l, Math.min(0.93, y + Math.cos(a) * l)], w: 0.009 });
  }
  return out;
}

/** Room left round the twigs: from afar the small copies of the picture spread them a little. */
const BOX_ROOM = 0.035;

/** The part of the picture its bare twigs fill: from, to (x), from, to (y). The rest of the card is empty in winter. */
export function twigBox(s: Sprite): [number, number, number, number] {
  let [x0, x1, y1] = [1, 0, 0];
  for (const { p, w } of twigsOf(s))
    for (let i = 0; i <= 16; i++) {
      // (the curve of `draw`)
      const t = i / 16;
      const x = p[0] + (p[2] - p[0]) * t * t;
      const y = p[1] + (p[3] - p[1]) * t;
      x0 = Math.min(x0, x - w);
      x1 = Math.max(x1, x + w);
      y1 = Math.max(y1, y + w);
    }
  // (they grow from the lower edge)
  return [Math.max(0, x0 - BOX_ROOM), Math.min(1, x1 + BOX_ROOM), 0, Math.min(1, y1 + BOX_ROOM)];
}

function draw(s: Sprite, leaves: Ctx, wood: Ctx): void {
  const n = LEAF_PX;
  const { leaf, per } = SPRAY[s];
  const seed = SPRITES.indexOf(s) * 101;
  wood.lineCap = 'round';
  const twigs = twigsOf(s);
  for (const { p, w } of twigs) {
    wood.lineWidth = w * n;
    wood.beginPath();
    wood.moveTo(p[0] * n, n - p[1] * n);
    wood.quadraticCurveTo(p[0] * n, n - (p[1] + p[3]) * 0.5 * n, p[2] * n, n - p[3] * n);
    wood.stroke();
  }
  // the leaves at the back first, darker; those in front catch the light
  const total = twigs.length * per;
  for (let q = 0; q < total; q++) {
    const i = (q * 7919) % total;
    const { p } = twigs[Math.floor(i / per)]!;
    const h = (k: number): number => hash(i + seed, k);
    const t = s === 'strand' ? (i % per) / per : 0.3 + (0.72 * (i % per)) / Math.max(1, per - 1);
    const x = p[0] + (p[2] - p[0]) * t;
    const y = p[1] + (p[3] - p[1]) * t;
    const l = leaf * (0.75 + 0.45 * h(1)) * n;
    const turn = s === 'strand' ? (i % 2 ? 2.5 : -2.5) * 0.25 : Math.atan2(p[2] - p[0], p[3] - p[1]) + (h(2) - 0.5) * 1.9; // prettier-ignore
    leaves.save();
    leaves.translate(Math.min(0.92, Math.max(0.08, x)) * n, n - Math.min(0.92, y) * n);
    leaves.rotate(turn);
    leaves.fillStyle = `rgb(${Math.round(120 + 100 * (q / total) + 34 * h(3))}, ${Math.round(8 + 235 * h(4))}, 0)`;
    leaves.beginPath();
    LEAF[s](leaves, l);
    leaves.fill();
    leaves.restore();
  }
}

/** All sprites, one layer each. */
export function leafSheet(): THREE.DataArrayTexture {
  const n = LEAF_PX;
  const data = new Uint8Array(n * n * 4 * SPRITES.length);
  const pad = (): Ctx => {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    return c.getContext('2d', { willReadFrequently: true })!;
  };
  const [a, b] = [pad(), pad()];
  SPRITES.forEach((s, layer) => {
    a.clearRect(0, 0, n, n);
    b.clearRect(0, 0, n, n);
    draw(s, a, b);
    const l = a.getImageData(0, 0, n, n).data;
    const w = b.getImageData(0, 0, n, n).data;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = (y * n + x) * 4;
        // the picture's lower edge comes first in a texture; nothing touches the edges (no seams from mipmaps)
        const o = (layer * n * n + (n - 1 - y) * n + x) * 4;
        const rim = x < 2 || x > n - 3 || y < 2;
        const leaf = rim ? 0 : l[i + 3]!;
        data[o] = leaf;
        data[o + 1] = rim ? 0 : w[i + 3]!;
        data[o + 2] = leaf > 8 ? l[i]! : 170;
        data[o + 3] = leaf > 8 ? l[i + 1]! : 128;
      }
  });
  const t = new THREE.DataArrayTexture(data, n, n, SPRITES.length);
  t.format = THREE.RGBAFormat;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
