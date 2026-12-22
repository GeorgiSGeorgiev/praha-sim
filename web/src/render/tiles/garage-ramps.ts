// Ramps down into underground car parks (user 2026-12-22, by the Palladium: "vehicles spawn there out of
// nowhere"): data/garages.json (pipeline pack/garages.py) gives each ramp as a straight sunken lane. The
// ground and the road surface are cut open over the nearest ones (GARAGE_DISCARD), and one mesh draws all
// of them: the sloping floor, the walls with a parapet, the mouth with a height bar and a plain blue P
// sign, and the dark way on under the street. The cars follow the same numbers (network.bin heights).
// Generic: no operator's name or logo; depth, slope and width are estimates.
import * as THREE from 'three';
import { box, merged, paint } from '../fx/works-shapes';

export interface GarageRamp {
  /** The top of the ramp, and the unit direction down. */
  x: number;
  z: number;
  dx: number;
  dz: number;
  len: number;
  half: number;
  /** Heights: the street at the top, the floor at the mouth. */
  top: number;
  floor: number;
  /** The street beside it: at the top left and right, at the mouth left and right (looking down). */
  beside: [number, number, number, number];
}

/** Ramps cut open at once (the nearest to the camera), within this distance (m), fading in at its edge. */
const OPEN_N = 4;
const FAR_M = 420;
const EDGE_M = 60;
/** The covered way behind the mouth (garages.py COVER_M). */
const COVER_M = 7;
const PARAPET_M = 0.95;
const CLEAR_M = 2.15;

const A = { value: Array.from({ length: OPEN_N }, () => new THREE.Vector4(0, 0, 1, 0)) };
/** Length, half width, street height, share cut open (0: unused). */
const B = { value: Array.from({ length: OPEN_N }, () => new THREE.Vector4(0, 0, 0, 0)) };

export const GARAGE_UNIFORMS = { uGarA: A, uGarB: B };
export const GARAGE_DECL = /* glsl */ `
uniform vec4 uGarA[${OPEN_N}];
uniform vec4 uGarB[${OPEN_N}];
`;
/** The surface at world position `wp` (a vec3) is gone over an open ramp. */
export const garageDiscard = (wp: string): string => /* glsl */ `
for (int i = 0; i < ${OPEN_N}; i++) {
  vec4 ga = uGarA[i];
  vec4 gb = uGarB[i];
  if (gb.w <= 0.0) break;
  vec2 gr = ${wp}.xz - ga.xy;
  float gAlong = dot(gr, ga.zw);
  float gSide = abs(gr.y * ga.z - gr.x * ga.w);
  if (gAlong > 0.0 && gAlong < gb.x && gSide < gb.y && abs(${wp}.y - gb.z) < 4.0
    && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < gb.w) discard;
}
`;

/** Every ramp: x, z, dx, dz, length, half width (for the agent layer). */
const ALL = { n: 0, a: new Float32Array(0) };

/** Metres down the ramp or the covered way behind it that (x, z) lies on; NaN on none. */
export function onRamp(x: number, z: number): number {
  const a = ALL.a;
  for (let o = 0; o < ALL.n * 6; o += 6) {
    const rx = x - a[o]!;
    const rz = z - a[o + 1]!;
    const u = rx * a[o + 2]! + rz * a[o + 3]!;
    if (u < 0 || u > a[o + 4]! + COVER_M) continue;
    if (Math.abs(rz * a[o + 2]! - rx * a[o + 3]!) < a[o + 5]! + 0.5) return u;
  }
  return NaN;
}

const CONCRETE = 0x8d8b86;
const FLOOR = 0x4a4b4e;
const DARK = 0x0c0d0f;

/** A quad through four corners (in order), one colour, normals by its winding. */
function quad(c: number[][], hex: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(c.flat()), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return paint(g, hex);
}

