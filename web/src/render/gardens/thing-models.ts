// The things in the gardens as small meshes of coloured boxes and cones. Each stands on y = 0, its front to +x.
// Vertex colours are linear; the fourth number says what a part is to the seasons.
import * as THREE from 'three';
import { shareCorners } from './fence-mesh';
import { THING } from './thing-kinds';
import { KIND, KIND_LOOK } from '../../sim/kinds';
import { carBody } from '../agents/car-bodies';

/** What the seasons do to a part: nothing; painted in the thing's own colour; leaves; blossoms; summer only. */
export const PART = { plain: 0, own: 1, leaf: 2, bloom: 3, summer: 4, paint: 5 } as const;

type Rgb = readonly [number, number, number];
const WOOD: Rgb = [0.24, 0.13, 0.06];
const DARK: Rgb = [0.07, 0.075, 0.075];
const STEEL: Rgb = [0.33, 0.34, 0.34];
const WHITE: Rgb = [0.75, 0.75, 0.72];
const OWN: Rgb = [1, 1, 1];
const LEAF: Rgb = [0.085, 0.19, 0.045];

class Model {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** Any shape, moved, in a colour. */
  put(g: THREE.BufferGeometry, x: number, y: number, z: number, c: Rgb, part = 0, turn?: THREE.Euler): this {
    const m = new THREE.Matrix4().makeRotationFromEuler(turn ?? new THREE.Euler()).setPosition(x, y, z);
    const flat = (g.index ? g.toNonIndexed() : g).applyMatrix4(m);
    const n = flat.getAttribute('position').count;
    const col = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) col.set([...c, part], 4 * i);
    flat.setAttribute('aPaint', new THREE.BufferAttribute(col, 4));
    this.parts.push(flat);
    return this;
  }

  /** A box by its middle on the ground plane, its foot and its size. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: Rgb, part = 0): this {
    return this.put(new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, c, part);
  }

  rod(x: number, y: number, z: number, h: number, r: number, c: Rgb, part = 0, top = r, sides = 7): this {
    return this.put(new THREE.CylinderGeometry(top, r, h, sides), x, y + h / 2, z, c, part);
  }

  build(): THREE.BufferGeometry {
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['aPaint', 4],
    ] as const) {
      const n = this.parts.reduce((s, g) => s + g.getAttribute(name).count, 0);
      const a = new Float32Array(n * size);
      let at = 0;
      for (const g of this.parts) {
        a.set(g.getAttribute(name).array, at);
        at += g.getAttribute(name).array.length;
      }
      out.setAttribute(name, new THREE.BufferAttribute(a, size));
    }
    for (const g of this.parts) g.dispose();
    return out;
  }
}

/** A rough ball of leaves: an icosahedron with its corners pushed about, always the same. `round`: shaded as one
 * surface, so that its faces share their corners (a shrub's clump, which is only seen from 90 m on). */
function clump(r: number, seed: number, fine: boolean, round: boolean): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, fine ? 1 : 0);
  g.deleteAttribute('uv');
  if (round) {
    g.deleteAttribute('normal');
    g = shareCorners(g);
  }
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    // (corners that lie together must move together)
    const k =
      Math.round(p.getX(i) * 50) * 7 + Math.round(p.getY(i) * 50) * 13 + Math.round(p.getZ(i) * 50) * 29;
    const f = 0.82 + ((0.36 * Math.abs(Math.sin(k * 12.9 + seed) * 43758.5)) % 0.36) + 0.1;
    p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
}

type Blob = readonly [x: number, y: number, z: number, r: number];
function bush(m: Model, blobs: readonly Blob[], c: Rgb, round = false): Model {
  blobs.forEach(([x, y, z, r], i) => m.put(clump(r, i, i === 0, round), x, y, z, c, PART.leaf));
  return m;
}

