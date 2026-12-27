// What bangs, burns, bursts and falls at a film set: from the cues of its scene and the seconds since "action", so a
// pause stops it and nothing is remembered.
import type { FilmScene } from '../../../core/street-events';
import { clamp01, hash } from '../../fx/crowd-util';
import { explode, fireAt, smoulder, splashAt } from '../bangs';
import { GLOW, type Glow } from '../glow';
import { SOFT } from '../soft';
import type { Stage } from '../stage';
import type { Mood } from './mood';

const CREAM = 0;
/** A cue goes on for this long after its own time (s): smoke that thins out. */
const AFTER_S = 14;
const SURGE_MPS = 3.7;

type Cue = NonNullable<FilmScene['cues']>[number];

/** `a`: seconds since "action"; `y0`: the ground of the set. */
export function sceneFx(S: Stage, G: Glow, s: FilmScene, a: number, y0: number, end = Infinity): void {
  for (const c of s.cues ?? []) {
    const t = a - c[0];
    // (what was to come after "cut" does not come)
    if (c[0] > end || t < 0 || t > c[5] + AFTER_S) continue;
    one(S, G, s, c, t, y0);
  }
}

function one(S: Stage, G: Glow, s: FilmScene, [, kind, x, z, up, lasts]: Cue, t: number, y0: number): void {
  const y = y0 + up;
  const g = S.ground(x, z);
  const own = (Number.isNaN(g) ? y0 : g) + up;
  switch (kind) {
    case 'gleam': {
      const f = clamp01(t * 3) * clamp01((lasts - t) * 2) * (0.7 + 0.3 * Math.sin(t * 9));
      G.put(GLOW.ball, x, y, z, 0, 1.1, 1.1, 0xfff6e0, 2 * f);
      return;
    }
    case 'smoke':
      smoulder(S, t, lasts, x, own, z, 0x37322d, 0.75);
      return;
    case 'fire':
      fireAt(S, t + 0.4, lasts, x, own, z, 0.55);
      G.put(GLOW.pool, x, own + 0.09, z, 0, 11, 11, 0xff8a34, 0.8 * clamp01(t * 2) * clamp01((lasts - t) / 3) * (0.8 + 0.2 * Math.sin(t * 13))); // prettier-ignore
      return;
    case 'steam':
      steam(S, t, lasts, x, own, z);
      return;
    case 'blast':
      explode(S, t, lasts, x, own, z);
      return;
    case 'splash':
      splashAt(S, t, lasts, x, y, z);
      return;
    case 'surge':
      surge(S, G, (s.at?.[2] ?? 0) + Math.PI, x, z, y0, t, lasts);
  }
}

/** Out of a grating: a pale column that swells, leans and thins out. */
function steam(S: Stage, t: number, lasts: number, x: number, y: number, z: number): void {
  const go = clamp01(t / 2) * clamp01((lasts + AFTER_S - t) / 3);
  for (let q = 0; q < 16; q++) {
    const u = (t * 0.19 + q / 16) % 1;
    const w = 0.45 + 1.9 * u;
    S.soft.put(SOFT.smoke, x + u * u * 1.4 + Math.sin(q * 5 + t) * 0.12, y + u * 3.6, z + Math.sin(q * 2.4) * 0.4 * u, y - 0.3, w, w, 0xc4cad2, go * 0.42 * (1 - u) * clamp01(u * 7), u, hash(q, 3)); // prettier-ignore
  }
}

