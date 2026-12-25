// Shadows glide with the sun instead of moving on in steps (user 2026-12-25). What the picture shows is the mix of a
// cascade's maps; here that mix is worked out frame by frame and must move as evenly as the sun does.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SunShadows } from '../../src/render/shadows';

const FRAME_MS = 16;
const dirAt = (a: number): THREE.Vector3 => new THREE.Vector3(Math.cos(a), Math.sin(a), 0);

/** The sun height (radians) the near and the far shadows show in each frame, for a sun height per frame. */
function run(sunAt: (frame: number) => number, frames: number): { shown: number[][]; renders: number } {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  const s = new SunShadows(scene, sun, 2048, 600);
  const maps = scene.children.filter((o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight);
  const lights = [sun, ...maps];
  const drawn = lights.map(() => 0);
  const target = new THREE.Vector3();
  const shown: number[][] = [];
  for (let f = 0; f < frames; f++) {
    const a = sunAt(f);
    s.setSunDir(dirAt(a));
    s.follow(target, 1000 + f * FRAME_MS);
    lights.forEach((l, i) => {
      if (!l.shadow.needsUpdate) return;
      l.shadow.needsUpdate = false; // (three does this as it draws the map)
      drawn[i] = a;
    });
    shown.push([0, 1].map((c) => mix(lights, drawn, c)));
  }
  return { shown, renders: s.renders };
}

/** Lights in the shader's order: near, far, second near, second far. */
function mix(lights: THREE.DirectionalLight[], drawn: number[], c: number): number {
  const [p, q] = [lights[c]!.shadow.intensity, lights[c + 2]!.shadow.intensity];
  expect(p + q).toBeCloseTo(1, 6);
  return p * drawn[c]! + q * drawn[c + 2]!;
}

/** The largest move from one frame to the next, once it has set off. */
const largest = (shown: number[][], c: number, from: number): number =>
  shown.slice(from).reduce((m, v, i, a) => (i ? Math.max(m, Math.abs(v[c]! - a[i - 1]![c]!)) : 0), 0);

describe('shadows follow the sun', () => {
  for (const [name, perS] of [
    ['real time', 0.25 / 60],
    ['1×', 0.25],
    ['4×', 1],
  ] as const) {
    const step = (THREE.MathUtils.degToRad(perS) * FRAME_MS) / 1000;
    it(`${name}: every frame a little, never a step`, () => {
      const frames = Math.min(Math.ceil(0.03 / step), 20000);
      const { shown, renders } = run((f) => 0.5 + f * step, frames);
      for (const c of [0, 1]) {
        const start = Math.ceil(0.0095 / step);
        // (frames of the glide may be uneven by the moment at which it reaches a map)
        expect(largest(shown, c, start) / step).toBeLessThan(3);
        // and it stays close behind the sun
        expect(0.5 + (frames - 1) * step - shown.at(-1)![c]!).toBeLessThan(0.02);
      }
      // (a map is drawn no more often than every 0.12 s)
      expect(renders).toBeLessThan(4 + (2 * frames * FRAME_MS) / 120);
    });
  }

  it('another time of day blends in within half a second, a small one too, and then stands right', () => {
    for (const turn of [0.02, 0.6]) {
      const { shown } = run((f) => (f < 10 ? 0.5 : 0.5 + turn), 60);
      for (const c of [0, 1]) {
        expect(largest(shown, c, 1)).toBeLessThan(turn * 0.1);
        expect(shown.at(-1)![c]).toBeCloseTo(0.5 + turn, 6);
      }
    }
  });
});
