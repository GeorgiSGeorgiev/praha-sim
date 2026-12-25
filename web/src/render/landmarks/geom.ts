// Low-poly geometry kit for the landmark models: flat-shaded surfaces of revolution over a regular
// polygon (prisms, pyramids, spires, domes, helmets), beams and flat panels, in a local frame
// (u across, v along the front, y up) placed at a part's centre and compass azimuth.
import * as THREE from 'three';
import { vivid } from '../light';
import { backdrops } from './detail-fade';

/** A part's local frame: centre in the scene, front direction (compass azimuth), right direction. */
export interface Frame {
  x: number;
  z: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
}

export function frame(x: number, z: number, azimuthDeg: number): Frame {
  const a = (azimuthDeg * Math.PI) / 180;
  // scene x = east, z = -north: compass bearing a points along (sin a, -cos a)
  return { x, z, fx: Math.sin(a), fz: -Math.cos(a), rx: Math.cos(a), rz: Math.sin(a) };
}

/** A frame shifted by (u, v) in its own axes. */
export function shifted(f: Frame, u: number, v: number): Frame {
  return { ...f, x: f.x + u * f.rx + v * f.fx, z: f.z + u * f.rz + v * f.fz };
}

export type Rgb = [number, number, number];

/** sRGB hex (#RRGGBB) to linear RGB. */
/** Landmark colours are picked per building; only a touch more colour than written. */
const LANDMARK_VIVID = 1.1;

export function rgb(hex: string | undefined, fallback: string): Rgb {
  const h = hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;
  const c = (i: number) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2);
  return vivid([c(1), c(3), c(5)], LANDMARK_VIVID);
}

