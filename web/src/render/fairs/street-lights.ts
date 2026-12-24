// Festive lights over the listed streets and on their trees (fairs.json `garlands`), built in chunks near the
// camera once the ground under them is known.
import * as THREE from 'three';
import type { Garlands } from '../../core/fairs';
import { Bulbs, garland, woundTree } from './lights';

const CHUNK_M = 260;
/** Chunks are built within this distance of the camera, and drawn a little further (m). */
const NEAR_M = 900;
const FAR_M = 1300;
/** The wires are thinner than a pixel past this (m). */
const WIRE_M = 650;
const FADE_S = 2;
const RETRY_S = 0.5;

interface Chunk {
  x: number;
  z: number;
  rows: number[];
  trees: number[];
  bulbs: Bulbs | null;
  points: THREE.Points | null;
  wires: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> | null;
  /** 0–1: faded in since it was built. */
  up: number;
  /** Seconds until its ground is asked for again. */
  wait: number;
}

export class StreetLights {
  private readonly chunks: Chunk[] = [];
  private readonly hex: number[];
  private up = 0;
  private lit = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly g: Garlands,
    private readonly ground: (x: number, z: number) => number,
  ) {
    this.hex = g.colours.map((c) => Number.parseInt(c.slice(1), 16));
    const by = new Map<string, Chunk>();
    const put = (x: number, z: number, row: number, tree: number): void => {
      const i = Math.floor(x / CHUNK_M);
      const j = Math.floor(z / CHUNK_M);
      let c = by.get(`${i},${j}`);
      if (!c) {
        c = { x: (i + 0.5) * CHUNK_M, z: (j + 0.5) * CHUNK_M, rows: [], trees: [], bulbs: null, points: null, wires: null, up: 0, wait: 0 }; // prettier-ignore
        by.set(`${i},${j}`, c);
        this.chunks.push(c);
      }
      if (row >= 0) c.rows.push(row);
      if (tree >= 0) c.trees.push(tree);
    };
    g.rows.forEach((r, k) => put((r[0]! + r[2]!) / 2, (r[1]! + r[3]!) / 2, k, -1));
    g.trees.forEach((t, k) => put(t[0]!, t[1]!, -1, k));
  }

  /** `stands`: the strings hang there (their season); `open`: they are lit. */
  update(dt: number, stands: boolean, open: boolean, eye: THREE.Vector3): void {
    const ease = (v: number, to: number): number =>
      v + Math.sign(to - v) * Math.min(Math.abs(to - v), dt / FADE_S);
    this.up = ease(this.up, stands ? 1 : 0);
    this.lit = ease(this.lit, open ? 1 : 0);
    for (const c of this.chunks) {
      const d = Math.hypot(eye.x - c.x, eye.z - c.z);
      if (!c.points && this.up > 0 && d < NEAR_M && (c.wait -= dt) <= 0) {
        c.wait = RETRY_S;
        if (this.known(c)) this.build(c);
      }
      if (!c.points) continue;
      c.up = Math.min(1, c.up + dt / FADE_S);
      const near = d < FAR_M;
      const thin = this.up * c.up * Math.min(1, Math.max(0, (WIRE_M - d) / 200));
      c.points.visible = near && this.lit > 0;
      c.wires!.visible = thin > 0;
      c.wires!.material.opacity = 0.8 * thin;
      c.bulbs!.on.value = this.lit * c.up * Math.min(1, Math.max(0, (FAR_M - d) / 250));
    }
  }

  /** Whether the ground under all of it is there (its tiles are loaded). */
  private known(c: Chunk): boolean {
    for (const k of c.rows) {
      const r = this.g.rows[k]!;
      if (!Number.isFinite(this.ground((r[0]! + r[2]!) / 2, (r[1]! + r[3]!) / 2))) return false;
    }
    for (const k of c.trees) {
      const t = this.g.trees[k]!;
      if (!Number.isFinite(this.ground(t[0]!, t[1]!))) return false;
    }
    return true;
  }

  private build(c: Chunk): void {
    const b = new Bulbs();
    const wire: number[] = [];
    for (const k of c.rows) {
      const [x0, z0, x1, z1, h, form, col] = this.g.rows[k]! as [number, number, number, number, number, number, number]; // prettier-ignore
      const y = this.ground((x0 + x1) / 2, (z0 + z1) / 2);
      garland(b, wire, { x0, z0, x1, z1, y: y + h, form, hex: this.hex[col]! }, k);
    }
    for (const k of c.trees) {
      const [x, z, h, col] = this.g.trees[k]! as [number, number, number, number];
      const y = this.ground(x, z);
      woundTree(b, x, y, z, h, this.hex[col]!);
    }
    c.bulbs = b;
    c.points = b.build('street-lights');
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    c.wires = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: 0x33363b, transparent: true, opacity: 0 }),
    );
    c.wires.name = 'street-wires';
    c.wires.matrixAutoUpdate = false;
    this.scene.add(c.points, c.wires);
  }

  dispose(): void {
    for (const c of this.chunks) {
      for (const o of [c.points, c.wires]) {
        o?.removeFromParent();
        o?.geometry.dispose();
      }
      (c.points?.material as THREE.Material | undefined)?.dispose();
      c.wires?.material.dispose();
    }
  }
}
