// How far each ladder truck's ladder is up and out (0–1), from the sim's phase in its agent flags
// (FLAG_LADDER_RAISING / FLAG_LADDER_LOWERING on KIND.ladderUp, traffic/scenes.ts): it goes up over
// LADDER_RAISE_S and down over LADDER_LOWER_S agent seconds, and otherwise moves to fully up, so a
// truck first seen mid-way never jumps.
// The ladder itself is drawn by render/fx/ladder-layer.ts.
import {
  FLAG_LADDER_LOWERING,
  FLAG_LADDER_RAISING,
  LADDER_LOWER_S,
  LADDER_RAISE_S,
} from '../../sim/protocol';

/** Ladders not seen for this many frames are forgotten. */
const FORGET_FRAMES = 600;

export class LadderMotion {
  private readonly level = new Map<number, number>();
  private readonly seen = new Map<number, number>();
  private frame = 0;

  /** Call once a frame before the agents, with the agent seconds the frame covers. */
  begin(agentDt: number): void {
    this.frame++;
    this.dt = agentDt;
    if (this.frame % FORGET_FRAMES === 0)
      for (const [id, f] of this.seen)
        if (this.frame - f > FORGET_FRAMES) {
          this.seen.delete(id);
          this.level.delete(id);
        }
  }

  private dt = 0;

  /** How far agent `id`'s ladder is up (0–1; 0 when it is not drawn). */
  at(id: number): number {
    return this.level.get(id) ?? 0;
  }

  /** Moves the ladder of agent `id` with agent flags `fl` (a ladder at work) for this frame. */
  move(id: number, fl: number): void {
    const lowering = (fl & FLAG_LADDER_LOWERING) !== 0;
    const raising = (fl & FLAG_LADDER_RAISING) !== 0;
    let v = this.level.get(id) ?? (raising ? 0 : 1);
    if (this.seen.get(id) !== this.frame) {
      v = lowering ? Math.max(0, v - this.dt / LADDER_LOWER_S) : Math.min(1, v + this.dt / LADDER_RAISE_S);
      this.level.set(id, v);
      this.seen.set(id, this.frame);
    }
  }
}
