// The zoo's own buildings of posts and planks: the entrances, the seats before the sea lions, the building site of
// Arktida.
import type { GroundAt } from './barriers';
import { hash, MAT, type Solid, type V3 } from './build';
import { inRing, middle, type ZooFile } from './data';
import { roof } from './furniture';
import { facing } from './still';

const TIMBER = 0x7a5d40;

/** An entrance: a timber portal with a shingle roof, two ticket booths and turnstiles under it. */
export function arch(S: Solid, zoo: ZooFile, e: ZooFile['entrances'][number], g: GroundAt): void {
  const a = facing(zoo, e);
  const [fx, fz] = [Math.cos(a), Math.sin(a)];
  const y = g(e.x, e.z);
  const p = (along: number, side: number, h = 0): V3 => [
    e.x + fx * along - fz * side,
    y + h,
    e.z + fz * along + fx * side,
  ];
  S.paint(TIMBER, MAT.wood);
  for (const side of [-4.6, 4.6])
    for (const along of [-1.2, 1.2]) S.pole(p(along, side, -0.5), p(along, side, 3.4), 0.17, 0.16, 8);
  for (const along of [-1.2, 1.2]) S.pole(p(along, -5.2, 3.35), p(along, 5.2, 3.35), 0.16, 0.16, 8);
  S.board(p(0, -2.6), p(0, 2.6), 3.4, 4.9, 0.14); // behind the writing
  S.paint(0x6a5540, MAT.thatch);
  roof(S, e.x, y + 4.95, e.z, a + Math.PI / 2, 6.6, 1.5, 0.45);
  for (const side of [-3.4, 3.4]) {
    S.paint(0x8b6b49, MAT.wood);
    const q = p(0, side);
    S.box(q[0], y, q[2], a, 1.7, 2.35, 1.5);
    S.paint(0x4a5d5c, MAT.steel, 0.8);
    const w = p(-0.87, side);
    S.box(w[0], y + 1.05, w[2], a, 0.05, 0.85, 1.05);
  }
  S.paint(0x9aa09d, MAT.steel);
  for (const side of [-1.8, -0.6, 0.6, 1.8]) {
    S.pole(p(0, side, -0.1), p(0, side, 1.02), 0.05, 0.05, 6);
    S.pole(p(0, side, 0.98), p(0, side + 0.62, 0.92), 0.018, 0.018, 4);
    S.pole(p(0, side, 0.94), p(0.28, side + 0.36, 0.5), 0.018, 0.018, 4);
  }
}

type Task = [x: number, z: number, (S: Solid) => void];

export function extras(zoo: ZooFile, g: GroundAt): Task[] {
  const out: Task[] = [];
  for (const e of zoo.enclosures) {
    const [mx, mz] = middle(e.ring);
    if (e.has.site) out.push([mx, mz, (S) => site(S, e.ring, g)]);
    if (e.has.stand && e.look.length) out.push([mx, mz, (S) => stand(S, e.look, g)]);
  }
  return out;
}

/** Earth dug out, piles of bricks and boards, a cabin, a digger; no building, since none stands yet. */
function site(S: Solid, ring: readonly number[], g: GroundAt): void {
  // inside the hoarding, as far apart as it allows
  const xs = ring.filter((_, i) => !(i % 2));
  const zs = ring.filter((_, i) => i % 2);
  const free: V3[] = [];
  for (let px = Math.min(...xs) + 2; px < Math.max(...xs); px += 3)
    for (let pz = Math.min(...zs) + 2; pz < Math.max(...zs); pz += 3)
      if ([-3, 0, 3].every((d) => inRing(ring, px + d, pz) && inRing(ring, px, pz + d)))
        free.push([px, 0, pz]);
  if (free.length < 4) return;
  const used: V3[] = [];
  const at = (): V3 => {
    let best = free[0]!;
    let far = -1;
    for (const p of free) {
      const d = Math.min(30, ...used.map((q) => Math.hypot(p[0] - q[0], p[2] - q[2]))) + hash(p[0], p[2]);
      if (d > far) [far, best] = [d, p];
    }
    used.push(best);
    return [best[0], g(best[0], best[2]), best[2]];
  };
  const d = at();
  const c = at();
  for (let i = 0; i < 6; i++) {
    const q = at();
    S.paint(0x6b563c, MAT.rock, 0.85 + 0.25 * hash(i, 1));
    S.boulder(q[0], q[1] - 0.6, q[2], 1.6 + 1.1 * hash(i), i, 0.5, 1.4);
  }
  for (let i = 0; i < 4; i++) {
    const q = at();
    S.paint(i % 2 ? 0xa9583c : 0xb89a6a, i % 2 ? MAT.stone : MAT.wood);
    S.box(q[0], q[1], q[2], i, 2.2, 0.8, 1.1);
  }
  S.paint(0x3f6b86, MAT.steel);
  S.box(c[0], c[1], c[2], 0.4, 6, 2.6, 2.4);
  // a digger at rest
  S.paint(0x2b2b28, MAT.steel);
  for (const v of [-0.95, 0.95]) S.box(d[0] + v * 0.4, d[1], d[2] + v, 0.4, 3.4, 0.75, 0.5);
  S.paint(0xd8a021, MAT.plain);
  S.box(d[0], d[1] + 0.8, d[2], 0.4, 2.7, 1.1, 2.2);
  S.box(d[0] + 0.5, d[1] + 1.9, d[2] - 0.5, 0.4, 1.1, 0.95, 1.0);
  S.pole([d[0] + 1.2, d[1] + 1.5, d[2] + 0.5], [d[0] + 3.6, d[1] + 3.9, d[2] + 1.5], 0.22, 0.16, 5);
  S.pole([d[0] + 3.6, d[1] + 3.9, d[2] + 1.5], [d[0] + 5.2, d[1] + 0.9, d[2] + 2.2], 0.16, 0.13, 5);
  S.box(d[0] + 5.2, d[1] + 0.25, d[2] + 2.2, 0.4, 0.8, 0.7, 1.0);
}

/** Rows of benches rising behind the places where one looks in. */
function stand(S: Solid, look: readonly (readonly number[])[], g: GroundAt): void {
  const l = look.slice(Math.floor(look.length * 0.2), Math.ceil(look.length * 0.8));
  for (const [i, p] of l.entries()) {
    const [x, z, a] = p as [number, number, number];
    for (let row = 0; row < 3; row++) {
      const back = 1.7 + row * 0.95;
      const [px, pz] = [x - Math.cos(a) * back, z - Math.sin(a) * back];
      S.paint(TIMBER, MAT.wood, 0.95 + 0.12 * hash(i, row));
      S.box(px, g(px, pz) + 0.32 + row * 0.3, pz, a + Math.PI / 2, 1.5, 0.09, 0.42);
      S.paint(0x8a857a, MAT.concrete);
      S.box(px, g(px, pz) - 0.2, pz, a + Math.PI / 2, 1.5, 0.5 + row * 0.3, 0.3);
    }
  }
}
