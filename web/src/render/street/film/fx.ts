// What bangs, burns, bursts and falls at a film set: from the cues of its scene and the seconds since "action", so a
// pause stops it and nothing is remembered.
import type { FilmScene } from '../../../core/street-events';
import { clamp01, hash } from '../../fx/crowd-util';
import { blast, puff } from '../chase-fx';
import { GLOW, type Glow } from '../glow';
import type { Stage } from '../stage';
import type { Mood } from './mood';

const [CREAM, DARK, GREY] = [0, 18, 15];
/** A cue goes on for this long after its own time (s): smoke that thins out. */
const AFTER_S = 5;
const SURGE_MPS = 3.7;

type Cue = NonNullable<FilmScene['cues']>[number];

/** `a`: seconds since "action"; `y0`: the ground of the set. */
export function sceneFx(S: Stage, G: Glow, s: FilmScene, a: number, y0: number): void {
  for (const c of s.cues ?? []) {
    const t = a - c[0];
    if (t < 0 || t > c[5] + AFTER_S) continue;
    one(S, G, s, c, t, y0);
  }
}

function one(S: Stage, G: Glow, s: FilmScene, [, kind, x, z, up, lasts]: Cue, t: number, y0: number): void {
  const y = y0 + up;
  switch (kind) {
    case 'shot': {
      const f = clamp01(1 - t / 0.16);
      G.put(GLOW.ball, x, y, z, 0, 0.7, 0.7, 0xffd890, 2 * f);
      G.put(GLOW.pool, x, y0 + 0.08, z, 0, 3, 3, 0xffb860, 0.3 * f);
      if (t < 1.6) puff(S, x, y + t * 0.25, z, 0.15 + t * 0.35, 0.6 * (1 - t / 1.6), GREY);
      return;
    }
    case 'gleam': {
      const f = clamp01(t * 3) * clamp01((lasts - t) * 2) * (0.7 + 0.3 * Math.sin(t * 9));
      G.put(GLOW.ball, x, y, z, 0, 1.1, 1.1, 0xfff6e0, 2 * f);
      return;
    }
    case 'smoke': {
      // a thin dark column that leans with the wind, for as long as it lasts
      const go = clamp01(t / 2) * clamp01((lasts + AFTER_S - t) / 4);
      for (let q = 0; q < 12; q++) {
        const u = (t * 0.16 + q / 12) % 1;
        puff(
          S,
          x + u * 1.5 + (hash(q, 3) - 0.5) * 0.5 * (0.4 + u),
          y + u * 5.2,
          z + (hash(q, 5) - 0.5) * 0.9 * (0.3 + u),
          0.3 + 1.1 * u,
          go * clamp01(u * 8) * (1 - u) * 0.62,
          q % 3 ? DARK : GREY,
        );
      }
      return;
    }
    case 'steam': {
      // out of a grating: a pale column that swells and thins out
      const go = clamp01(t / 2) * clamp01((lasts + AFTER_S - t) / 3);
      for (let q = 0; q < 6; q++) {
        const u = (t * 0.22 + q / 6) % 1;
        puff(S, x + u * 0.7 + Math.sin(q * 5 + t) * 0.1, y0 + up + u * 3.4, z + Math.sin(q * 2.4) * 0.3 * u, 0.22 + u * 0.85, go * 0.6 * (1 - u) * clamp01(u * 6), CREAM); // prettier-ignore
      }
      return;
    }
    case 'blast':
      blast(S, t, lasts, x, y, z);
      G.put(
        GLOW.pool,
        x,
        y + 0.08,
        z,
        0,
        22,
        22,
        0xff7a28,
        clamp01((lasts - t) / 6) * (0.8 + 0.15 * Math.sin(t * 17)),
      );
      return;
    case 'boom': {
      G.put(GLOW.ball, x, y + 0.8, z, 0, 9, 9, 0xffb860, 2 * clamp01(1 - t / 0.35));
      const u = clamp01(t / 0.9);
      if (t < 0.9)
        for (let q = 0; q < 12; q++) {
          const w = hash(q, 1) * Math.PI * 2;
          const r = (0.3 + 1.6 * hash(q, 2)) * Math.sqrt(u);
          puff(
            S,
            x + Math.cos(w) * r,
            y + 0.4 + (0.3 + 1.6 * hash(q, 4)) * Math.sqrt(u),
            z + Math.sin(w) * r,
            0.5 + 0.9 * u,
            1 - u,
            0,
            q % 3 ? 1 : 2,
          );
        }
      for (let q = 0; q < 12; q++) {
        const w = hash(q, 6) * Math.PI * 2;
        const k = clamp01(t / lasts);
        puff(
          S,
          x + Math.cos(w) * (0.4 + 2 * k),
          y + 0.5 + k * 2.6 * hash(q, 7),
          z + Math.sin(w) * (0.4 + 2 * k),
          0.7 + 1.6 * k,
          clamp01(t * 3) * (1 - k) * 0.8,
          q % 2 ? DARK : GREY,
        );
      }
      return;
    }
    case 'throw': {
      const to = s.cues!.find((c) => c[1] === 'boom');
      if (!to || t > lasts) return;
      const u = t / lasts;
      puff(
        S,
        x + (to[2] - x) * u,
        y0 + up * (1 - u) + 4 * u * (1 - u) * 1.7 + 0.08,
        z + (to[3] - z) * u,
        0.14,
        1,
        14,
      );
      return;
    }
    case 'jet':
      for (let q = 0; q < 11; q++) {
        const u = (t * 2.2 + q / 11) % 1;
        const go = clamp01(t * 6) * clamp01((lasts - t) * 5);
        puff(
          S,
          x + (hash(q, 3) - 0.5) * 0.4 * u,
          y + u * 2.6,
          z + (hash(q, 5) - 0.5) * 0.4 * u,
          0.28 + 0.55 * u * (1.2 - u),
          go * (1 - u * 0.8),
          0,
          q % 2 ? 1 : 2,
        );
      }
      G.put(GLOW.pool, x, y0 + 0.08, z, 0, 8, 8, 0xff7a28, clamp01(t * 6) * clamp01((lasts - t) * 5) * 0.7);
      return;
    case 'splash':
      for (let q = 0; q < 26; q++) {
        const w = hash(q, 1) * Math.PI * 2;
        const v = 2.4 + 3 * hash(q, 2);
        const h = v * t - 4.6 * t * t;
        if (h < -0.4 || t > lasts) continue;
        const r = (0.3 + 1.5 * hash(q, 4)) * t;
        puff(
          S,
          x + Math.cos(w) * r,
          y + h,
          z + Math.sin(w) * r,
          0.2 + 0.35 * hash(q, 6),
          clamp01(2 - t),
          CREAM,
        );
      }
      return;
    case 'surge':
      surge(S, G, (s.at?.[2] ?? 0) + Math.PI, x, z, y0, t, lasts);
      return;
    case 'burst':
      burst(S, s, x, y, z, y0, t, lasts);
  }
}

