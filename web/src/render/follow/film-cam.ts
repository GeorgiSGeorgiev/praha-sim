// The view from beside the camera of a film set (user 2026-12-28: it must not break, whatever one presses). It stays
// where it is: a click only opens the card of who is there, the wheel, a pinch and +/− take a smaller piece of the same
// picture, a drag or a movement key hands over to the free camera, from right here, and Esc leaves.
import * as THREE from 'three';
import type { CameraRig } from '../camera';

export interface View {
  pos: [number, number, number];
  at: [number, number, number];
}
/** Somebody of the set, as told by the street layer. */
export interface OnSet {
  id: string;
  x: number;
  y: number;
  z: number;
}
export interface FilmCamState {
  /** The set whose camera one looks through. */
  id: string | null;
  /** The one that was left by hand: there is a way back. */
  left: string | null;
}
/** Somebody marked in the picture: the box round them (CSS px in the canvas). */
export interface Mark {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const FLY_S = 1.4;
const DRAG_PX = 10;
const DRAG_TOUCH_PX = 28;
const MOST = 5;
/** So near to somebody (px) a press still means them. */
const NEAR_PX = 14;
const MOVES = /^(Arrow(Up|Down|Left|Right)|[wasdqerf])$/i;
/** The free camera has gone so far from the set (m): the way back is not offered any more. */
export const BACK_M = 400;

export class FilmCam {
  state: FilmCamState = { id: null, left: null };
  reducedMotion = false;
  /** Who the pointer is on, and who was chosen. */
  hover: Mark | null = null;
  private readonly listeners: ((s: FilmCamState) => void)[] = [];
  private t = 0;
  private readonly from = { pos: new THREE.Vector3(), at: new THREE.Vector3() };
  private readonly pos = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  /** The piece of the picture that is shown: how many times larger, and its middle (0–1). */
  private zoom = 1;
  private goal = 1;
  private cx = 0.5;
  private cy = 0.5;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private press: { id: number; x: number; y: number } | null = null;
  private spread = 0;
  private mouse: { x: number; y: number } | null = null;
  private readonly v = new THREE.Vector3();

  constructor(
    private readonly rig: CameraRig,
    private readonly viewOf: (id: string) => View | null,
    private readonly people: (id: string) => readonly OnSet[],
    private readonly canvas: HTMLCanvasElement,
  ) {
    const on = { capture: true };
    canvas.addEventListener('pointerdown', this.onDown, on);
    canvas.addEventListener('pointermove', this.onMove, on);
    canvas.addEventListener('pointerup', this.onUp, on);
    canvas.addEventListener('pointercancel', this.onUp, on);
    canvas.addEventListener('pointerleave', this.onOut);
    canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    canvas.addEventListener('keydown', this.onKey, on);
  }

  onChange(cb: (s: FilmCamState) => void): void {
    this.listeners.push(cb);
  }
  get on(): boolean {
    return this.state.id !== null;
  }

  start(id: string, animate = true): boolean {
    const v = this.viewOf(id);
    if (!v) return false;
    const h = this.rig.hold(() => this.stop(false));
    this.from.pos.set(h.x, h.y, h.z);
    this.from.at.set(h.tx, h.ty, h.tz);
    this.t = animate && !this.reducedMotion ? 0 : 1;
    this.goal = 1;
    this.fingers.clear();
    this.press = null;
    this.tell({ id, left: null });
    this.place(v, 0);
    return true;
  }

  /** `back`: it was the user's own hand, and there is a way back. */
  stop(back: boolean): void {
    const { id } = this.state;
    if (!id) return;
    this.goal = 1;
    this.hover = null;
    this.press = null;
    this.tell({ id: null, left: back ? id : null });
    this.rig.release();
  }

  /** The way back is not offered any more. */
  forget(): void {
    if (this.state.left) this.tell({ ...this.state, left: null });
  }

  private tell(s: FilmCamState): void {
    this.state = s;
    for (const cb of this.listeners) cb(s);
  }

  /** Every frame, after the light. */
  update(dt: number): void {
    const { id, left } = this.state;
    if (this.zoom !== this.goal) {
      this.zoom += (this.goal - this.zoom) * Math.min(1, dt * 9);
      if (Math.abs(this.zoom - this.goal) < 0.002) this.zoom = this.goal;
      this.cut();
    }
    if (left) {
      const v = this.viewOf(left);
      if (!v || this.v.set(...v.pos).distanceTo(this.rig.camera.position) > BACK_M) this.forget();
    }
    if (!id) return;
    const v = this.viewOf(id);
    if (v) this.place(v, dt);
    this.hover = this.mouse && !this.press ? this.near(this.mouse.x, this.mouse.y) : null;
  }

