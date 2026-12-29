// Goes with a person, a vehicle or an animal (M9 part 8): finds it every frame, knows its way ahead from the
// simulation, and moves the camera as core/chase.ts plans it. The user ends it by a press, Esc, a drag or a key; when
// the followed one goes in, underground or out of the area, the camera stays where it is and says so.
import { Chase, type ChaseStyle, type Followed } from '../../core/chase';
import { isPedKind, KIND, kindLook } from '../../sim/kinds';
import { FLAG_LEAVING, FLAG_UNDERGROUND } from '../../sim/protocol';
import { slotOf, standsAt } from '../agents/pick-person';
import type { SimClient } from '../agents/sim-client';
import type { CameraRig } from '../camera';
import { uTreeClear } from '../trees/tree-look';
import type { RoofField } from './roof-field';

/** Who is followed: an agent of the simulation, or an animal (render/follow/wild.ts). */
export interface FollowRef {
  agent?: number;
  animal?: string;
  /** Somebody at a market (render/fairs/visitors.ts). */
  folk?: string;
}
export type LostWhy = 'gone' | 'under' | 'edge';
export interface FollowState {
  ref: FollowRef | null;
  /** Why the last one was let go, if not by the user. */
  lost: LostWhy | null;
}
export interface AnimalSpot {
  x: number;
  y: number;
  z: number;
}

const ASK_MS = 1000;
/** Not seen for so long (s): it is gone. */
const LOST_S = 0.7;
/** Leaves dissolve this much before the followed one (share of the distance to it). */
const LEAVES = 0.85;
const DRAG_PX = 6;
const MOVES = /^(Arrow(Up|Down|Left|Right)|[wasdqerf]|Page(Up|Down))$/i;

/** How something of this kind is followed. */
export function styleOf(kind: number): ChaseStyle {
  const look = kindLook(kind);
  if (isPedKind(kind) && kind < KIND.motorcycle) return { dist: 9.5, pitch: 0.34, high: 1.35, turns: true };
  const long = Math.min(24, look.length);
  return { dist: 9 + 1.75 * long, pitch: 0.36, high: look.height * 0.55, turns: true };
}
const ANIMAL: ChaseStyle = { dist: 6, pitch: 0.42, high: 0.3, turns: false };
/** (birds in the air need room to be seen in) */
const BIRD: ChaseStyle = { dist: 13, pitch: 0.3, high: 0.1, turns: false };

export class Follow {
  state: FollowState = { ref: null, lost: null };
  private readonly listeners: ((s: FollowState) => void)[] = [];
  private chase: Chase | null = null;
  private readonly f: { x: number; y: number; z: number; way: number[] } = { x: 0, y: 0, z: 0, way: [] };
  private line: number[] = [];
  private asked = 0;
  private slot = -1;
  private missed = 0;
  private flags = 0;
  private press: { x: number; y: number } | null = null;
  reducedMotion = false;

  constructor(
    private readonly rig: CameraRig,
    private readonly sim: SimClient,
    private readonly roofs: RoofField,
    private readonly ground: (x: number, z: number) => number,
    private readonly animalAt: (id: string) => AnimalSpot | null,
    private readonly folkAt: (id: string) => AnimalSpot | null,
    private readonly inside: (x: number, z: number) => boolean,
    private readonly canvas: HTMLCanvasElement,
  ) {
    canvas.addEventListener('pointerdown', this.onDown, true);
    canvas.addEventListener('pointermove', this.onMove, true);
    canvas.addEventListener('pointerup', this.onUp, true);
    canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    canvas.addEventListener('keydown', this.onKey, true);
  }

  onChange(cb: (s: FollowState) => void): void {
    this.listeners.push(cb);
  }

  get on(): boolean {
    return this.chase !== null;
  }
  /** The camera's plan (tests). */
  get plan(): Chase | null {
    return this.chase;
  }
  /** Where the followed one is (tests). */
  get at(): Followed {
    return this.f;
  }

  start(ref: FollowRef): boolean {
    this.slot = -1;
    this.line = [];
    this.f.way = [];
    this.asked = this.missed = 0;
    if (!this.find(ref)) return false;
    const style = ref.animal
      ? ref.animal.startsWith('bird')
        ? BIRD
        : ANIMAL
      : styleOf(ref.folk ? KIND.ped : this.sim.kind[this.slot]!);
    this.chase = new Chase(
      style,
      this.f,
      this.rig.hold(() => this.stop()),
      this.reducedMotion,
    );
    this.tell({ ref, lost: null });
    return true;
  }

  stop(lost: LostWhy | null = null): void {
    if (!this.chase) return;
    const [vx, , vz] = this.chase.speed;
    this.chase = null;
    this.rig.release(vx, vz);
    this.tell({ ref: null, lost });
  }

