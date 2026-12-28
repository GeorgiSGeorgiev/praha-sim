// The printed and lit faces of the film sets: every picture is painted once onto one sheet (posters.ts, boards.ts); a
// face is a quad on its piece that shows its part of it. By night the lit ones shine by themselves. One draw.
import * as THREE from 'three';
import { BOARDS } from './boards';
import type { Art } from './poster-art';
import { POSTERS } from './posters';

const SHEET = 2048;
const GAP = 8;
const MOST = 220;

interface Face {
  /** Which picture; null: one of the posters, not the same as next to it. */
  art: string | null;
  /** Its middle on the piece (x: the way it looks), size (m), turned round by (rad), how it shines by day and night. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  turn?: number;
  day: number;
  night: number;
  /** Pictures a frame shows first (then all the others in turn). */
  first?: string;
}

/** On both sides of one board. */
const both = (f: Face): Face[] => [f, { ...f, x: -f.x, turn: Math.PI }];

/** What is written on which piece. */
export const FACES: Record<string, Face[]> = {
  noentry: both({ art: 'noentry', x: 0.05, y: 0.62, z: 0, w: 0.8, h: 0.45, day: 0.1, night: 0.3 }),
  swanscreen: [{ art: 'swanlake', x: 0.085, y: 1.5, z: 0, w: 9.68, h: 2.68, day: 0.55, night: 0.95 }],
  postercase: [
    { art: null, first: 'swan', x: 0.105, y: 1.55, z: 0, w: 1.0, h: 1.86, day: 0.35, night: 0.85 },
  ],
  bodybanner: [{ art: 'heart', x: 0.05, y: 6.42, z: 0, w: 4.3, h: 12.1, day: 0.1, night: 0.45 }],
  tallbanner: [{ art: 'bodies', x: 0.035, y: 4.6, z: 0, w: 1.6, h: 8.6, day: 0.1, night: 0.45 }],
  longbanner: [{ art: 'longbody', x: 0.035, y: 1.55, z: 0, w: 8.4, h: 1.28, day: 0.1, night: 0.45 }],
  crossign: [{ art: 'bahnhof', x: 0.085, y: 1.91, z: 0, w: 1.5, h: 0.38, day: 0.1, night: 0.2 }],
  strassenschild: [{ art: 'strasse', x: 0.045, y: 2.975, z: 0, w: 2.7, h: 0.45, day: 0.1, night: 0.2 }],
  brassplate: [{ art: 'konsulat', x: 0.055, y: 1.65, z: 0, w: 0.68, h: 0.6, day: 0.1, night: 0.2 }],
  signlong: [{ art: 'noodles', x: 0.165, y: 0.575, z: 0, w: 5.75, h: 1.15, day: 0.6, night: 1.25 }],
  signtall: [{ art: 'hotel', x: 0.165, y: 2.8, z: 0, w: 1.0, h: 5.4, day: 0.6, night: 1.25 }],
  signgear: [{ art: 'repairs', x: 0.165, y: 0.8, z: -0.72, w: 1.84, h: 1.3, day: 0.6, night: 1.25 }],
  skyscreen: [{ art: 'skyline', x: 0.26, y: 2.7, z: 0, w: 7.0, h: 5.2, day: 0.6, night: 0.95 }],
  noodles: [
    { art: 'soup', x: 0.945, y: 3.575, z: 2.0, w: 1.6, h: 0.71, day: 0.6, night: 1.25 },
    { art: 'open', x: 0.945, y: 3.575, z: -2.0, w: 1.6, h: 0.71, day: 0.6, night: 1.25 },
  ],
  signrooms: [{ art: 'rooms', x: 0.165, y: 0.42, z: 0, w: 2.35, h: 0.78, day: 0.6, night: 1.25 }],
  nysign: [
    ...both({ art: 'west', x: 0.03, y: 3.32, z: 0.62, w: 1.02, h: 0.26, day: 0.1, night: 0.25 }),
    {
      art: 'avenue',
      x: 0.62,
      y: 3.62,
      z: -0.03,
      w: 1.02,
      h: 0.26,
      turn: -Math.PI / 2,
      day: 0.1,
      night: 0.25,
    },
    { art: 'avenue', x: 0.62, y: 3.62, z: 0.03, w: 1.02, h: 0.26, turn: Math.PI / 2, day: 0.1, night: 0.25 },
    { art: 'oneway', x: 0.06, y: 2.72, z: 0, w: 0.9, h: 0.3, day: 0.1, night: 0.25 },
    { art: 'noparking', x: 0.06, y: 2.28, z: 0, w: 0.34, h: 0.51, day: 0.1, night: 0.25 },
  ],
  newsbox: [{ art: 'news', x: 0.235, y: 1.0, z: 0, w: 0.42, h: 0.15, day: 0.1, night: 0.2 }],
  yellowcab: [
    { art: 'nyplate', x: 2.7, y: 0.45, z: 0, w: 0.31, h: 0.16, day: 0.1, night: 0.25 },
    { art: 'nyplate', x: -2.7, y: 0.6, z: 0, w: 0.31, h: 0.16, turn: Math.PI, day: 0.1, night: 0.4 },
    { art: 'taxi', x: -0.09, y: 1.545, z: 0, w: 0.5, h: 0.15, day: 0.3, night: 1.1 },
    { art: 'taxi', x: -0.43, y: 1.545, z: 0, w: 0.5, h: 0.15, turn: Math.PI, day: 0.3, night: 1.1 },
  ],
};