  private place(v: View, dt: number): void {
    const { from, rig } = this;
    // (the ground gets finer as one comes near: the view goes with it, softly)
    const k = this.t < 1 || !dt ? 1 : Math.min(1, dt * 3);
    this.pos.lerp(this.v.set(...v.pos), k);
    this.at.lerp(this.v.set(...v.at), k);
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / FLY_S);
      const e = this.t < 0.5 ? 4 * this.t ** 3 : 1 - (-2 * this.t + 2) ** 3 / 2;
      const p = from.pos.clone().lerp(this.pos, e);
      const a = from.at.clone().lerp(this.at, e);
      p.y += Math.sin(Math.PI * e) * Math.min(from.pos.distanceTo(this.pos) * 0.25, 1500);
      rig.place([p.x, p.y, p.z], [a.x, a.y, a.z]);
    } else rig.place([this.pos.x, this.pos.y, this.pos.z], [this.at.x, this.at.y, this.at.z]);
  }

  /** The piece of the picture, never over its edge. */
  private cut(): void {
    const c = this.rig.camera;
    if (this.zoom <= 1) {
      c.clearViewOffset();
      [this.cx, this.cy] = [0.5, 0.5];
      return;
    }
    const half = 0.5 / this.zoom;
    this.cx = Math.min(1 - half, Math.max(half, this.cx));
    this.cy = Math.min(1 - half, Math.max(half, this.cy));
    c.setViewOffset(1, 1, this.cx - half, this.cy - half, 2 * half, 2 * half);
    // (its aspect is the canvas', not the 1 × 1 of the pieces)
    this.rig.resize(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  /** `f` times larger, what is under (x, y) stays there. */
  private zoomAt(f: number, x: number, y: number): void {
    const r = this.canvas.getBoundingClientRect();
    const [u, v] = [(x - r.left) / r.width - 0.5, (y - r.top) / r.height - 0.5];
    const to = Math.min(MOST, Math.max(1, this.goal * f));
    this.cx += u / this.goal - u / to;
    this.cy += v / this.goal - v / to;
    this.goal = to;
  }

  /** Who stands at (x, y) or close by (CSS px in the window). */
  near(x: number, y: number): Mark | null {
    const { id } = this.state;
    if (!id) return null;
    const c = this.rig.camera;
    const r = this.canvas.getBoundingClientRect();
    [x, y] = [x - r.left, y - r.top];
    let best: Mark | null = null;
    let least = Infinity;
    for (const q of this.people(id)) {
      this.v.set(q.x, q.y + 1.75, q.z).project(c);
      if (this.v.z > 1) continue;
      const [ax, ay] = [((this.v.x + 1) / 2) * r.width, ((1 - this.v.y) / 2) * r.height];
      this.v.set(q.x, q.y, q.z).project(c);
      const [bx, by] = [((this.v.x + 1) / 2) * r.width, ((1 - this.v.y) / 2) * r.height];
      const h = Math.max(1, by - ay);
      const w = h * 0.36;
      // (how far outside the figure; of two at the pointer the nearer one, who is the larger)
      const dx = Math.max(0, Math.abs(x - (ax + bx) / 2) - w / 2);
      const dy = Math.max(0, ay - y, y - by);
      const off = Math.hypot(dx, dy);
      if (off > NEAR_PX) continue;
      const cost = off + 200 / h;
      if (cost < least) [least, best] = [cost, { id: q.id, x: (ax + bx) / 2 - w / 2, y: ay, w, h }];
    }
    return best;
  }

  /** The box round the one of this card. */
  markOf(card: string): Mark | null {
    const { id } = this.state;
    const q = id ? this.people(id).find((p) => p.id === card) : undefined;
    if (!q) return null;
    const c = this.rig.camera;
    const [cw, ch] = [this.canvas.clientWidth, this.canvas.clientHeight];
    this.v.set(q.x, q.y + 1.75, q.z).project(c);
    if (this.v.z > 1) return null;
    const [x, y] = [((this.v.x + 1) / 2) * cw, ((1 - this.v.y) / 2) * ch];
    this.v.set(q.x, q.y, q.z).project(c);
    const h = Math.max(1, ((1 - this.v.y) / 2) * ch - y);
    return { id: card, x: x - h * 0.18, y, w: h * 0.36, h };
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.on) return;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.press = this.fingers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    this.spread = this.apart();
  };
  private readonly onUp = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    this.press = null;
    this.spread = this.apart();
    if (e.pointerType !== 'mouse') this.mouse = null;
  };
  private readonly onOut = (): void => {
    this.mouse = null;
  };
  private apart(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.mouse = { x: e.clientX, y: e.clientY };
    if (!this.on) return;
    const f = this.fingers.get(e.pointerId);
    if (f) [f.x, f.y] = [e.clientX, e.clientY];
    if (this.fingers.size > 1) {
      const [a, b] = [...this.fingers.values()];
      const s = this.apart();
      if (this.spread > 10 && s > 10) this.zoomAt(s / this.spread, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      this.spread = s;
      return;
    }
    const p = this.press;
    if (!p || p.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < (e.pointerType === 'mouse' ? DRAG_PX : DRAG_TOUCH_PX))
      return;
    const button = e.buttons & 2 ? 2 : e.buttons & 4 ? 1 : 0;
    this.fingers.clear();
    this.stop(true);
    // (it goes on as the drag it is)
    const { pointerId, pointerType, clientX, clientY, buttons, isPrimary, ctrlKey, shiftKey, metaKey } = e;
    this.canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId, pointerType, clientX, clientY, button, buttons, isPrimary, ctrlKey, shiftKey, metaKey, bubbles: true, cancelable: true })); // prettier-ignore
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.on) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.zoomAt(Math.exp(-Math.max(-1, Math.min(1, e.deltaY / 400))), e.clientX, e.clientY);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.on || e.ctrlKey || e.metaKey || e.altKey) return;
    const r = this.canvas.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (e.key === '+' || e.key === '=' || e.key === 'PageUp') this.zoomAt(1.2, x, y);
    else if (e.key === '-' || e.key === 'PageDown') this.zoomAt(1 / 1.2, x, y);
    else {
      if (MOVES.test(e.key)) this.stop(true);
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  dispose(): void {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown, true);
    c.removeEventListener('pointermove', this.onMove, true);
    c.removeEventListener('pointerup', this.onUp, true);
    c.removeEventListener('pointercancel', this.onUp, true);
    c.removeEventListener('pointerleave', this.onOut);
    c.removeEventListener('wheel', this.onWheel, true);
    c.removeEventListener('keydown', this.onKey, true);
  }
}
