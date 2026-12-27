// Ramps down into underground car parks (user 2026-12-22, by the Palladium: "vehicles spawn there out of
// nowhere"): data/garages.json (pipeline pack/garages.py) gives each ramp as a straight sunken lane. The
// ground and the road surface are cut open over the nearest ones (open-cuts.ts), and one mesh draws all
// of them: the sloping floor, the walls with a parapet, the mouth with a height bar and a plain blue P
// sign, and the dark way on under the street. The cars follow the same numbers (network.bin heights).
// Generic: no operator's name or logo; depth, slope and width are estimates.
import * as THREE from 'three';
import { box, merged, paint } from '../fx/works-shapes';
import { setCuts } from './open-cuts';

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

/** The ground is cut open over a ramp within this distance of the camera (m), fading in at its edge. */
const FAR_M = 420;
const EDGE_M = 60;
/** The covered way behind the mouth (garages.py COVER_M). */
const COVER_M = 7;
const PARAPET_M = 0.95;
const CLEAR_M = 2.15;

const CONCRETE = 0x8d8b86;
const FLOOR = 0x4a4b4e;
const DARK = 0x0c0d0f;

/** A quad through four corners (in order), one colour, normals by its winding. */
export function quad(c: number[][], hex: number): THREE.BufferGeometry {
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

  constructor(list: GarageRamp[]) {
    setCuts(
      'garages',
      list.map((r) => ({
        x: r.x,
        z: r.z,
        dx: r.dx,
        dz: r.dz,
        len: r.len,
        half: r.half,
        cover: COVER_M,
        y: (r.top + Math.max(...r.beside)) / 2,
        far: FAR_M,
        edge: EDGE_M,
      })),
    );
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
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    setCuts('garages', []);
  }
}