/** A low wide wave that runs after somebody over the paving, along h: foam in front, a thin sheet behind, that dries. */
function surge(
  S: Stage,
  G: Glow,
  h: number,
  x: number,
  z: number,
  y0: number,
  t: number,
  lasts: number,
): void {
  const [c, si] = [Math.cos(h), Math.sin(h)];
  const front = Math.min(t, lasts * 0.72) * SURGE_MPS;
  const dry = clamp01((lasts + AFTER_S - t) / 5);
  const wide = 2.4 + Math.min(3.2, front * 0.24);
  // wet stone first: dark, from where it came to its front
  for (let q = 0; q < 5; q++) {
    const f = front * ((q + 0.5) / 5);
    G.put(GLOW.shade, x + c * f, y0 + 0.03 + q * 0.003, z + si * f, h, 3 + front * 0.34, 2 + wide * 2, 0x0a1420, dry * 0.3); // prettier-ignore
  }
  for (let q = 0; q < 6; q++) {
    // the light on the water, brightest behind the front
    const f = front * ((q + 0.6) / 6);
    G.put(GLOW.pool, x + c * f, y0 + 0.09 + q * 0.004, z + si * f, h, 3 + front * 0.3, 3 + wide * 1.9, 0x9fd0ff, dry * (0.2 + 0.08 * q)); // prettier-ignore
  }
  const go = dry * clamp01((lasts - t) / 1.5 + 0.12) * clamp01(t * 2);
  // the front: a low rolling edge of foam, bowed, higher in the middle, white water breaking on it
  for (let q = 0; q < 120; q++) {
    const u = ((q + hash(q, 2)) / 120 - 0.5) * 2;
    const o = u * wide;
    const back = 2.6 * hash(q, 8) ** 2;
    const f = front - (o * o) / (wide * 1.4) - back + 0.3 * Math.sin(t * 5 + q * 1.9);
    if (f < 0) continue;
    const high = (0.5 - 0.3 * Math.abs(u)) * (1 - back / 3.4) * (0.7 + 0.3 * Math.sin(t * 6 + q * 2.4));
    const w = 0.5 + 0.6 * hash(q, 6);
    S.soft.put(SOFT.smoke, x + c * f - si * o, y0 + high * 0.45, z + si * f + c * o, y0 - 0.4, w * 1.5, w * 0.35 + high * 0.6, 0xf6fcff, go * 0.8, 0.1 + 0.3 * (back / 2.6), hash(q, 3)); // prettier-ignore
  }
  // streaks of foam left lying on the sheet, carried along with it
  for (let q = 0; q < 70; q++) {
    const f = front * hash(q, 4);
    const o = (hash(q, 9) - 0.5) * 2 * (1 + (wide - 1) * Math.min(1, f / 6));
    const w = 0.35 + 0.8 * hash(q, 5);
    S.soft.put(SOFT.smoke, x + c * f - si * o, y0 + 0.06, z + si * f + c * o, y0 - 0.5, w * 1.7, 0.14 + w * 0.12, 0xe4f2fa, dry * 0.34 * clamp01((front - f) / 1.5), 0.45, hash(q, 7)); // prettier-ignore
  }
  // drops thrown up along the edge
  for (let q = 0; q < 44; q++) {
    const life = 0.55;
    const age = (t / life + hash(q, 11)) % 1;
    const o = (hash(q, 12) - 0.5) * 1.8 * wide;
    const f = front - (o * o) / (wide * 1.4) + 0.5 * age;
    if (f < 0) continue;
    const v = 1.6 + 1.6 * hash(q, 13);
    const up = v * age * life - 4.9 * (age * life) ** 2;
    if (up < 0) continue;
    S.soft.streak(x + c * f - si * o, y0 + 0.15 + up, z + si * f + c * o, c * 0.06, (v - 9.8 * age * life) * 0.05, si * 0.06, 0.03, 0xdcebf4, go * 0.7); // prettier-ignore
  }
}

/** Thin mist that lies knee-deep on the ground. */
function mist(G: Glow, m: Mood, x: number, z: number, y0: number, time: number, up: number): void {
  for (let q = 0; q < 30; q++) {
    const w = hash(q, 1) * Math.PI * 2 + time * 0.02 * (q % 2 ? 1 : -1);
    const r = 1.5 + 13 * hash(q, 2);
    const wide = 6 + 7 * hash(q, 4);
    const breathe = 0.55 + 0.45 * Math.sin(time * 0.17 + q * 1.7);
    G.put(
      GLOW.mist,
      x + Math.cos(w) * r,
      y0 + 0.15 + 0.6 * hash(q, 3),
      z + Math.sin(w) * r,
      w,
      wide,
      wide * 0.6,
      q % 3 ? 0x59657c : m.floor,
      up * breathe * (0.1 + 0.2 * G.night),
    );
  }
}

