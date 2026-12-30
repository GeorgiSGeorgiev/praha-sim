// While the city is loading, a computer without a strong graphics chip spent nearly all its time drawing pictures that
// nobody can use yet (1.5 s each in software, 35 of them before the first complete one, 2026-12-30), and the tiles
// waited. So where a picture takes long, only a part of the time goes to drawing until the city can be used.

/** A picture that takes longer than this (ms) is slow … */
export const SLOW_MS = 300;
/** … and is then left standing for so many times what it took. */
export const REST = 3;

export class LoadPace {
  private drew = false;
  private drewAt = 0;
  private free = -Infinity;

  /** Draw this frame? Ask once a frame (`now`: its time, ms), until the city is loaded. */
  draws(now: number): boolean {
    // (what a picture took shows in how late the next frame comes)
    if (this.drew) {
      const took = now - this.drewAt;
      this.free = took > SLOW_MS ? now + REST * took : now;
    }
    this.drew = now >= this.free;
    if (this.drew) this.drewAt = now;
    return this.drew;
  }
}