/** The tank gives way: water and splinters fly out to the front, then it runs over the ground. */
function burst(
  S: Stage,
  s: FilmScene,
  x: number,
  y: number,
  z: number,
  y0: number,
  t: number,
  lasts: number,
): void {
  const h = s.at?.[2] ?? 0;
  const [c, si] = [Math.cos(h), Math.sin(h)];
  for (let q = 0; q < 60; q++) {
    const t0 = hash(q, 8) * 0.7;
    const u = t - t0;
    if (u < 0) continue;
    const v = 2.5 + 3.5 * hash(q, 1);
    const rise = 1.6 * hash(q, 2);
    const fall = y - y0 + (hash(q, 3) - 0.5) * 1.6 + rise * u - 4.9 * u * u;
    if (fall < 0) continue;
    const f = v * u;
    const o = (hash(q, 5) - 0.5) * 3.4 * (1 + u * 0.4);
    const small = q % 4 === 0;
    S.kit.put(
      small ? 'flake' : 'puff',
      x + c * f - si * o,
      y0 + fall,
      z + si * f + c * o,
      q,
      small ? CREAM : 17,
      clamp01(u * 8),
      small ? 0 : 4,
      small ? 0.14 : 0.35 + 0.5 * hash(q, 6),
    );
  }
  // the sheet of water on the paving, wider and thinner
  const k = clamp01((t - 0.35) / 1.4);
  const dry = clamp01((lasts + AFTER_S - t) / 4);
  for (let q = 0; q < 5 && k > 0; q++) {
    const f = 1.2 + (0.7 + q * 1.25) * k;
    const o = (hash(q, 9) - 0.5) * 2.4;
    puff(S, x + c * f - si * o, y0 + 0.02 + q * 0.004, z + si * f + c * o, 1, k * dry * 0.8, 17, 4);
    S.kit.put(
      'puff',
      x + c * f - si * o,
      y0 + 0.02,
      z + si * f + c * o,
      q,
      17,
      k * dry,
      4,
      2.6 + q * 0.3,
      2.8,
      0.03,
    );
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
  for (let q = 0; q < 34; q++) {
    // the sheet: overlapping flat pools from where it came to its front
    const f = front * ((q + 0.5) / 34);
    const o = (hash(q, 9) - 0.5) * 2 * (1.2 + (wide - 1.2) * Math.min(1, f / 6));
    const r = 2.1 + 1.6 * hash(q, 4);
    S.kit.put('puff', x + c * f - si * o, y0 + 0.02 + (q % 9) * 0.004, z + si * f + c * o, q, q % 3 ? 10 : 0, dry * clamp01((front - f + 1) / 2), 4, r, r, 0.022); // prettier-ignore
  }
  for (let q = 0; q < 6; q++) {
    // (light on the wet ground; brightest behind the front)
    const f = front * ((q + 0.6) / 6);
    G.put(GLOW.pool, x + c * f, y0 + 0.09 + q * 0.004, z + si * f, h, 3 + front * 0.3, 3 + wide * 1.9, 0x9fd0ff, dry * (0.25 + 0.1 * q)); // prettier-ignore
  }
  const go = dry * clamp01((lasts - t) / 1.5 + 0.12) * clamp01(t * 2);
  for (let q = 0; q < 90; q++) {
    const o = ((q + hash(q, 2)) / 90 - 0.5) * 2 * wide;
    const f = front - (o * o) / (wide * 1.4) - 3 * hash(q, 8) ** 2 + 0.4 * Math.sin(t * 5 + q * 1.9);
    if (f < 0) continue;
    const r = 0.3 + 0.42 * hash(q, 6);
    S.kit.put('puff', x + c * f - si * o, y0 + 0.04 + 0.12 * Math.abs(Math.sin(t * 7 + q)), z + si * f + c * o, q, 0, go, 4, r * 1.5, r * 1.5, r * 0.62); // prettier-ignore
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