  private tell(s: FollowState): void {
    this.state = s;
    for (const cb of this.listeners) cb(s);
  }

  /** Puts the place of `ref` into f; false: not to be seen now. */
  private find(ref: FollowRef): boolean {
    const { f, sim } = this;
    if (ref.animal || ref.folk) {
      const a = ref.animal ? this.animalAt(ref.animal) : this.folkAt(ref.folk!);
      if (!a) return false;
      [f.x, f.y, f.z] = [a.x, a.y, a.z];
      return true;
    }
    const id = ref.agent ?? 0;
    if (this.slot < 0 || sim.id[this.slot] !== id) this.slot = slotOf(sim, id);
    const s = this.slot;
    if (s < 0) return false;
    this.flags = sim.flags[s]!;
    if (this.flags & (FLAG_UNDERGROUND | FLAG_LEAVING)) return false;
    f.x = sim.pos[4 * s]!;
    f.z = sim.pos[4 * s + 2]!;
    const y = standsAt(sim, s, this.ground);
    if (Number.isFinite(y)) f.y = y;
    return true;
  }

  /** Every frame, after the agents have moved. */
  update(now: number, dt: number): void {
    const { chase, f, rig } = this;
    // leaves before the lens dissolve, and come back when it is over
    const clear = chase ? chase.away * LEAVES : 0;
    uTreeClear.value += (clear - uTreeClear.value) * Math.min(1, dt * 2.5);
    if (uTreeClear.value < 0.05) uTreeClear.value = 0;
    const ref = this.state.ref;
    if (!chase || !ref) return;
    if (this.find(ref)) this.missed = 0;
    else if ((this.missed += dt) > LOST_S) {
      this.stop(this.flags & FLAG_UNDERGROUND ? 'under' : this.inside(f.x, f.z) ? 'gone' : 'edge');
      return;
    }
    if (ref.agent && now - this.asked > ASK_MS) this.ask(now, ref.agent);
    this.trim();
    chase.step(Math.min(dt, 0.1), f, this.roofs.at);
    rig.place(chase.pos, chase.at);
  }

  private ask(now: number, id: number): void {
    this.asked = now;
    const what = isPedKind(this.sim.kind[this.slot]!) ? 'who' : 'vehicle';
    void this.sim.query(`${what}:${id}`).then((j) => {
      if (this.state.ref?.agent !== id) return;
      this.line = (j as { way?: number[] } | null)?.way ?? [];
    });
  }

  /** What of the way is still ahead: from the end of the piece they are on. */
  private trim(): void {
    const { line, f } = this;
    let best = Infinity;
    let from = 0;
    for (let i = 0; i + 5 < line.length && i < 60; i += 3) {
      const [ax, az, bx, bz] = [line[i]!, line[i + 2]!, line[i + 3]!, line[i + 5]!];
      const l = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((f.x - ax) * (bx - ax) + (f.z - az) * (bz - az)) / l));
      const d = Math.hypot(ax + (bx - ax) * t - f.x, az + (bz - az) * t - f.z);
      if (d < best - 0.01) [best, from] = [d, i + 3];
    }
    f.way = best < 25 ? line.slice(from, from + 90) : [];
  }

  private readonly onDown = (e: PointerEvent): void => {
    this.press = this.on ? { x: e.clientX, y: e.clientY } : null;
  };
  private readonly onUp = (): void => {
    this.press = null;
  };
  /** A drag takes the camera back into the user's hand, and goes on as the drag it is. */
  private readonly onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || !this.on || Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_PX) return;
    this.press = null;
    const button = e.buttons & 2 ? 2 : e.buttons & 4 ? 1 : 0;
    this.stop();
    const { pointerId, pointerType, clientX, clientY, buttons, isPrimary } = e;
    const { ctrlKey, shiftKey, metaKey } = e;
    this.canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId, pointerType, clientX, clientY, button, buttons, isPrimary, ctrlKey, shiftKey, metaKey, bubbles: true, cancelable: true })); // prettier-ignore
  };
  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.chase) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.chase.zoom(Math.exp(Math.max(-1, Math.min(1, e.deltaY / 400))));
  };
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.on || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=' || e.key === '-') {
      this.chase!.zoom(e.key === '-' ? 1.15 : 1 / 1.15);
      e.stopImmediatePropagation();
    } else if (MOVES.test(e.key)) this.stop();
  };

  dispose(): void {
    uTreeClear.value = 0;
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown, true);
    c.removeEventListener('pointermove', this.onMove, true);
    c.removeEventListener('pointerup', this.onUp, true);
    c.removeEventListener('wheel', this.onWheel, true);
    c.removeEventListener('keydown', this.onKey, true);
  }
}
