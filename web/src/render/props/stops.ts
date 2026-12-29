// The stops of trams and buses and the ways down into the metro (stops.json, pipeline pack/stop_posts.py; M9
// part 4): posts and shelters that dissolve in like the low walls, and stairs one can look into, over which the
// ground is cut open (tiles/open-cuts.ts). People walk down them (sim/peds, spot kind metro).
import * as THREE from 'three';
import { merged } from '../fx/works-shapes';
import { WALL_BAND, wallMaterial } from '../materials';
import { inSquares, showNear } from './squares';
import { setCuts } from '../tiles/open-cuts';
import {
  FACE_M,
  METRO_H,
  METRO_W,
  METRO_Y,
  PLATE_H,
  PLATE_W,
  PLATE_Y,
  postShape,
  shelterGlass,
  shelterShape,
  stairShape,
  wallSignShape,
} from './stop-shapes';
import { StopSigns, type SignPlace } from './stop-signs';

export interface StopsFile {
  version: number;
  fields: Record<string, string[]>;
  /** x, z, y, a (along the street), kind (0 tram, 1 bus only), stop name, its lines. */
  posts: [number, number, number, number, number, string, string][];
  /** x, z, y, a (it opens that way), length, depth. */
  shelters: number[][];
  /** x, z, y, a (down), width, length, depth, station, 1 a stair in the open (0: in a house), far end left, right. */
  stairs: [number, number, number, number, number, number, number, string, number, number, number][];
}

/** The way under cover people still walk (pack/metro_stairs.py ON_M). */
const COVER_M = 1.6;
const OPEN_FAR_M = 220;
const OPEN_EDGE_M = 40;
/** The panes of the shelters are seen nearer than this (m). */
const GLASS_FAR_M = 160;
const GLASS_EDGE_M = 60;

export class Stops {
  readonly meshes: THREE.Mesh[] = [];
  private readonly signs: StopSigns;
  private readonly low: THREE.Mesh[];
  private readonly deep: THREE.Mesh[];
  private readonly panes: THREE.Mesh[];

  constructor(f: StopsFile) {
    const m = new THREE.Matrix4();
    const put = (g: THREE.BufferGeometry, x: number, y: number, z: number, a: number): THREE.BufferGeometry =>
      g.applyMatrix4(m.makeRotationY(-a).setPosition(x, y, z));
    const low: THREE.BufferGeometry[] = [];
    const glass: THREE.BufferGeometry[] = [];
    const deep: THREE.BufferGeometry[] = [];
    const places: SignPlace[] = [];
    for (const [x, z, y, a, kind, name, lines] of f.posts) {
      low.push(put(postShape(kind === 0), x, y, z, a));
      const mid = 0.02 + PLATE_W / 2;
      places.push({
        x: x - Math.sin(a) * mid,
        z: z + Math.cos(a) * mid,
        y: y + PLATE_Y,
        a,
        w: PLATE_W,
        h: PLATE_H,
        t: FACE_M,
        name,
        sub: lines.split(' ').join('  '),
        colour: kind === 0 ? '#9c2b24' : '#235089',
      });
    }
    for (const [x, z, y, a, l, d] of f.shelters as [number, number, number, number, number, number][]) {
      low.push(put(shelterShape(l, d), x, y, z, a));
      glass.push(put(shelterGlass(l, d), x, y, z, a));
    }
    for (const [x, z, y, a, w, len, depth, name, open, el, er] of f.stairs) {
      const plate = { w: METRO_W, h: METRO_H, t: FACE_M, name: 'METRO', sub: name, colour: '#1c2024' };
      const [c, s] = [Math.cos(a), Math.sin(a)];
      if (open) {
        deep.push(put(stairShape(len, w / 2, depth, [el, er]), x, y, z, a));
        const side = w / 2 + 0.09 - METRO_W / 2;
        places.push({ ...plate, x: x - 0.02 * c - side * s, z: z - 0.02 * s + side * c, y: y + METRO_Y, a });
      } else {
        low.push(put(wallSignShape(), x, y, z, a));
        const out = 0.12 + METRO_W / 2;
        places.push({ ...plate, x: x + out * c, z: z + out * s, y: y + METRO_Y + 0.33, a: a + Math.PI / 2 });
      }
    }
    setCuts(
      'metro',
      f.stairs
        .filter((r) => r[8])
        .map(([x, z, y, a, w, len, , , , el, er]) => ({
          x,
          z,
          dx: Math.cos(a),
          dz: Math.sin(a),
          len,
          half: w / 2,
          cover: COVER_M,
          y: y + (el + er) / 4,
          far: OPEN_FAR_M,
          edge: OPEN_EDGE_M,
        })),
    );
    const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, name: string): THREE.Mesh[] => {
      if (!parts.length) {
        mat.dispose();
        return [];
      }
      const out: THREE.Mesh[] = [];
      for (const g of inSquares(merged(parts))) {
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        out.push(mesh);
      }
      this.meshes.push(...out);
      return out;
    };
    const wall = wallMaterial();
    wall.side = THREE.DoubleSide;
    for (const g of low) toSrgb(g);
    this.low = add(low, wall, 'stops');
    this.deep = add(
      deep,
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      'metro-stairs',
    );
    this.panes = add(glass, glassMaterial(), 'stop-glass');
    this.signs = new StopSigns(places);
    this.meshes.push(this.signs.mesh);
  }

  update(camera: THREE.Vector3): void {
    this.signs.update(camera);
    showNear(this.low, camera, WALL_BAND.value.y);
    showNear(this.panes, camera, GLASS_FAR_M);
    // (beyond, the ground is closed over them)
    showNear(this.deep, camera, OPEN_FAR_M + OPEN_EDGE_M);
  }

  /** The names and lines one can read now (tools). */
  get readable(): string[] {
    return this.signs.shown;
  }

  dispose(): void {
    setCuts('metro', []);
    for (const m of this.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.signs.dispose();
  }
}

/** The material of the walls takes sRGB vertex colours, the shapes have linear ones. */
function toSrgb(g: THREE.BufferGeometry): void {
  const c = g.getAttribute('color') as THREE.BufferAttribute;
  const k = new THREE.Color();
  for (let i = 0; i < c.count; i++) {
    k.setRGB(c.getX(i), c.getY(i), c.getZ(i)).convertLinearToSRGB();
    c.setXYZ(i, k.r, k.g, k.b);
  }
}

function glassMaterial(): THREE.Material {
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPane;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPane = length(mvPosition.xyz);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPane;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
diffuseColor.a *= 1.0 - smoothstep(${(GLASS_FAR_M - GLASS_EDGE_M).toFixed(1)}, ${GLASS_FAR_M.toFixed(1)}, vPane);
if (diffuseColor.a <= 0.002) discard;`,
      );
  };
  m.customProgramCacheKey = () => 'praha-stop-glass';
  return m;
}
