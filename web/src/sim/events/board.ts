// The event board (M6): every event system (fire, flood, outage, closures by demonstrations…) keeps
// its active events here as plain rows, and the core sends them to the main thread in a snapshot
// whenever they changed (at most every EVENTS_EVERY ticks): the event list, the effects (flames,
// smoke) and the damaged-building tint all read them. Sparse: a handful of rows, rarely changing.
import type { SimEvent } from '../protocol';

export class EventBoard {
  private readonly rows_ = new Map<number, SimEvent>();
  private nextId = 1;
  /** Bumped on every change. */
  rev = 0;

  /** A new event id (events of every kind share one sequence). */
  newId(): number {
    return this.nextId++;
  }

  set(e: SimEvent): void {
    this.rows_.set(e.id, e);
    this.rev++;
  }

  remove(id: number): void {
    if (this.rows_.delete(id)) this.rev++;
  }

  get(id: number): SimEvent | undefined {
    return this.rows_.get(id);
  }

  /** A copy of the rows to send (structured clone copies them again; this keeps the board's own). */
  list(): SimEvent[] {
    return Array.from(this.rows_.values(), (e) => ({ ...e, items: e.items.slice() }));
  }

  /** The rows themselves (read only: peds/gather.ts), no copy. */
  rows(): IterableIterator<SimEvent> {
    return this.rows_.values();
  }

  get size(): number {
    return this.rows_.size;
  }
}
