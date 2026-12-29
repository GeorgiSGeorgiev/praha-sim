// Small fixed pieces built once from 14_pack globals (docs/schemas.md): gates where a road or path
// crosses a wall (wallGates.json: piers either side of the opening, and a lintel over it where the
// wall is tall enough to pass under), and doors on the ground floor where people go in and out
// (entrances.json). Low pieces use the walls' distance dissolve (materials.ts wallMaterial), so they
// grow in with the garden walls; gates in tall walls stay solid like those walls (LOD 1 tiles too).
import * as THREE from 'three';
import { lineMaterial, WALL_BAND, wallMaterial } from '../materials';
import { inSquares, showNear } from './squares';

export interface GatesFile {
  version: number;
  fields: string[];
  /** x, z, y (ground), a (direction of the wall, atan2(dz, dx)), w (opening), h (wall), t (thickness). */
  gates: number[][];
}

export interface EntrancesFile {
  version: number;
  fields: string[];
  /** x, z, y (ground), a (outward normal, atan2(dz, dx)), w (width), k (0 main, 1 shop, 2 service, 3 garage). */
  entrances: number[][];
}

const TALL_WALL_M = 5;
/** Clear height under a lintel (m): a lane needs 4.2, a footpath 3. */
const CLEAR_ROAD_M = 4.4;
const CLEAR_PATH_M = 3.1;
const PIER_W = 0.7;
const STONE = [0.71, 0.67, 0.6];
const DOORS: Record<number, { h: number; door: number[]; frame: number[] }> = {
  0: { h: 2.6, door: [0.3, 0.21, 0.15], frame: [0.78, 0.74, 0.66] },
  1: { h: 2.7, door: [0.17, 0.22, 0.25], frame: [0.32, 0.3, 0.28] },
  2: { h: 2.4, door: [0.36, 0.37, 0.38], frame: [0.6, 0.6, 0.58] },
  3: { h: 2.6, door: [0.45, 0.46, 0.46], frame: [0.62, 0.62, 0.6] },
};

class Builder {
  readonly pos: number[] = [];
  readonly col: number[] = [];

  /** A box along direction a: centre (cx, cz), half length hl along a, half thickness ht across, y0–y1. */
  box(cx: number, cz: number, a: number, hl: number, ht: number, y0: number, y1: number, c: number[]): void {
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const corner = (i: number, j: number): [number, number] => [
      cx + ux * hl * i - uz * ht * j,
      cz + uz * hl * i + ux * ht * j,
    ];
    const p = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    // sides (outward winding seen from outside), then top and bottom
    for (let k = 0; k < 4; k++) {
      const [ax, az] = p[k]!;
      const [bx, bz] = p[(k + 1) % 4]!;
      this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], c);
    }
    this.quad(
      [p[0]![0], y1, p[0]![1]],
      [p[1]![0], y1, p[1]![1]],
      [p[2]![0], y1, p[2]![1]],
      [p[3]![0], y1, p[3]![1]],
      c,
    );
  }

  /** Two triangles a b c, a c d; the winding is fixed later from the face normal (both sides drawn). */
  quad(a: number[], b: number[], c: number[], d: number[], col: number[]): void {
    for (const v of [a, b, c, a, c, d]) {
      this.pos.push(v[0]!, v[1]!, v[2]!);
      this.col.push(col[0]!, col[1]!, col[2]!);
    }
  }

  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    // sRGB vertex colours: the line material linearises them
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** One gate: piers at both ends of the opening, and a lintel over it in walls tall enough. */
function gate(tall: Builder, low: Builder, r: number[]): void {
  const [x, z, y, a, w, h, t] = r as [number, number, number, number, number, number, number];
  const b = h >= TALL_WALL_M ? tall : low;
  const ux = Math.cos(a);
  const uz = Math.sin(a);
  const half = w / 2 + PIER_W / 2;
  const top = y + h + (h < TALL_WALL_M ? 0.35 : 0.2);
  for (const s of [-1, 1])
    b.box(x + ux * half * s, z + uz * half * s, a, PIER_W / 2, t / 2 + 0.15, y - 0.5, top, STONE);
  const clear = w >= 3.5 ? CLEAR_ROAD_M : CLEAR_PATH_M;
  if (h - clear >= 0.8) b.box(x, z, a, w / 2 + 0.05, t / 2 + 0.05, y + clear, y + h, STONE);
}

/** A door: a frame and a dark panel, just proud of the wall, facing out along a. */
function door(b: Builder, r: number[]): void {
  const [x, z, y, a, w, k] = r as [number, number, number, number, number, number];
  const d = DOORS[k] ?? DOORS[0]!;
  const nx = Math.cos(a);
  const nz = Math.sin(a);
  const h = w >= 2.9 ? d.h + 0.6 : d.h;
  const face = (off: number, hw: number, y1: number, c: number[]) => {
    const cx = x + nx * off;
    const cz = z + nz * off;
    // tangent (-nz, nx): left to right seen from outside
    const lx = cx + nz * hw;
    const lz = cz - nx * hw;
    const rx = cx - nz * hw;
    const rz = cz + nx * hw;
    b.quad([lx, y - 0.3, lz], [rx, y - 0.3, rz], [rx, y1, rz], [lx, y1, lz], c);
  };
  face(0.05, w / 2 + 0.18, y + h + 0.18, d.frame);
  face(0.09, w / 2, y + h, d.door);
}

export class StreetProps {
  readonly meshes: THREE.Mesh[] = [];
  private readonly low: THREE.Mesh[];

  constructor(gates: GatesFile | null, entrances: EntrancesFile | null) {
    const tall = new Builder();
    const low = new Builder();
    for (const r of gates?.gates ?? []) gate(tall, low, r);
    for (const r of entrances?.entrances ?? []) door(low, r);
    const add = (g: THREE.BufferGeometry | null, m: THREE.Material, name: string) => {
      if (!g) return;
      for (const q of inSquares(g)) {
        const mesh = new THREE.Mesh(q, m);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        this.meshes.push(mesh);
      }
    };
    const solid = lineMaterial(false);
    solid.side = THREE.DoubleSide;
    const dissolve = wallMaterial();
    dissolve.side = THREE.DoubleSide;
    add(tall.build(), solid, 'gates');
    add(low.build(), dissolve, 'doors-and-low-gates');
    this.low = this.meshes.filter((q) => q.material === dissolve);
  }

  update(eye: THREE.Vector3): void {
    showNear(this.low, eye, WALL_BAND.value.y);
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