const FALLING = { snow: [90, 1.1, 0.05, 0.05, 9], rain: [130, 9, 0.012, 0.5, 10], dust: [24, -0.05, 0.03, 0.03, 4] } as const; // prettier-ignore

/** Snow, rain and dust round the scene, drifting; fog in low banks. `up`: how much of it there is. */
export function air(
  S: Stage,
  G: Glow,
  m: Mood,
  x: number,
  z: number,
  y0: number,
  time: number,
  up: number,
  /** On a bridge: the way the scene looks, across it. */
  deck: number | null = null,
): void {
  if (!m.air || up <= 0) return;
  if (m.air === 'mist') return mist(G, m, x, z, y0, time, up);
  if (m.air === 'fog') {
    if (deck !== null)
      // over the river on both sides: the banks sink into it, what is played before it stays clear
      for (let q = 0; q < 26; q++) {
        const side = q % 2 ? 1 : -1;
        const u = side * (17 + 26 * hash(q, 6));
        const v = (hash(q, 7) - 0.5) * 110 + 9 * Math.sin(time * 0.021 + q * 2.1);
        const [cx, cz] = [
          x + Math.cos(deck) * u - Math.sin(deck) * v,
          z + Math.sin(deck) * u + Math.cos(deck) * v,
        ];
        const clear = clamp01((Math.hypot(cx - S.eye.x, cz - S.eye.z) - 14) / 12);
        const wide = 34 + 18 * hash(q, 8);
        G.put(
          GLOW.cloud,
          cx,
          y0 + 1 + 5 * hash(q, 9),
          cz,
          0,
          wide,
          wide * 0.42,
          q % 4 ? 0x55647f : m.floor,
          up * clear * (0.5 + 0.08 * Math.sin(time * 0.17 + q)),
        );
      }
    // level banks over each other, drifting: soft, no edge where they meet the ground
    for (let q = 0; q < 44; q++) {
      const w = hash(q, 1) * Math.PI * 2 + time * 0.012 * (q % 2 ? 1 : -1);
      const r = 2 + 17 * hash(q, 2);
      const breathe = 0.6 + 0.4 * Math.sin(time * 0.13 + q * 1.7);
      let [x1, z1] = [x + Math.cos(w) * r, z + Math.sin(w) * r];
      const wide = deck === null ? 10 + 9 * hash(q, 4) : 7;
      if (deck !== null) {
        const [u, v] = [(hash(q, 5) - 0.5) * 4, Math.cos(w) * r * 1.2];
        x1 = x + Math.cos(deck) * u - Math.sin(deck) * v;
        z1 = z + Math.sin(deck) * u + Math.cos(deck) * v;
      }
      G.put(
        GLOW.mist,
        x1,
        y0 + 0.25 + 2.4 * hash(q, 3) ** 1.6,
        z1,
        w,
        wide,
        wide * 0.6,
        q % 3 ? 0x5d6f94 : m.floor,
        up * breathe * (0.17 + 0.24 * G.night),
      );
    }
    return;
  }
  const [n, v, wide, high, top] = FALLING[m.air];
  for (let q = 0; q < n; q++) {
    const w = hash(q, 1) * Math.PI * 2;
    const r = 11 * Math.sqrt(hash(q, 2));
    const u = ((((time * v) / top + hash(q, 3)) % 1) + 1) % 1;
    const sway = m.air === 'snow' ? Math.sin(time * 0.9 + q) * 0.35 : 0;
    const edge = clamp01(u * 6) * clamp01((1 - u) * 6);
    const [fx, fy, fz] = [x + Math.cos(w) * r + sway, y0 + (1 - u) * top, z + Math.sin(w) * r];
    // (not right before the lens)
    const clear = clamp01((Math.hypot(fx - S.eye.x, fy - S.eye.y, fz - S.eye.z) - 5) / 4);
    S.kit.put('flake', fx, fy, fz, q, CREAM, up * edge * clear * 0.8, 0, wide, wide, high);
  }
}