/** The street's own cars, standing: their paint is the thing's own, the taxi sign and the like stay off. */
const CARS = [KIND.car, KIND.carSmall, KIND.suv, KIND.estate];
export const CAR_KINDS = CARS.length;
function parked(kind: number): THREE.BufferGeometry {
  const { length, height, width } = KIND_LOOK[kind]!;
  const g = carBody(kind).toNonIndexed();
  const [pos, col, fix, opt] = ['position', 'color', 'aFixed', 'aOpt'].map((k) => g.getAttribute(k));
  const n = pos!.count;
  const paint = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) {
    const own = fix!.getW(i) < 0.5;
    const c = own ? col! : fix!;
    paint.set([c.getX(i), c.getY(i), c.getZ(i), own ? PART.paint : 0], 4 * i);
    const on = opt!.getX(i) < 0.5 ? 1 : 0;
    pos!.setXYZ(i, pos!.getX(i) * length * on, pos!.getY(i) * height * on, pos!.getZ(i) * width * on);
  }
  g.setAttribute('aPaint', new THREE.BufferAttribute(paint, 4));
  g.computeVertexNormals();
  return g;
}

const MAKE: Record<number, () => Model> = {
  [THING.table]: () => {
    const m = new Model().box(0, 0.7, 0, 0.8, 0.04, 1.2, WOOD);
    for (const [x, z] of [[-0.3, -0.5], [0.3, -0.5], [-0.3, 0.5], [0.3, 0.5]] as const) m.box(x, 0, z, 0.05, 0.7, 0.05, WOOD); // prettier-ignore
    for (const [x, z] of [[-0.75, -0.3], [-0.75, 0.32], [0.75, -0.3], [0.75, 0.32]] as const) {
      m.box(x, 0.42, z, 0.42, 0.04, 0.42, OWN, PART.own);
      m.box(x + Math.sign(x) * 0.19, 0.46, z, 0.04, 0.42, 0.42, OWN, PART.own);
      m.box(x, 0, z, 0.3, 0.42, 0.04, DARK).box(x, 0, z, 0.04, 0.42, 0.3, DARK);
    }
    return m;
  },
  [THING.parasol]: () =>
    new Model()
      .rod(0, 0, 0, 2.35, 0.025, WOOD, PART.summer)
      .put(new THREE.ConeGeometry(1.45, 0.5, 8), 0, 2.35, 0, OWN, PART.summer),
  [THING.bench]: () =>
    new Model()
      .box(0, 0.42, 0, 0.42, 0.05, 1.5, WOOD)
      .box(-0.22, 0.55, 0, 0.05, 0.35, 1.5, WOOD)
      .box(0, 0, -0.6, 0.4, 0.42, 0.06, DARK)
      .box(0, 0, 0.6, 0.4, 0.42, 0.06, DARK),
  [THING.line]: () => {
    const m = new Model().rod(0, 0, -2, 1.9, 0.03, STEEL).rod(0, 0, 2, 1.9, 0.03, STEEL);
    m.box(0, 1.84, 0, 0.012, 0.012, 4, WHITE);
    [-1.3, -0.6, 0.15, 1.1].forEach((z, i) => m.box(0, 1.84 - 0.5 - 0.15 * (i % 2), z, 0.02, 0.5 + 0.15 * (i % 2), 0.5, i % 2 ? WHITE : OWN, PART.summer)); // prettier-ignore
    return m;
  },
  [THING.compost]: () => {
    const m = new Model().box(0, 0, 0, 1, 0.55, 1, [0.075, 0.05, 0.03]);
    for (const y of [0.05, 0.3, 0.55]) for (const s of [-1, 1]) m.box(s * 0.55, y, 0, 0.04, 0.17, 1.15, WOOD).box(0, y, s * 0.55, 1.15, 0.17, 0.04, WOOD); // prettier-ignore
    return m;
  },
  [THING.butt]: () => new Model().rod(0, 0, 0, 0.9, 0.29, [0.05, 0.11, 0.2], 0, 0.29, 10).rod(0, 0.9, 0, 0.03, 0.31, DARK, 0, 0.31, 10),
  [THING.bins]: () =>
    new Model()
      .box(0, 0.05, -0.32, 0.55, 0.92, 0.5, DARK)
      .box(0, 0.97, -0.32, 0.6, 0.06, 0.54, DARK)
      .box(0, 0.05, 0.32, 0.55, 0.92, 0.5, OWN, PART.own)
      .box(0, 0.97, 0.32, 0.6, 0.06, 0.54, OWN, PART.own),
  [THING.letterbox]: () => new Model().box(0, 0.95, 0, 0.16, 0.34, 0.28, OWN, PART.own).box(0, 0, 0, 0.05, 0.95, 0.05, DARK),
  [THING.meter]: () =>
    new Model()
      .box(0, 0, 0, 0.3, 1.25, 0.62, [0.4, 0.385, 0.36])
      .box(0.15, 0.45, 0, 0.04, 0.6, 0.44, [0.3, 0.31, 0.32])
      .box(0, 1.25, 0, 0.36, 0.06, 0.7, [0.33, 0.32, 0.3]),
  [THING.swing]: () => {
    const m = new Model().box(0, 2, 0, 0.08, 0.08, 2.4, WOOD);
    for (const z of [-1.15, 1.15]) for (const s of [-1, 1]) m.put(new THREE.BoxGeometry(0.07, 2.15, 0.07), s * 0.42, 1.02, z, WOOD, 0, new THREE.Euler(0, 0, s * 0.4)); // prettier-ignore
    for (const z of [-0.35, 0.05]) m.box(0, 0.5, z, 0.012, 1.5, 0.012, STEEL);
    return m.box(0, 0.47, -0.15, 0.2, 0.03, 0.44, OWN, PART.own);
  },
  [THING.trampoline]: () => {
    const m = new Model().rod(0, 0.68, 0, 0.05, 1.35, DARK, 0, 1.35, 14);
    m.put(new THREE.TorusGeometry(1.4, 0.09, 5, 16), 0, 0.72, 0, OWN, PART.own, new THREE.Euler(Math.PI / 2, 0, 0));
    for (let k = 0; k < 6; k++) m.rod(1.42 * Math.cos(k * 1.047), 0, 1.42 * Math.sin(k * 1.047), 2.3, 0.025, STEEL, 0, 0.025, 5); // prettier-ignore
    return m;
  },
  [THING.sandpit]: () => {
    const m = new Model().box(0, 0, 0, 1.5, 0.14, 1.5, [0.5, 0.41, 0.26]);
    for (const s of [-1, 1]) m.box(s * 0.8, 0, 0, 0.14, 0.24, 1.7, WOOD).box(0, 0, s * 0.8, 1.7, 0.24, 0.14, WOOD);
    return m;
  },
  [THING.greenhouse]: () => {
    const glass: Rgb = [0.35, 0.43, 0.42];
    const m = new Model().box(0, 0, 0, 1.9, 1.5, 2.9, glass);
    m.put(new THREE.CylinderGeometry(0.98, 0.98, 2.9, 3, 1).rotateX(Math.PI / 2), 0, 1.6, 0, glass);
    for (const z of [-1.46, -0.7, 0, 0.7, 1.46]) m.box(0, 0, z, 1.96, 1.52, 0.04, WHITE);
    return m;
  },
  [THING.grill]: () => new Model().box(0, 0, 0, 0.6, 0.8, 0.75, [0.3, 0.16, 0.1]).box(-0.2, 0.8, 0, 0.25, 0.9, 0.4, [0.3, 0.16, 0.1]).box(0.1, 0.8, 0, 0.36, 0.03, 0.6, DARK),
  [THING.woodpile]: () => {
    const m = new Model().box(0, 0, 0, 0.5, 1.15, 2.3, [0.2, 0.125, 0.07]);
    for (let i = 0; i < 24; i++) m.put(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 6).rotateZ(Math.PI / 2), 0.26, 0.12 + 0.19 * Math.floor(i / 6) + 0.05 * (i % 2), -0.95 + 0.38 * (i % 6), [0.42, 0.3, 0.17]); // prettier-ignore
    return m.box(0, 1.17, 0, 0.75, 0.05, 2.5, DARK);
  },
  [THING.shrub]: () =>
    bush(new Model(), [[0, 0.62, 0, 0.7], [0.35, 0.42, 0.3, 0.45], [-0.32, 0.45, -0.28, 0.48], [0.1, 1.05, -0.12, 0.42]], LEAF, true), // prettier-ignore
  [THING.climber]: () => MAKE[THING.shrub]!(),
  [THING.weed]: () => {
    // a tuft: a few blades and broad leaves, no higher than a hand or two
    const m = new Model();
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const h = 0.1 + 0.05 * ((i * 5) % 4);
      const lean = new THREE.Euler(0.55 * Math.sin(a), a, 0.55 * Math.cos(a));
      m.put(new THREE.ConeGeometry(0.022, h, 3), 0.05 * Math.cos(a), h / 2 - 0.02, 0.05 * Math.sin(a), i % 3 ? LEAF : [0.16, 0.22, 0.06], PART.leaf, lean); // prettier-ignore
    }
    return m;
  },
  [THING.flowers]: () => {
    const m = new Model().box(0, 0, 0, 0.95, 0.05, 1.8, [0.09, 0.06, 0.04]);
    for (let i = 0; i < 14; i++) {
      const [x, z] = [-0.33 + 0.33 * (i % 3), -0.8 + 0.123 * i];
      const h = 0.22 + 0.2 * ((i * 7) % 5) / 5; // prettier-ignore
      m.rod(x, 0.04, z, h, 0.1, [0.09, 0.22, 0.05], PART.leaf, 0.05, 4);
      m.put(new THREE.OctahedronGeometry(0.075), x, h + 0.08, z, i % 3 ? OWN : [0.8, 0.78, 0.7], PART.bloom);
    }
    return m;
  },
  [THING.rose]: () => {
    const m = bush(new Model(), [[0, 0.45, 0, 0.36], [0.1, 0.78, 0.05, 0.26]], [0.05, 0.13, 0.04]);
    for (let i = 0; i < 9; i++) m.put(new THREE.OctahedronGeometry(0.07), 0.36 * Math.cos(i * 2.4), 0.45 + 0.06 * i, 0.36 * Math.sin(i * 2.4), OWN, PART.bloom); // prettier-ignore
    return m;
  },
  [THING.kennel]: () =>
    new Model()
      .box(0, 0, 0, 0.9, 0.6, 0.7, WOOD)
      .box(0.44, 0.08, 0, 0.04, 0.4, 0.32, DARK)
      .put(new THREE.CylinderGeometry(0.5, 0.5, 0.95, 3, 1).rotateZ(Math.PI / 2), 0, 0.72, 0, [0.28, 0.09, 0.06]),
  [THING.bikes]: () => {
    const m = new Model();
    for (let i = 0; i < 5; i++) m.put(new THREE.TorusGeometry(0.36, 0.022, 4, 12, Math.PI), 0, 0, -0.9 + 0.45 * i, STEEL);
    return m;
  },
  [THING.carpet]: () => new Model().rod(0, 0, -0.9, 1.7, 0.035, STEEL).rod(0, 0, 0.9, 1.7, 0.035, STEEL).box(0, 1.66, 0, 0.06, 0.06, 1.9, STEEL),
}; // prettier-ignore

/** The kinds drawn as instances. */
export const DRAWN: readonly number[] = [...Object.keys(MAKE).map(Number), THING.car];

const made = new Map<number, THREE.BufferGeometry>();
/** `form`: which car. */
export function thingGeometry(kind: number, form = 0): THREE.BufferGeometry | null {
  const key = kind + 100 * form;
  let g = made.get(key);
  if (!g && kind === THING.car) made.set(key, (g = shareCorners(parked(CARS[form]!))));
  if (!g) {
    const m = MAKE[kind];
    if (!m) return null;
    made.set(key, (g = shareCorners(m().build())));
  }
  return g;
}