/** One ramp: x down it, z to its right, y in metres over sea level less `r.top`. */
export function rampShape(r: GarageRamp): THREE.BufferGeometry {
  const L = r.len;
  const w = r.half;
  const f = r.floor - r.top;
  const e = L + COVER_M;
  const [tl, tr, ml, mr] = r.beside.map((y) => y - r.top) as [number, number, number, number];
  const parts: THREE.BufferGeometry[] = [
    // the floor, down and on
    quad([[0, 0, -w], [0, 0, w], [L, f, w], [L, f, -w]], FLOOR), // prettier-ignore
    quad([[L, f, -w], [L, f, w], [e, f, w], [e, f, -w]], DARK), // prettier-ignore
    quad([[L, f + CLEAR_M, w], [L, f + CLEAR_M, -w], [e, f + CLEAR_M, -w], [e, f + CLEAR_M, w]], DARK), // prettier-ignore
    quad([[e, f, -w], [e, f, w], [e, f + CLEAR_M, w], [e, f + CLEAR_M, -w]], DARK), // prettier-ignore
  ];
  for (const [s, a, b] of [
    [-1, tl, ml],
    [1, tr, mr],
  ] as const) {
    const z = s * w;
    const o = z + s * 0.2;
    const p = PARAPET_M;
    const flip = (c: number[][]): number[][] => (s < 0 ? c : c.reverse());
    parts.push(
      quad(flip([[0, a + p, z], [0, -0.1, z], [L, f, z], [L, b + p, z]]), CONCRETE), // prettier-ignore
      quad(flip([[0, a - 0.6, o], [0, a + p, o], [L + 0.2, b + p, o], [L + 0.2, b - 0.6, o]]), CONCRETE), // prettier-ignore
      quad(flip([[0, a + p, o], [0, a + p, z], [L + 0.2, b + p, z], [L + 0.2, b + p, o]]), 0xa5a39d), // prettier-ignore
      quad(flip([[0, a - 0.6, z], [0, a + p, z], [0, a + p, o], [0, a - 0.6, o]]), CONCRETE), // prettier-ignore
      quad(flip([[L, f + CLEAR_M, z], [L, f, z], [e, f, z], [e, f + CLEAR_M, z]]), DARK), // prettier-ignore
    );
  }
  // over the mouth: the street's edge and the parapet across it
  const rim = Math.max(ml, mr) + PARAPET_M;
  parts.push(box(L, L + 0.2, f + CLEAR_M, rim, -w - 0.2, w + 0.2, CONCRETE));
  // the height bar, hung in front of the mouth, red and white
  const n = 6;
  for (let k = 0; k < n; k++)
    parts.push(
      box(L - 0.75, L - 0.65, f + 1.98, f + 2.1, -w + (2 * w * k) / n, -w + (2 * w * (k + 1)) / n, k & 1 ? 0xf0f0ec : 0xc02a20), // prettier-ignore
    );
  parts.push(box(L - 0.72, L - 0.05, f + 2.5, f + 2.54, -w + 0.3, -w + 0.34, 0x666a6e));
  parts.push(box(L - 0.72, L - 0.05, f + 2.5, f + 2.54, w - 0.34, w - 0.3, 0x666a6e));
  for (const z of [-w + 0.32, w - 0.32])
    parts.push(box(L - 0.72, L - 0.68, f + 2.1, f + 2.54, z - 0.02, z + 0.02, 0x666a6e));
  parts.push(...sign(0.4, tr, w + 0.55));
  return merged(parts.map((g) => (g.getAttribute('uv') ? (g.deleteAttribute('uv'), g) : g)));
}

/** A blue sign with a white P on a post at (x, z), seen from the street and from behind. */
function sign(x: number, y: number, z: number): THREE.BufferGeometry[] {
  const out = [
    box(x - 0.04, x + 0.04, y - 0.3, y + 3.3, z - 0.04, z + 0.04, 0x8a8f94),
    box(x - 0.06, x + 0.06, y + 2.3, y + 3.3, z - 0.5, z + 0.5, 0x1450a8),
  ];
  for (const s of [-1, 1]) {
    const px = x + s * 0.07;
    // (read from in front of it: mirrored on the other face)
    const bar = (a: number, b: number, lo: number, hi: number): void => {
      const [z0, z1] = s < 0 ? [z + a, z + b] : [z - b, z - a];
      out.push(
        box(Math.min(px, px + s * 0.01), Math.max(px, px + s * 0.01), y + lo, y + hi, z0, z1, 0xf4f4f0),
      );
    };
    bar(-0.24, -0.12, 2.42, 3.18);
    bar(-0.12, 0.2, 3.06, 3.18);
    bar(-0.12, 0.2, 2.72, 2.84);
    bar(0.12, 0.24, 2.8, 3.1);
  }
  return out;
}

export class GarageRamps {
  readonly mesh: THREE.Mesh;
  private readonly order: number[];
  private readonly dist: Float64Array;

  constructor(private readonly list: GarageRamp[]) {
    ALL.n = list.length;
    ALL.a = Float32Array.from(list.flatMap((r) => [r.x, r.z, r.dx, r.dz, r.len, r.half]));
    const m = new THREE.Matrix4();
    const parts = list.map((r) => {
      const g = rampShape(r);
      m.makeRotationY(-Math.atan2(r.dz, r.dx)).setPosition(r.x, r.top, r.z);
      return g.applyMatrix4(m);
    });
    this.mesh = new THREE.Mesh(
      parts.length ? merged(parts) : new THREE.BufferGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    this.mesh.name = 'garage-ramps';
    this.mesh.visible = parts.length > 0;
    this.mesh.receiveShadow = true;
    this.order = list.map((_, i) => i);
    this.dist = new Float64Array(list.length);
  }

  /** Cuts the ground open over the ramps nearest to the camera. */
  update(camera: THREE.Vector3): void {
    for (let i = 0; i < this.list.length; i++) {
      const r = this.list[i]!;
      this.dist[i] = Math.hypot(r.x - camera.x, r.top - camera.y, r.z - camera.z);
    }
    this.order.sort((a, b) => this.dist[a]! - this.dist[b]!);
    for (let k = 0; k < OPEN_N; k++) {
      const i = this.order[k];
      const b = B.value[k]!;
      const open = i === undefined ? 0 : Math.min(Math.max((FAR_M - this.dist[i]!) / EDGE_M, 0), 1);
      if (open <= 0) {
        b.w = 0;
        continue;
      }
      const r = this.list[i!]!;
      A.value[k]!.set(r.x, r.z, r.dx, r.dz);
      b.set(r.len, r.half, (r.top + Math.max(...r.beside)) / 2, open);
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    ALL.n = 0;
  }
}
