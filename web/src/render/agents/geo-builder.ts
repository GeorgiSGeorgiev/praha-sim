// Builder for the agents' low-poly models. Parts are authored in metres (x along the length from the
// centre, y up from the ground, z across), then scaled into the unit box the instance matrix stretches
// back (length × height × width). Per vertex:
// - color: a shade multiplied with the instance colour (paint, livery, clothing);
// - aFixed: a fixed colour (rgb, linear) and its weight (glass, tyres, lights, skin);
// - aPart: the animation group (people: legs and arms swing) and aOpt: an optional-part bit, hidden
//   unless the instance's mask has it (a taxi sign, a cab end, a backpack).
// Faces are flat shaded and wound outward from each part's centre (no winding bookkeeping by hand).
import * as THREE from 'three';

export type Fixed = readonly [number, number, number] | readonly [number, number, number, number] | null;

/** A fixed colour from sRGB hex (linear, as instance colours are). */
export function fixed(hex: number): Fixed {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/** A lamp: a fixed colour that glows at night (aFixed weight 2, batch.ts adds it as emission). */
export function lamp(hex: number): Fixed {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b, 2];
}

export type P = readonly [number, number, number];
/** A ring of a loft: height, half depth (x), half width (z), and how far forward its middle is. */
export type Ring = readonly [number, number, number, number?];

