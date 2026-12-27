// The animals one can click, open the card of, and follow: birds, squirrels, coypu, and the dogs of the people. An id
// says which: "bird:<flock>:<which>", "squirrel:<n>", "coypu:<n>", "dog:<agent id of its owner>".
import type * as THREE from 'three';
import type { AnimalDoing, AnimalNow } from '../../core/animal-profiles';
import { BIRD, type BirdPose } from '../../core/birds';
import type { AnimalsLayer } from '../animals/layer';
import type { Companions } from '../agents/companions';
import type { BirdsLayer } from '../birds/layer';

const REACH_M = 140;
/** Room for a pointer: this share of the distance, and at least so much (m). */
const SLACK = 0.007;
const LEAST_M = 0.3;

export class Wild {
  private readonly o: BirdPose = { x: 0, y: 0, z: 0, h: 0, open: 0, beat: 0, bank: 0 };

  constructor(
    private readonly animals: AnimalsLayer,
    private readonly birds: BirdsLayer,
    private readonly dogs: () => Companions | null,
  ) {}

  /** The animal nearest to the ray. */
  readonly pick = (ray: THREE.Ray): { id: string; distance: number } | null => {
    let best: { id: string; distance: number } | null = null;
    let miss = Infinity;
    const { origin: o, direction: d } = ray;
    const at = (id: string, x: number, y: number, z: number, size: number): void => {
      const t = (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z;
      if (!(t > 0) || t > REACH_M) return;
      const off = Math.hypot(o.x + d.x * t - x, o.y + d.y * t - y, o.z + d.z * t - z);
      if (off > Math.max(LEAST_M, size / 2) + SLACK * t || off >= miss) return;
      miss = off;
      best = { id, distance: t };
    };
    this.birds.flocks.forEach((F, k) => {
      if (!F.placed || Math.hypot(F.x - o.x, F.z - o.z) > REACH_M + F.f.air + F.f.r) return;
      for (let i = 0; i < F.f.n; i++)
        if (F.up[i]! > 0.5 && F.pose(i, this.o)) at(`bird:${k}:${i}`, this.o.x, this.o.y, this.o.z, BIRD[F.f.species].length); // prettier-ignore
    });
    this.animals.all.forEach((a, i) => {
      if (a.on > 0.5) at(`${a.kind}:${i}`, a.at[0], a.at[1] + 0.12, a.at[2], a.kind === 'coypu' ? 0.6 : 0.3);
    });
    const D = this.dogs();
    if (D) for (let i = 0; i < D.dogs.n; i++) at(`dog:${D.dogOwner[i]}`, D.dogAt[3 * i]!, D.dogAt[3 * i + 1]! + 0.35, D.dogAt[3 * i + 2]!, 0.8); // prettier-ignore
    return best;
  };

  /** Where it is and what it does now; null: it is not there (any more). */
  readonly at = (id: string): AnimalNow | null => {
    const [kind, a, b] = id.split(':') as [string, string, string | undefined];
    if (kind === 'bird') {
      const F = this.birds.flocks[+a];
      const { o } = this;
      if (!F?.placed || !(F.up[+b!]! > 0.02) || !F.pose(+b!, o)) return null;
      const doing: AnimalDoing =
        o.open >= 1 ? (o.beat > 1.1 ? 'takesOff' : o.beat > 0.5 ? 'flies' : 'glides') : o.open > 0 ? 'dries' : F.f.rest === 'water' ? 'swims' : F.f.rest === 'weir' ? 'stands' : 'pecks'; // prettier-ignore
      return { species: F.f.species, x: o.x, y: o.y, z: o.z, doing, others: F.up.reduce((n, u) => n + (u > 0.5 ? 1 : 0), -1) }; // prettier-ignore
    }
    if (kind === 'dog') {
      const D = this.dogs();
      for (let i = 0; D && i < D.dogs.n; i++) {
        if (D.dogOwner[i] !== +a) continue;
        const doing = D.dogGait[i]! > 0.35 ? 'trots' : 'sniffs';
        return { species: 'dog', x: D.dogAt[3 * i]!, y: D.dogAt[3 * i + 1]!, z: D.dogAt[3 * i + 2]!, doing, others: 0 }; // prettier-ignore
      }
      return null;
    }
    const A = this.animals.all[+a];
    if (!A || A.on <= 0.02) return null;
    return { species: A.kind, x: A.at[0], y: A.at[1], z: A.at[2], doing: A.doing, others: 0 };
  };
}
