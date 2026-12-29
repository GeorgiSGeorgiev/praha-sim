// The keepers: they come in at the gate of an enclosure whose animals are harmless, walk to a place that is free, rake
// or lay out food and go out again; at the feeding times of the programme one stands before the visitors. No three.js.
import { Rng } from '../../core/rng';
import type { Herd } from './herd';

/** With these a keeper works in the same yard; the others are shut in first, which is not shown. */
const HARMLESS = new Set(
  'antelope goat sheep llama deer goose duck flamingo pelican ibis crane stork penguin kangaroo capybara tortoise lemur chicken peafowl pig meerkat rodent wombat secretary parrot songbird vulture'.split(
    ' ',
  ),
);
const WALK = 1.1;
const FADE_S = 1;

export interface Keeper {
  id: number;
  x: number;
  z: number;
  heading: number;
  shown: number;
  doing: 'walks' | 'works' | 'talks';
  walking: boolean;
}
interface Job extends Keeper {
  herd: Herd;
  gate: readonly [number, number, number];
  to: [number, number];
  back: boolean;
  left: number;
}

export class Keepers {
  readonly jobs: Job[] = [];
  private readonly yards: Herd[];
  private readonly rng: Rng;
  private next = 5;
  private count = 0;

  constructor(herds: readonly Herd[], seed: number) {
    this.rng = new Rng(seed);
    this.yards = herds.filter(
      (h) => h.e.gates.length && h.animals.length && h.animals.every((a) => HARMLESS.has(a.row.form)),
    );
  }

  /** `near`: whether somebody could see it; `work`: 0–1, how many are at work at this hour. */
  update(dt: number, work: number, near: (h: Herd) => boolean): void {
    this.next -= dt;
    if (this.next < 0 && this.jobs.length < 6 * work) {
      this.next = 8 + 20 * this.rng.next();
      this.start(near);
    }
    for (let i = this.jobs.length - 1; i >= 0; i--) if (!this.step(this.jobs[i]!, dt)) this.jobs.splice(i, 1);
  }

  private start(near: (h: Herd) => boolean): void {
    const list = this.yards.filter((h) => near(h) && !this.jobs.some((j) => j.herd === h));
    const herd = list[Math.floor(this.rng.next() * list.length)];
    if (!herd) return;
    const gate = herd.e.gates[Math.floor(this.rng.next() * herd.e.gates.length)]!;
    const spot = herd.spotFrom(gate[0], gate[1], 14);
    if (!spot) return;
    herd.guest = { x: gate[0], z: gate[1], tx: spot[0], tz: spot[1] };
    this.jobs.push({
      id: 90001 + 17 * this.count++, herd, gate, to: spot, back: false, left: 25 + 40 * this.rng.next(),
      x: gate[0], z: gate[1], heading: Math.atan2(spot[1] - gate[1], spot[0] - gate[0]), shown: 0, doing: 'walks', walking: true,
    }); // prettier-ignore
  }

  private step(j: Job, dt: number): boolean {
    const [tx, tz] = j.back ? [j.gate[0], j.gate[1]] : j.to;
    const d = Math.hypot(tx - j.x, tz - j.z);
    const going = j.doing === 'walks';
    j.walking = going && d > 0.05;
    const gone = j.back && d < 0.9;
    j.shown = Math.min(1, Math.max(0, j.shown + (gone ? -dt : dt) / FADE_S));
    if (going && d > 0.02) {
      const k = Math.min(1, (WALK * dt) / d);
      j.x += (tx - j.x) * k;
      j.z += (tz - j.z) * k;
      return true;
    }
    if (j.back) {
      if (j.shown > 0) return true;
      j.herd.guest = null;
      return false;
    }
    j.doing = 'works';
    j.left -= dt;
    if (j.left < 0) {
      j.back = true;
      j.doing = 'walks';
      j.heading = Math.atan2(j.gate[1] - j.z, j.gate[0] - j.x);
    }
    return true;
  }
}

/** Where the keeper stands who tells about the animals: among the middle viewpoints, facing the visitors. */
export function talkSpot(look: readonly (readonly number[])[]): [number, number, number] | null {
  const p = look[Math.floor(look.length / 2)];
  return p ? [p[0]! - 0.2 * Math.cos(p[2]!), p[1]! - 0.2 * Math.sin(p[2]!), p[2]! + Math.PI] : null;
}
