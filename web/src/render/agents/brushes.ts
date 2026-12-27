// What a street sweeper works with (M9 part 5): two round brushes at the front corners and a roller across
// underneath, lowered and turning only while it sweeps, with a little water in front of them and dust behind.
// They fade with the sweeper's detailed shape. Reduced motion: lowered, but still, and no spray.
import * as THREE from 'three';
import type { KindLook } from '../../sim/kinds';
import { LIGHTS_OFF, ModelBatch } from './batch';
import { fixed, GeoBuilder } from './geo-builder';

const CAP = 32;
/** The round brushes: radius, height, and where they stand (m, before the middle and to the side of the body). */
const DISC_R = 0.42;
const DISC_H = 0.34;
const DISC_AHEAD = 0.42;
const DISC_SIDE = 0.02;
const ROLL_R = 0.24;
const ROLL_AT = -0.25;
/** Lifted off the ground by this (m) when not sweeping; up or down in this time (s). */
const UP_M = 0.17;
const LOWER_S = 1.3;
/** Turning (rad/s) at full speed, and how fast they gain it (1/s). */
const DISC_SPIN = 9;
const ROLL_SPIN = 14;
/** It sweeps while it moves faster than this (m/s), and until it has stood for so long (s). */
const MOVES = 0.35;
const STOOD_S = 2;
/** Drops and dust: most at once, each second per sweeper, how long they live (s). */
const DROPS = 384;
const RATE = 46;
const LIFE_S = 0.9;

/** A round brush: a plate, and bunches of bristles spreading out below it (one unit wide and high). */
export function discShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0x3a3d40));
  b.lathe(0, 0, 0.6, 0.6, [[1, 0.72], [1, 0.86], [0.35, 1]], 8); // prettier-ignore
  const n = 9;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [c1, s1] = [Math.cos(a - 0.32), Math.sin(a - 0.32)];
    b.set(1, fixed(k % 3 === 0 ? 0xb5722c : 0x33383d));
    // (bent back against the way they turn)
    b.beam([0.55 * c, 0.76, 0.55 * s], [c1, 0, s1], 0.2);
  }
  return b.build(1, 1, 1);
}

/** The roller across the way: its axis is z, one unit in radius and wide. */
export function rollShape(): THREE.BufferGeometry {
  const b = new GeoBuilder();
  b.set(1, fixed(0x2b2f33));
  b.wheel(0, 0, 0.72, -0.5, 0.5, 8);
  const n = 8;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    b.set(1, fixed(k & 1 ? 0xb5722c : 0x3f454b));
    // rows of bristles wound a little round it
    for (let q = 0; q < 4; q++) {
      const t = a + q * 0.2;
      const z = -0.5 + (q + 0.5) / 4;
      b.beam([0.6 * Math.cos(t), 0.6 * Math.sin(t), z], [Math.cos(t), Math.sin(t), z], 0.13);
    }
  }
  return b.build(1, 1, 1);
}

interface Work {
  id: number;
  x: number;
  z: number;
  /** 0 up … 1 on the ground; turned so far (rad); its speed (0 … 1); seconds stood; drops owed. */
  down: number;
  turned: number;
  spin: number;
  stood: number;
  owed: number;
  v: number;
}