export class GeoBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private fix: number[] = [];
  private part: number[] = [];
  private opt: number[] = [];
  /** Current style for the next primitives. */
  shade = 1;
  color: Fixed = null;
  group = 0;
  optional = 0;
  /** The animation group of a vertex, when one part belongs to several (cloth between two legs). */
  groupAt: ((x: number, y: number, z: number) => number) | null = null;
  /** Everything built now is moved by this (m), and belongs to one group whatever `set` says. */
  private moved: P = [0, 0, 0];
  private only: number | null = null;

  /** Builds `draw` moved by `by`, all of it in `group`. */
  within(by: P, group: number | null, draw: (b: GeoBuilder) => void): void {
    [this.moved, this.only] = [by, group];
    draw(this);
    [this.moved, this.only] = [[0, 0, 0], null];
  }

  set(shade: number, color: Fixed = null, optional = this.optional, group = this.group): this {
    this.shade = shade;
    this.color = color;
    this.optional = optional;
    this.group = group;
    return this;
  }

  /** One triangle, flipped if needed so its normal points away from `c` (the part's centre). */
  tri(a: P, b: P, d: P, c: P): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + d[0]) / 3 - c[0];
    const my = (a[1] + b[1] + d[1]) / 3 - c[1];
    const mz = (a[2] + b[2] + d[2]) / 3 - c[2];
    const flip = nx * mx + ny * my + nz * mz < 0;
    for (const p of flip ? [a, d, b] : [a, b, d]) {
      this.pos.push(p[0] + this.moved[0], p[1] + this.moved[1], p[2] + this.moved[2]);
      this.col.push(this.shade, this.shade, this.shade);
      const f = this.color;
      if (f) this.fix.push(f[0], f[1], f[2], f.length > 3 ? f[3]! : 1);
      else this.fix.push(0, 0, 0, 0);
      this.part.push(this.only ?? (this.groupAt ? this.groupAt(p[0], p[1], p[2]) : this.group));
      this.opt.push(this.optional);
    }
  }

  quad(a: P, b: P, d: P, e: P, c: P): void {
    this.tri(a, b, d, c);
    this.tri(a, d, e, c);
  }

  /** A panel with a thickness: four corners in order, and the same four on its other side. */
  slab(near: readonly [P, P, P, P], far: readonly [P, P, P, P]): void {
    const all = [...near, ...far];
    const mid = (j: 0 | 1 | 2): number => all.reduce((s, p) => s + p[j], 0) / 8;
    const c: P = [mid(0), mid(1), mid(2)];
    this.quad(...near, c);
    this.quad(...far, c);
    for (let i = 0; i < 4; i++) this.quad(near[i]!, near[(i + 1) % 4]!, far[(i + 1) % 4]!, far[i]!, c);
  }

  /** Axis-aligned box. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    this.prism(
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      z0,
      z1,
    );
  }

  /** A convex side profile (x, y points in order) extruded across z0..z1. */
  prism(profile: readonly (readonly [number, number])[], z0: number, z1: number): void {
    let cx = 0;
    let cy = 0;
    for (const [x, y] of profile) {
      cx += x / profile.length;
      cy += y / profile.length;
    }
    const c: P = [cx, cy, (z0 + z1) / 2];
    const n = profile.length;
    for (let i = 1; i + 1 < n; i++) {
      const [ax, ay] = profile[0]!;
      const [bx, by] = profile[i]!;
      const [dx, dy] = profile[i + 1]!;
      this.tri([ax, ay, z0], [bx, by, z0], [dx, dy, z0], c);
      this.tri([ax, ay, z1], [bx, by, z1], [dx, dy, z1], c);
    }
    for (let i = 0; i < n; i++) {
      const [ax, ay] = profile[i]!;
      const [bx, by] = profile[(i + 1) % n]!;
      this.quad([ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1], c);
    }
  }

  /** A frustum: bottom rectangle (x0..x1, z0..z1) at y0, top scaled by `top` about the centre at y1. */
  taper(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    topX: number,
    topZ = topX,
  ): void {
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const hx = ((x1 - x0) / 2) * topX;
    const hz = ((z1 - z0) / 2) * topZ;
    const b: P[] = [
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y0, z1],
      [x0, y0, z1],
    ];
    const t: P[] = [
      [mx - hx, y1, mz - hz],
      [mx + hx, y1, mz - hz],
      [mx + hx, y1, mz + hz],
      [mx - hx, y1, mz + hz],
    ];
    const c: P = [mx, (y0 + y1) / 2, mz];
    this.quad(b[0]!, b[1]!, b[2]!, b[3]!, c);
    this.quad(t[0]!, t[1]!, t[2]!, t[3]!, c);
    for (let i = 0; i < 4; i++) this.quad(b[i]!, b[(i + 1) % 4]!, t[(i + 1) % 4]!, t[i]!, c);
  }

  /** Cylinder with its axis across (z): a wheel at (x, y) of radius r. */
  wheel(x: number, y: number, r: number, z0: number, z1: number, sides = 10): void {
    const pts: [number, number][] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
    this.prism(pts, z0, z1);
  }

  /** Vertical lathe (radii rx, rz) through rings [radius scale, y], centre (x, z). */
  lathe(
    x: number,
    z: number,
    rx: number,
    rz: number,
    rings: readonly (readonly [number, number])[],
    sides = 8,
  ): void {
    let cy = 0;
    for (const [, y] of rings) cy += y / rings.length;
    const c: P = [x, cy, z];
    const at = (k: number, i: number): P => {
      const a = (i / sides) * Math.PI * 2;
      const [s, y] = rings[k]!;
      return [x + Math.cos(a) * rx * s, y, z + Math.sin(a) * rz * s];
    };
    const top = rings[rings.length - 1]!;
    const bot = rings[0]!;
    for (let k = 0; k + 1 < rings.length; k++)
      for (let i = 0; i < sides; i++) {
        // (outward is to the right of the profile going up, so a waist or a foot turns the right way too)
        const [p, q, o] = [at(k, i), at(k, i + 1), at(k + 1, i + 1)];
        const u = at(k + 1, i);
        const a = ((i + 0.5) / sides) * Math.PI * 2;
        const up = Math.sign(top[1] - bot[1]) || 1;
        const [dr, dy] = [rings[k + 1]![0] - rings[k]![0], rings[k + 1]![1] - rings[k]![1]];
        const m = [0, 1, 2].map((j) => (p[j]! + q[j]! + o[j]! + u[j]!) / 4);
        const in_: P = [
          m[0]! - up * dy * rz * Math.cos(a),
          m[1]! + up * dr * rx * rz,
          m[2]! - up * dy * rx * Math.sin(a),
        ];
        this.quad(p, q, o, u, in_);
      }
    if (top[0] > 0)
      for (let i = 1; i + 1 < sides; i++)
        this.tri(at(rings.length - 1, 0), at(rings.length - 1, i), at(rings.length - 1, i + 1), c);
    if (bot[0] > 0) for (let i = 1; i + 1 < sides; i++) this.tri(at(0, 0), at(0, i), at(0, i + 1), c);
  }

  /** An oval tube round (0, z) through `rings`, from angle a0 to a1 (0 the front, right-handed; degrees), open at the
   *  ends; `inner`: the shade of its inside, for cloth one can look into. */
  loft(rings: readonly Ring[], sides: number, z = 0, a0 = 0, a1 = 360, inner = 0): void {
    const at = (r: Ring, i: number): P => {
      const a = ((a0 + ((a1 - a0) * i) / sides) * Math.PI) / 180;
      return [(r[3] ?? 0) + Math.cos(a) * r[1], r[0], z + Math.sin(a) * r[2]];
    };
    const own = this.shade;
    for (let k = 0; k + 1 < rings.length; k++)
      for (let i = 0; i < sides; i++) {
        const [r, q] = [rings[k]!, rings[k + 1]!];
        const [a, b, c, d] = [at(r, i), at(r, i + 1), at(q, i + 1), at(q, i)];
        const m: P = [((r[3] ?? 0) + (q[3] ?? 0)) / 2, (r[0] + q[0]) / 2, z];
        this.quad(a, b, c, d, m);
        if (!inner) continue;
        const o = [0, 1, 2].map((j) => (a[j]! + b[j]! + c[j]! + d[j]!) / 2 - m[j]!) as [
          number,
          number,
          number,
        ];
        this.shade = inner;
        this.quad(a, b, c, d, o);
        this.shade = own;
      }
  }

  /** The flat end of a loft: `up` seen from above, else from below. */
  lid(r: Ring, sides: number, up: boolean, z = 0, turn = 0): void {
    const at = (i: number): P => {
      const a = (turn * Math.PI) / 180 + (i / sides) * Math.PI * 2;
      return [(r[3] ?? 0) + Math.cos(a) * r[1], r[0], z + Math.sin(a) * r[2]];
    };
    const c: P = [r[3] ?? 0, r[0] + (up ? -1 : 1), z];
    for (let i = 1; i + 1 < sides; i++) this.tri(at(0), at(i), at(i + 1), c);
  }

  /** A square beam of thickness t from p to q (poles, frames). */
  beam(p: P, q: P, t: number): void {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const dz = q[2] - p[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    // two perpendiculars
    let ax = -dz;
    let ay = 0;
    let az = dx;
    if (Math.hypot(ax, az) < 1e-6) [ax, ay, az] = [1, 0, 0];
    const al = Math.hypot(ax, ay, az);
    ax = (ax / al) * (t / 2);
    ay = (ay / al) * (t / 2);
    az = (az / al) * (t / 2);
    const bx = ((dy * az - dz * ay) / len) * 1;
    const by = ((dz * ax - dx * az) / len) * 1;
    const bz = ((dx * ay - dy * ax) / len) * 1;
    const corner = (o: P, s: number, u: number): P => [
      o[0] + s * ax + u * bx,
      o[1] + s * ay + u * by,
      o[2] + s * az + u * bz,
    ];
    const c: P = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const sq = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ] as const;
    for (let i = 0; i < 4; i++) {
      const [s0, u0] = sq[i]!;
      const [s1, u1] = sq[(i + 1) % 4]!;
      this.quad(corner(p, s0, u0), corner(p, s1, u1), corner(q, s1, u1), corner(q, s0, u0), c);
    }
    // (closed at both ends, or one looks into it)
    for (const o of [p, q])
      this.quad(corner(o, 1, 1), corner(o, -1, 1), corner(o, -1, -1), corner(o, 1, -1), c);
  }

  /** The geometry in the unit box of a length × height × width agent (base at y = 0, length on +x). */
  build(length: number, height: number, width: number): THREE.BufferGeometry {
    const p = new Float32Array(this.pos);
    for (let i = 0; i < p.length; i += 3) {
      p[i] = p[i]! / length;
      p[i + 1] = p[i + 1]! / height;
      p[i + 2] = p[i + 2]! / width;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aFixed', new THREE.BufferAttribute(new Float32Array(this.fix), 4));
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(this.part), 1));
    g.setAttribute('aOpt', new THREE.BufferAttribute(new Float32Array(this.opt), 1));
    g.computeVertexNormals(); // non-indexed: flat normals per face, in unit space
    return g;
  }
}
