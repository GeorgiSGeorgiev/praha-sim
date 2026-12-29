// The boards at the enclosures and over the entrances: one picture holds all their writing.
import * as THREE from 'three';
import type { GroundAt } from './barriers';
import { MAT, type Solid, type V3 } from './build';
import type { ZooFile } from './data';
import { uZooIn, ZOO_FAR } from './look';
import { FADE_NOISE_GLSL } from '../fade';

const [COLS, W, H] = [6, 340, 176];
const SIGN_W = 0.92;
const SIGN_H = SIGN_W * (H / W);

interface Board {
  /** Middle of the writing, the direction it faces (rad, x to z), its size (m), tilt back (rad). */
  at: V3;
  face: number;
  w: number;
  h: number;
  tilt: number;
  cell: number;
}

export class Signs {
  readonly mesh: THREE.Mesh;
  private readonly texture: THREE.CanvasTexture;
  private readonly rows: number;
  /** Where each enclosure's board stands: x, z and the way it faces. */
  readonly posts: ([number, number, number] | null)[];

  constructor(private readonly zoo: ZooFile) {
    const n = zoo.enclosures.length + 1;
    this.rows = Math.ceil(n / COLS);
    const canvas = document.createElement('canvas');
    canvas.width = COLS * W;
    canvas.height = this.rows * H;
    const c = canvas.getContext('2d')!;
    const text = (s: string, x: number, y: number, size: number, style: string, most: number): number => {
      c.font = `${style} ${size}px "Segoe UI", system-ui, sans-serif`;
      while (size > 9 && c.measureText(s).width > most)
        c.font = `${style} ${--size}px "Segoe UI", system-ui, sans-serif`;
      c.fillText(s, x, y);
      return size;
    };
    zoo.enclosures.forEach((e, i) => {
      const [x, y] = [(i % COLS) * W, Math.floor(i / COLS) * H];
      c.fillStyle = '#f1ead8';
      c.fillRect(x, y, W, H);
      c.fillStyle = '#2f5a3c';
      c.fillRect(x, y, W, 12);
      c.fillStyle = '#23231f';
      const names = e.animals.map((a) => zoo.species[a.s]!).slice(0, 3);
      if (!names.length) {
        text(e.cs, x + 14, y + 60, 26, '600', W - 28);
        c.fillStyle = '#5b584e';
        text(e.en, x + 14, y + 92, 18, '400', W - 28);
      }
      const each = names.length > 2 ? 50 : names.length > 1 ? 72 : 110;
      names.forEach((s, k) => {
        const top = y + 22 + k * each;
        c.fillStyle = '#23231f';
        const size = text(
          s.cs,
          x + 14,
          top + (names.length > 1 ? 24 : 40),
          names.length > 1 ? 24 : 32,
          '600',
          W - 28,
        );
        c.fillStyle = '#5b584e';
        text(`${s.en} · ${s.la}`, x + 14, top + (names.length > 1 ? 26 : 46) + size * 0.7, names.length > 1 ? 14 : 18, 'italic 400', W - 28); // prettier-ignore
      });
      if (names.length === 1) {
        c.fillStyle = '#6d6a5e';
        text(e.cs, x + 14, y + H - 16, 15, '400', W - 28);
      }
    });
    const [x, y] = [((n - 1) % COLS) * W, Math.floor((n - 1) / COLS) * H];
    c.fillStyle = '#2f5a3c';
    c.fillRect(x, y, W, H);
    c.fillStyle = '#f4eedc';
    c.textAlign = 'center';
    text('ZOO PRAHA', x + W / 2, y + H / 2 + 20, 56, '700', W - 40);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    const m = new THREE.MeshLambertMaterial({ map: this.texture });
    m.onBeforeCompile = (s) => {
      s.uniforms.uZooIn = uZooIn;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vZp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvZp = transformed;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vZp;\nuniform float uZooIn;')
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>\nfloat zf = uZooIn * (1.0 - smoothstep(${(ZOO_FAR[0] / 3).toFixed(1)}, ${(ZOO_FAR[1] / 3).toFixed(1)}, distance(vZp, cameraPosition)));\nif (zf < 0.999 && ${FADE_NOISE_GLSL} >= zf) discard;`,
        );
    };
    m.customProgramCacheKey = () => 'zoo-signs-v1';
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
    this.mesh.name = 'zoo-signs';
    this.mesh.visible = false;
    this.posts = zoo.enclosures.map((e) => {
      const l = e.look[Math.floor(e.look.length * 0.3)];
      if (!l) return null;
      // beside the place where one stands, close to the barrier
      return [l[0] + 0.42 * Math.cos(l[2]), l[1] + 0.42 * Math.sin(l[2]), l[2] + Math.PI];
    });
  }

  /** The posts and backs of all boards, into the still mesh `S`; `only`: this enclosure. */
  stand(S: Solid, i: number, ground: GroundAt): void {
    const p = this.posts[i];
    if (!p) return;
    const y = ground(p[0], p[1]);
    const [c, s] = [-Math.sin(p[2]), Math.cos(p[2])];
    S.paint(0x5d4a35, MAT.wood);
    for (const t of [-0.36, 0.36])
      S.pole([p[0] + c * t, y - 0.3, p[1] + s * t], [p[0] + c * t, y + 0.98, p[1] + s * t], 0.035, 0.035, 5);
  }

  /** Writes all boards where the ground is now. */
  lay(ground: GroundAt, arches: readonly { x: number; z: number; face: number; y: number }[]): boolean {
    const list: Board[] = [];
    this.posts.forEach((p, i) => {
      if (!p) return;
      const y = ground(p[0], p[1]);
      list.push({ at: [p[0], y + 1.06, p[1]], face: p[2], w: SIGN_W, h: SIGN_H, tilt: 0.7, cell: i });
    });
    for (const a of arches)
      for (const turn of [0, Math.PI])
        list.push({ at: [a.x, a.y, a.z], face: a.face + turn, w: 5.2, h: 1.5, tilt: 0, cell: this.zoo.enclosures.length }); // prettier-ignore
    if (list.some((b) => Number.isNaN(b.at[1]))) return false;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    for (const b of list) {
      const [fx, fz] = [Math.cos(b.face), Math.sin(b.face)];
      // to the right as the reader sees it
      const [rx, rz] = [fz, -fx];
      const [ct, st] = [Math.cos(b.tilt), Math.sin(b.tilt)];
      const n = [fx * ct, st, fz * ct];
      const u = [-fx * st, ct, -fz * st];
      const lift = b.tilt ? 0 : 0.09;
      const at = (h: number, v: number): number[] => [
        b.at[0] + rx * h * b.w + u[0]! * v * b.h + n[0]! * lift,
        b.at[1] + u[1]! * v * b.h + n[1]! * lift,
        b.at[2] + rz * h * b.w + u[2]! * v * b.h + n[2]! * lift,
      ];
      const [u0, v1] = [(b.cell % COLS) / COLS, 1 - Math.floor(b.cell / COLS) / this.rows];
      const [u1, v0] = [u0 + 1 / COLS, v1 - 1 / this.rows];
      const q = [at(-0.5, -0.5), at(0.5, -0.5), at(0.5, 0.5), at(-0.5, 0.5)];
      const t = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]; // prettier-ignore
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...q[k]!);
        nor.push(...n);
        uv.push(...t[k]!);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.mesh.visible = true;
    return true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
