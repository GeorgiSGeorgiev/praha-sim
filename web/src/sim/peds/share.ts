// Whose streets the people go to when there may not be as many as the city would have: those near the camera first,
// where one sees them, the far ones thinned the more the smaller their people are drawn (user 2026-12-28: with the
// same share for all, Charles Bridge right before the camera had a tenth of its people).

/** Up to here streets are equal (m from the camera, height counted); beyond, a street's weight falls with the square. */
const NEAR_M = 160;
/** Rings of distance, each this much wider than the one before it. */
const RINGS = 24;
const GROW = 1.15;
const LOG_GROW = Math.log(GROW);

export class PeopleShare {
  private readonly want = new Float64Array(RINGS);
  private readonly part = new Float32Array(RINGS).fill(1);

  private static ring(d2: number): number {
    if (d2 <= NEAR_M * NEAR_M) return 0;
    return Math.min(RINGS - 1, 1 + Math.floor(Math.log(Math.sqrt(d2) / NEAR_M) / LOG_GROW));
  }

  clear(): void {
    this.want.fill(0);
  }

  /** A street wants `people`, at the square of this distance (m²). */
  add(d2: number, people: number): void {
    this.want[PeopleShare.ring(d2)]! += people;
  }

  /** Shares out `room` people. */
  solve(room: number): void {
    const { want, part } = this;
    let left = Math.max(0, room);
    let [all, first] = [0, 0];
    for (let r = 0; r < RINGS; r++) all += want[r]! * weight(r);
    // streets that get all they want leave the rest to the others (their weights fall with the ring)
    while (first < RINGS && all > 0 && (left / all) * weight(first) >= 1) {
      left -= want[first]!;
      all -= want[first]! * weight(first);
      part[first++] = 1;
    }
    for (let r = first; r < RINGS; r++) part[r] = all > 1e-6 ? Math.min(1, (left / all) * weight(r)) : 1;
  }

  /** The part (0 – 1) of its people that a street at this distance gets. */
  at(d2: number): number {
    return this.part[PeopleShare.ring(d2)]!;
  }
}

function weight(ring: number): number {
  return ring ? GROW ** (-2 * (ring - 1)) : 1;
}
