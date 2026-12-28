// Those who never leave their place at a market: behind the counters, at the beer tables, before a stage.
import type { Fair } from '../../core/fairs';
import { hash } from '../fx/crowd-util';

const SEAT_AT = 0.62;

/** Calls `post` for each of them, in the order of the list: keepers, `sits` at tables, those who stand. */
export function posts(
  f: Fair,
  seed: number,
  sits: number,
  post: (x: number, z: number, h: number, pose: number, rank: number, lift?: number) => void,
): void {
  const S = f.stalls ?? [];
  const T = f.tables ?? [];
  const P = f.stand ?? [];
  for (let k = 0; k * 3 < S.length; k++) {
    const a = S[k * 3 + 2]!;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const carp = f.kind === 'carp';
    const ahead = carp ? 0.2 : 0.3;
    const side = carp ? 2.3 : (hash(seed * 1000 + k, 1) - 0.5) * 0.9;
    post(S[k * 3]! + c * ahead - s * side, S[k * 3 + 1]! + s * ahead + c * side, a, 1, 0, carp ? 0 : 0.1);
  }
  for (let q = 0; q < sits; q++) {
    const k = Math.floor(q / 6);
    const a = T[k * 3 + 2]!;
    const u = ((q % 3) - 1) * 0.62;
    const v = q % 6 < 3 ? -SEAT_AT : SEAT_AT;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const face = a + (q % 6 < 3 ? 1 : -1) * (Math.PI / 2);
    post(T[k * 3]! + c * u - s * v, T[k * 3 + 1]! + s * u + c * v, face, 2, hash(seed * 1000 + 700 + q, 60));
  }
  for (let k = 0; k * 2 < P.length; k++) {
    const id = seed * 1000 + 5000 + k;
    const x = P[k * 2]! + (hash(id, 1) - 0.5) * 0.6;
    const z = P[k * 2 + 1]! + (hash(id, 2) - 0.5) * 0.6;
    const st = f.stage?.[0];
    const h = st ? Math.atan2(st[1] - z, st[0] - x) : Math.atan2(f.z - z, f.x - x);
    post(x, z, h + (hash(id, 3) - 0.5) * 1.2, hash(id, 4) < 0.06 ? 7 : 1, hash(id, 5) * 0.9);
  }
}