const FRAMES = Object.keys(POSTERS);

/** Where each picture lies: in rows, the tall ones first. */
export function sheet(): { at: { id: string; a: Art; x: number; y: number }[]; high: number } {
  const all = Object.entries({ ...POSTERS, ...BOARDS }).sort((a, b) => b[1].h - a[1].h);
  let [x, y, row] = [GAP, GAP, 0];
  const at = all.map(([id, a]) => {
    if (x + a.w + GAP > SHEET) [x, y, row] = [GAP, y + row + GAP * 2, 0];
    const q = { id, a, x, y };
    x += a.w + GAP * 2;
    row = Math.max(row, a.h);
    return q;
  });
  return { at, high: y + row + GAP };
}

export class Signs {
  readonly mesh: THREE.InstancedMesh;
  private readonly cells = new Map<string, [number, number, number, number]>();
  private readonly cell: THREE.InstancedBufferAttribute;
  private readonly shine: THREE.InstancedBufferAttribute;
  private readonly tex: THREE.CanvasTexture;
  private readonly m = new THREE.Matrix4();
  private readonly size = new THREE.Vector3();
  private frames = 0;

  constructor(scene: THREE.Scene) {
    this.tex = this.paint();
    const g = new THREE.PlaneGeometry(1, 1);
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    this.shine = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    g.setAttribute('aCell', this.cell);
    g.setAttribute('aShine', this.shine);
    const m = new THREE.MeshLambertMaterial({ map: this.tex, emissive: 0xffffff, emissiveMap: this.tex });
    m.onBeforeCompile = (s): void => {
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 aCell;\nattribute float aShine;\nvarying float vShine;',
        )
        .replace(
          '#include <uv_vertex>',
          '#include <uv_vertex>\nvMapUv = aCell.xy + uv * aCell.zw;\nvEmissiveMapUv = vMapUv;\nvShine = aShine;',
        );
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShine;')
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vShine;',
        );
    };
    this.mesh = new THREE.InstancedMesh(g, m, MOST);
    this.mesh.name = 'street-signs';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** All pictures on one sheet, as high as it takes. */
  private paint(): THREE.CanvasTexture {
    const { at, high } = sheet();
    const c = document.createElement('canvas');
    c.width = SHEET;
    c.height = high;
    const g = c.getContext('2d')!;
    for (const { id, a, x, y } of at) {
      g.save();
      g.translate(x, y);
      g.beginPath();
      g.rect(0, 0, a.w, a.h);
      g.clip();
      a.draw(g, a.w, a.h);
      g.restore();
      this.cells.set(id, [(x + 1) / SHEET, 1 - (y + a.h - 1) / high, (a.w - 2) / SHEET, (a.h - 2) / high]);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  begin(): void {
    this.mesh.count = 0;
    this.frames = 0;
  }

  /** The faces of piece `what` that was put at (x, y, z) looking along h. */
  on(what: string, x: number, y: number, z: number, h: number, hi: number, night: number, size = 1): void {
    const faces = FACES[what];
    // (a plate cannot be drawn half: it comes when its piece is there)
    if (!faces || hi < 0.6) return;
    const [c, s] = [Math.cos(h), Math.sin(h)];
    for (const f of faces) {
      const k = this.mesh.count;
      if (k >= MOST) return;
      const art =
        f.art ??
        (this.frames++ === 0 && f.first ? f.first : FRAMES[((this.frames - 1) * 5) % FRAMES.length]!);
      const cell = this.cells.get(art)!;
      // (the plane looks along +z, a piece along +x)
      this.m.makeRotationY(Math.PI / 2 - h - (f.turn ?? 0));
      this.m.scale(this.size.set(f.w * size, f.h * size, 1));
      this.m.setPosition(x + (c * f.x - s * f.z) * size, y + f.y * size, z + (s * f.x + c * f.z) * size);
      this.mesh.setMatrixAt(k, this.m);
      this.cell.setXYZW(k, ...cell);
      this.shine.setX(k, f.day + (f.night - f.day) * night);
      this.mesh.count++;
    }
  }

  commit(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = this.cell.needsUpdate = this.shine.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}
