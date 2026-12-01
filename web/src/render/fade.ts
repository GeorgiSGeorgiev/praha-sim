// Dithered cross-fades for anything that changes level of detail: tiles swapping LOD, tree models
// swapping near/far, and later vehicles and pedestrians entering or leaving their draw distance.
//
// Two versions of the same thing are drawn for a short time with complementary screen-door patterns
// from one noise (interleaved gradient noise on gl_FragCoord): the incoming one keeps the pixels where
// noise < f, the outgoing one the rest. Every pixel shows exactly one of them, so nothing doubles up
// or goes see-through, and f running 0 → 1 dissolves the new one in.
//
// uFade encodes both sides: f in [0, 1] = incoming at f (1 = steady, nothing discarded);
// -1 - f in [-2, -1] = outgoing while the incoming one is at f. The discard costs early depth
// testing, so materials compile a FADE variant used only while fading (see TileView).
import * as THREE from 'three';

/** The dither noise in [0, 1) per pixel; every fade in the app uses it, so dissolves line up. */
export const FADE_NOISE_GLSL = /* glsl */ `fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))`;

export const FADE_FRAGMENT_DECL = /* glsl */ `
uniform float uFade;
bool fadeDiscard() {
  if (uFade >= 0.999) return false;
  float n = ${FADE_NOISE_GLSL};
  return uFade >= 0.0 ? n >= uFade : n < -uFade - 1.0;
}
`;

export const FADE_FRAGMENT_MAIN = /* glsl */ `
#ifdef FADE
if (fadeDiscard()) discard;
#endif
`;

export type FadeUniform = { value: number };

/** uFade value for the outgoing side while the incoming one is at f. */
export function fadeOut(f: number): number {
  return -1 - Math.min(Math.max(f, 0), 1);
}

/** Ease for the fade progress: smooth start and end, so the dissolve has no visible onset. */
export function fadeEase(t: number): number {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

/**
 * Patch a built-in material (Lambert, Phong, Basic) with the fade: adds the uniform and the discard
 * at the start of the fragment shader's main body. `fade` false gives the steady variant (no
 * discard, no uniform); the variants differ by the FADE define and so by program.
 */
export function addFade<M extends THREE.Material>(m: M, uFade: FadeUniform | null, key: string): M {
  const prev = m.onBeforeCompile.bind(m);
  if (uFade) m.defines = { ...(m.defines ?? {}), FADE: '' };
  m.onBeforeCompile = (s, r) => {
    prev(s, r);
    if (!uFade) return;
    s.uniforms.uFade = uFade;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FADE_FRAGMENT_DECL}`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>\n${FADE_FRAGMENT_MAIN}`,
      );
  };
  const base = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${base()}|${key}${uFade ? '-fade' : ''}`;
  return m;
}
