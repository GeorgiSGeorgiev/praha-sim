// Marks what moves by itself in the picture (render/steady.ts reads it): one step less than opaque in the alpha, which no
// eye sees and no still thing has.
import type * as THREE from 'three';

/** At the end of a fragment shader. */
export const MOVES_GLSL = 'gl_FragColor.a = 0.9961;';
/** Whatever is above this stands still. */
export const STILL_FROM = '0.998';

/** Marks all that is drawn with a built-in material; after its own onBeforeCompile is set. */
export function moves<M extends THREE.Material>(m: M): M {
  const own = m.onBeforeCompile.bind(m);
  const key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    own(s, r);
    s.fragmentShader = s.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>\n${MOVES_GLSL}`,
    );
  };
  m.customProgramCacheKey = () => `${key()}-moves`;
  return m;
}