export function shade(c: Rgb, k: number): Rgb {
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Profile point of a lathe: polygon scale s (1 = the full plan) at height y. */
export type Profile = [number, number][];

export class Geom {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private own: number[] = [];
  private mats: number[] = [];
  /** Landmark index stamped on every vertex (picking and the selection tint). */
  owner = 0;
  /** Surface pattern stamped on every vertex: 1 stone blocks, 2 bricks, 3 sgraffito on walls; + 4 tiles or slates on roofs. */
  mat = 0;
  /** Turns every flat piece round: set while painting a wall whose frame runs the other way (generators/wall.ts). */
  mirror = false;

  get triangles(): number {
    return this.pos.length / 9;
  }

  /** One flat-shaded triangle (counter-clockwise seen from outside). */
  tri(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, col: Rgb): void {
    if (this.mirror) [b, c] = [c, b];
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l;
    ny /= l;
    nz /= l;
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.nrm.push(nx, ny, nz);
      this.col.push(col[0], col[1], col[2]);
      this.own.push(this.owner);
      this.mats.push(this.mat);
    }
  }

  quad(
    a: THREE.Vector3Like,
    b: THREE.Vector3Like,
    c: THREE.Vector3Like,
    d: THREE.Vector3Like,
    col: Rgb,
  ): void {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }

  /**
   * Surface of revolution over a regular `sides`-gon whose flats span `w` × `d` (sides = 4: a
   * w × d rectangle). Each profile point scales the polygon by s at height y. Closes the top when
   * the last s > 0 and `cap` is set.
   */
  lathe(f: Frame, sides: number, w: number, d: number, prof: Profile, col: Rgb, cap = true, rot = 0): void {
    const mirror = this.mirror;
    this.mirror = false;
    const ring = (s: number, y: number) => {
      const out: THREE.Vector3Like[] = [];
      const k = 1 / Math.cos(Math.PI / sides);
      for (let i = 0; i < sides; i++) {
        const a = rot + (2 * Math.PI * i) / sides + Math.PI / sides;
        const u = Math.cos(a) * (w / 2) * k * s;
        const v = Math.sin(a) * (d / 2) * k * s;
        out.push({ x: f.x + u * f.rx + v * f.fx, y, z: f.z + u * f.rz + v * f.fz });
      }
      return out;
    };
    let prev = ring(prof[0]![0], prof[0]![1]);
    for (let j = 1; j < prof.length; j++) {
      const next = ring(prof[j]![0], prof[j]![1]);
      for (let i = 0; i < sides; i++) {
        const i1 = (i + 1) % sides;
        // the ring runs counter-clockwise seen from above, so (i, i1, up) winds outward
        if (prof[j]![0] <= 1e-6) this.tri(prev[i]!, prev[i1]!, next[i]!, col);
        else if (prof[j - 1]![0] <= 1e-6) this.tri(prev[i]!, next[i1]!, next[i]!, col);
        else this.quad(prev[i]!, prev[i1]!, next[i1]!, next[i]!, col);
      }
      prev = next;
    }
    const last = prof[prof.length - 1]!;
    if (cap && last[0] > 1e-6) {
      const c = { x: f.x, y: last[1], z: f.z };
      for (let i = 0; i < sides; i++) this.tri(c, prev[i]!, prev[(i + 1) % sides]!, col);
    }
    this.mirror = mirror;
  }

  /** Box of w × d (frame axes) from y0 to y1. */
  box(f: Frame, w: number, d: number, y0: number, y1: number, col: Rgb): void {
    this.lathe(
      f,
      4,
      w,
      d,
      [
        [1, y0],
        [1, y1],
      ],
      col,
    );
  }

  /** Square-section beam of thickness t between two points. */
  beam(a: THREE.Vector3Like, b: THREE.Vector3Like, t: number, col: Rgb): void {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) return;
    const mirror = this.mirror;
    this.mirror = false;
    const ax = dx / l;
    const ay = dy / l;
    const az = dz / l;
    // two unit vectors perpendicular to the axis
    let px = -az;
    let py = 0;
    let pz = ax;
    let pl = Math.hypot(px, pz);
    if (pl < 1e-3) {
      px = 1;
      py = 0;
      pz = 0;
      pl = 1;
    }
    px /= pl;
    pz /= pl;
    const qx = ay * pz - az * py;
    const qy = az * px - ax * pz;
    const qz = ax * py - ay * px;
    const h = t / 2;
    const corner = (p: THREE.Vector3Like, s: number, r: number) => ({
      x: p.x + h * (s * px + r * qx),
      y: p.y + h * (s * py + r * qy),
      z: p.z + h * (s * pz + r * qz),
    });
    const sq: [number, number][] = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ];
    for (let i = 0; i < 4; i++) {
      const [s0, r0] = sq[i]!;
      const [s1, r1] = sq[(i + 1) % 4]!;
      this.quad(corner(a, s0, r0), corner(a, s1, r1), corner(b, s1, r1), corner(b, s0, r0), col);
    }
    this.mirror = mirror;
  }

  /**
   * Flat panel on a vertical face: centre (u, v) in the frame, facing the frame direction given by
   * (nu, nv) (one of ±1, 0), width w along the face, from y0 to y1; `arch` raises the middle of
   * the top by that many metres (a pointed opening).
   */
  panel(
    f: Frame,
    u: number,
    v: number,
    nu: number,
    nv: number,
    w: number,
    y0: number,
    y1: number,
    col: Rgb,
    arch = 0,
  ): void {
    const mirror = this.mirror;
    this.mirror = false;
    // along-face direction: the normal turned 90° (left of the normal when seen from outside)
    const tu = nv;
    const tv = -nu;
    const p = (s: number, y: number) => {
      const uu = u + s * tu;
      const vv = v + s * tv;
      return { x: f.x + uu * f.rx + vv * f.fx, y, z: f.z + uu * f.rz + vv * f.fz };
    };
    const h = w / 2;
    const a = p(h, y0);
    const b = p(-h, y0);
    const c = p(-h, y1);
    const d = p(h, y1);
    this.quad(a, b, c, d, col);
    if (arch > 0) this.tri(d, c, p(0, y1 + arch), col);
    this.mirror = mirror;
  }

  /** Flat disc facing (nu, nv) at (u, v, y) — a clock dial. */
  disc(f: Frame, u: number, v: number, nu: number, nv: number, y: number, r: number, col: Rgb, n = 20): void {
    const tu = nv;
    const tv = -nu;
    const at = (s: number, t: number) => {
      const uu = u + s * tu;
      const vv = v + s * tv;
      return { x: f.x + uu * f.rx + vv * f.fx, y: y + t, z: f.z + uu * f.rz + vv * f.fz };
    };
    const c = at(0, 0);
    const mirror = this.mirror;
    this.mirror = false;
    for (let i = 0; i < n; i++) {
      const a0 = (2 * Math.PI * i) / n;
      const a1 = (2 * Math.PI * (i + 1)) / n;
      this.tri(c, at(r * Math.cos(a1), r * Math.sin(a1)), at(r * Math.cos(a0), r * Math.sin(a0)), col);
    }
    this.mirror = mirror;
  }

  /** `fades`: small pieces lose contrast with distance (detail-fade.ts). */
  build(fades = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aLandmark', new THREE.Float32BufferAttribute(this.own, 1));
    g.setAttribute('aMat', new THREE.Uint8BufferAttribute(this.mats, 1));
    if (fades) {
      const back = backdrops(this.pos, this.nrm, this.col, this.own);
      g.setAttribute('aBack', new THREE.Uint8BufferAttribute(back, 4, true));
    }
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
