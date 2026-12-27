// The text on the plates of the stops near the camera: name and lines, drawn on one canvas with a cell for each
// plate. A cell is given to another stop only while the plate cannot be read, so no text changes in view.
import * as THREE from 'three';

export interface SignPlace {
  /** The middle of the plate, the direction it faces, and its size (m). */
  x: number;
  y: number;
  z: number;
  a: number;
  w: number;
  h: number;
  /** Half its thickness: the text is on both sides. */
  t: number;
  name: string;
  sub: string;
  colour: string;
}

const COLS = 4;
const ROWS = 8;
const CELLS = COLS * ROWS;
const CW = 256;
const CH = 128;
/** Read nearer than this (m), fading in over the last metres. */
const FAR_M = 90;
const EDGE_M = 25;

export class StopSigns {
  readonly mesh: THREE.Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private readonly pos = new Float32Array(CELLS * 8 * 3);
  private readonly alpha = new Float32Array(CELLS * 8);
  /** The sign in each cell, or -1. */
  private readonly held = new Int32Array(CELLS).fill(-1);
  private readonly cell: Int32Array;
  private readonly at = new THREE.Vector3(Infinity, 0, 0);

  constructor(private readonly list: SignPlace[]) {
    this.cell = new Int32Array(list.length).fill(-1);
    this.canvas.width = COLS * CW;
    this.canvas.height = ROWS * CH;
    this.g = this.canvas.getContext('2d')!;
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 4;
    const uv = new Float32Array(CELLS * 8 * 2);
    const index: number[] = [];
    const normal = new Float32Array(CELLS * 8 * 3);
    for (let c = 0; c < CELLS; c++) {
      const u = (c % COLS) / COLS;
      const v = 1 - (Math.floor(c / COLS) + 1) / ROWS;
      const corners = [u, v, u + 1 / COLS, v, u + 1 / COLS, v + 1 / ROWS, u, v + 1 / ROWS];
      uv.set(corners, c * 16);
      uv.set(corners, c * 16 + 8);
      for (const o of [c * 8, c * 8 + 4]) index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(index);
    const m = new THREE.MeshLambertMaterial({ map: this.map, transparent: true, depthWrite: false });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vSign;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSign = aAlpha;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vSign;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vSign;');
    };
    m.customProgramCacheKey = () => 'praha-stop-signs';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'stop-signs';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** The signs nearest to the camera get their text. */
  update(camera: THREE.Vector3): void {
    if (this.at.distanceToSquared(camera) < 0.04) return;
    this.at.copy(camera);
    let some = false;
    let drawn = false;
    // first those that cannot be read any more give their cell back
    for (let c = 0; c < CELLS; c++) {
      const i = this.held[c]!;
      if (i < 0) continue;
      const a = this.share(i, camera);
      if (a <= 0) {
        this.held[c] = -1;
        this.cell[i] = -1;
      } else some = true;
      this.alpha.fill(a, c * 8, c * 8 + 8);
    }
    for (let i = 0, c = 0; i < this.list.length; i++) {
      if (this.cell[i]! >= 0) continue;
      const a = this.share(i, camera);
      if (a <= 0) continue;
      while (c < CELLS && this.held[c]! >= 0) c++;
      if (c === CELLS) break; // (more stops than cells near: the rest keep a plain plate)
      this.held[c] = i;
      this.cell[i] = c;
      this.draw(c, this.list[i]!);
      this.alpha.fill(a, c * 8, c * 8 + 8);
      drawn = some = true;
    }
    this.mesh.visible = some;
    const g = this.mesh.geometry;
    (g.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    if (!drawn) return;
    this.map.needsUpdate = true;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
  }

  private share(i: number, p: THREE.Vector3): number {
    const s = this.list[i]!;
    const d = Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z);
    return Math.max(0, Math.min(1, (FAR_M - d) / EDGE_M));
  }

  private draw(c: number, s: SignPlace): void {
    const { g } = this;
    const [x, y] = [(c % COLS) * CW, Math.floor(c / COLS) * CH];
    g.save();
    g.beginPath();
    g.rect(x, y, CW, CH);
    g.clip();
    g.clearRect(x, y, CW, CH);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const text = (t: string, at: number, size: number, colour: string): void => {
      g.font = `600 ${size}px sans-serif`;
      const wide = g.measureText(t).width;
      if (wide > CW - 20) g.font = `600 ${Math.floor((size * (CW - 20)) / wide)}px sans-serif`;
      g.fillStyle = colour;
      g.fillText(t, x + CW / 2, y + at);
    };
    text(s.name, s.sub ? 42 : 64, 40, '#1c2024');
    if (s.sub) text(s.sub, 94, 34, s.colour);
    g.restore();
    // both faces: a quad each, read from in front of it
    const n = (this.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
    for (const f of [1, -1]) {
      const [nx, nz] = [Math.cos(s.a) * f, Math.sin(s.a) * f];
      // to the right, for who looks at this face
      const [rx, rz] = [nz, -nx];
      const [px, pz] = [s.x + nx * s.t, s.z + nz * s.t];
      const o = (c * 8 + (f > 0 ? 0 : 4)) * 3;
      const [w, h] = [s.w / 2, s.h / 2];
      [
        [-w, -h],
        [w, -h],
        [w, h],
        [-w, h],
      ].forEach(([u, v], k) => {
        this.pos.set([px + rx * u!, s.y + v!, pz + rz * u!], o + k * 3);
        n.set([nx, 0, nz], o + k * 3);
      });
    }
  }

  /** The signs with text now (tools). */
  get shown(): string[] {
    return [...this.held].filter((i) => i >= 0).map((i) => `${this.list[i]!.name} · ${this.list[i]!.sub}`);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.map.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