export class Brushes {
  private readonly discs = new ModelBatch(CAP * 2, 'agents-brushes', discShape());
  private readonly rolls = new ModelBatch(CAP, 'agents-rollers', rollShape());
  readonly list: readonly ModelBatch[] = [this.discs, this.rolls];
  readonly drops: THREE.Points;
  private readonly work = new Map<number, Work>();
  private readonly disc: KindLook = { length: DISC_R, width: DISC_R, height: DISC_H, lift: 0, color: 0, sprite: 0 }; // prettier-ignore
  private readonly roll: KindLook = {
    length: ROLL_R,
    width: 1,
    height: ROLL_R,
    lift: 0,
    color: 0,
    sprite: 0,
  };
  private readonly white = new Float32Array([1, 1, 1]);
  private dt = 0;
  /** Reduced motion: nothing turns, no spray. */
  still = false;
  /** Rain on the street (0 … 1): no dust then. */
  wet = 0;
  // drops: position and velocity, age, and 1 water / 0 dust
  private readonly pos = new Float32Array(DROPS * 3);
  private readonly vel = new Float32Array(DROPS * 3);
  private readonly look = new Float32Array(DROPS * 2);
  private readonly age = new Float32Array(DROPS).fill(9);
  private next = 0;
  private alive = 0;
  private seed = 1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    this.drops = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uScale: { value: 1 }, uLight: { value: 1 } },
        vertexShader: /* glsl */ `
          uniform float uScale;
          attribute vec2 aLook;
          varying vec2 vLook;
          void main() {
            vLook = aLook;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = mix(0.9, 0.45, aLook.x) * uScale / max(-mv.z, 0.5);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uLight;
          varying vec2 vLook;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float a = smoothstep(0.25, 0.0, dot(c, c)) * vLook.y;
            if (a < 0.01) discard;
            gl_FragColor = vec4(mix(vec3(0.42, 0.38, 0.32), vec3(0.72, 0.78, 0.82), vLook.x) * uLight, a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.drops.name = 'sweeper-spray';
    this.drops.frustumCulled = false;
    this.drops.visible = false;
  }

  /** `dt`: agent seconds since the last frame; `scale`: pixels of a metre a metre away; `light`: 0 night … 1 day. */
  begin(dt: number, scale: number, light: number): void {
    this.discs.n = this.rolls.n = 0;
    this.dt = Math.min(dt, 0.25);
    const u = (this.drops.material as THREE.ShaderMaterial).uniforms;
    u.uScale!.value = scale;
    u.uLight!.value = 0.12 + 0.88 * light;
  }

  /** The sweeper in slot s, its shape at (x, y, z) facing h, faded in by f. */
  put(s: number, id: number, look: KindLook, x: number, y: number, z: number, h: number, f: number): void {
    if (this.rolls.n >= CAP) return;
    let w = this.work.get(s);
    if (!w || w.id !== id) {
      w = { id, x, z, down: 1, turned: id % 6, spin: 1, stood: 0, owed: 0, v: 1 };
      this.work.set(s, w);
    }
    const { dt } = this;
    if (dt > 0) {
      const v = Math.min(12, Math.hypot(x - w.x, z - w.z) / dt);
      w.v += (v - w.v) * Math.min(1, dt * 4);
      w.stood = w.v > MOVES ? 0 : w.stood + dt;
      const sweeps = w.stood < STOOD_S;
      w.down += Math.max(-dt / LOWER_S, Math.min(dt / LOWER_S, (sweeps ? 1 : 0) - w.down));
      // (they turn before they touch the ground, and run out once lifted)
      w.spin += ((sweeps && !this.still ? 1 : 0) - w.spin) * Math.min(1, dt * 1.6);
      w.turned = (w.turned + w.spin * dt) % (Math.PI * 200);
    }
    w.x = x;
    w.z = z;
    const lift = UP_M * (1 - w.down * w.down * (3 - 2 * w.down));
    const [c, n] = [Math.cos(h), Math.sin(h)];
    const front = look.length / 2 - DISC_AHEAD;
    const side = look.width / 2 - DISC_R - DISC_SIDE;
    for (const k of [-1, 1]) {
      const px = x + c * front - n * side * k;
      const pz = z + n * front + c * side * k;
      // both sweep inwards, under the vehicle
      this.discs.push(this.disc, px, y + lift, pz, h - k * w.turned * DISC_SPIN, this.white, 0, 0, f, LIGHTS_OFF); // prettier-ignore
    }
    this.roll.width = look.width - 0.75;
    this.rolls.push(this.roll, x + c * ROLL_AT, y + ROLL_R + lift, z + n * ROLL_AT, h, this.white, 0, 0, f, LIGHTS_OFF); // prettier-ignore
    this.rolls.turnLast(w.turned * ROLL_SPIN);
    if (this.still || dt <= 0 || f < 0.6 || w.down < 0.9 || w.v < MOVES) return;
    w.owed += RATE * dt * Math.min(1, w.v / 2);
    while (w.owed >= 1) {
      w.owed--;
      this.spray(x, y, z, c, n, front, side);
    }
  }

  /** One drop of water before a round brush, or a wisp of dust behind the roller. */
  private spray(x: number, y: number, z: number, c: number, n: number, front: number, side: number): void {
    const water = this.dice() < 0.6 || this.wet > 0.2;
    const k = this.dice() < 0.5 ? -1 : 1;
    const u = water ? front + 0.1 + 0.4 * this.dice() : ROLL_AT - 0.3 - 0.5 * this.dice();
    const v = water ? k * (side + 0.35 * (this.dice() - 0.3)) : (this.dice() - 0.5) * 1.5;
    const i = this.next;
    this.next = (i + 1) % DROPS;
    this.pos.set([x + c * u - n * v, y + 0.08 + 0.12 * this.dice(), z + n * u + c * v], i * 3);
    const out = water ? k * (0.3 + 0.5 * this.dice()) : (this.dice() - 0.5) * 0.5;
    this.vel.set([-n * out, water ? 0.5 * this.dice() : 0.25 + 0.3 * this.dice(), c * out], i * 3);
    this.look[i * 2] = water ? 1 : 0;
    this.age[i] = 0;
  }

  private dice(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  commit(): void {
    this.discs.commit();
    this.rolls.commit();
    if (this.work.size > 200) this.work.clear();
    const { dt } = this;
    let n = 0;
    for (let i = 0; i < DROPS; i++) {
      const a = this.age[i]!;
      if (a > LIFE_S) continue;
      const t = (this.age[i] = a + dt);
      const water = this.look[i * 2]!;
      const o = i * 3;
      this.vel[o + 1] = this.vel[o + 1]! - (water ? 1.6 : 0.1) * dt;
      for (let q = 0; q < 3; q++) this.pos[o + q] = this.pos[o + q]! + this.vel[o + q]! * dt;
      const u = Math.min(1, t / LIFE_S);
      this.look[i * 2 + 1] = (water ? 0.2 : 0.13) * Math.min(1, u * 5) * (1 - u);
      n++;
    }
    if (n || this.alive) {
      const g = this.drops.geometry;
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('aLook') as THREE.BufferAttribute).needsUpdate = true;
    }
    this.alive = n;
    this.drops.visible = n > 0;
  }

  /** How far down and how fast the brushes of the sweeper in slot s are (tests). */
  state(s: number): { down: number; spin: number } | null {
    const w = this.work.get(s);
    return w ? { down: w.down, spin: w.spin } : null;
  }

  dispose(): void {
    for (const b of this.list) b.dispose();
    this.drops.geometry.dispose();
    (this.drops.material as THREE.Material).dispose();
  }
}
