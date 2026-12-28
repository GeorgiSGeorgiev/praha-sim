// The plain material of things built with GeoBuilder in fixed colours (aircraft, animals): own colour per
// corner, lamps that shine at night, and a dither that fades each one in and out (aOn, per instance or corner).
import * as THREE from 'three';
import { FADE_NOISE_GLSL } from './fade';
import { shared } from './materials';
import { moves } from './moves';

export function fixedMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = shared.uNight;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aFixed;\nattribute float aOn;\nvarying vec4 vFix;\nvarying float vOn;',
      ) // prettier-ignore
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFix = aFixed;\nvOn = aOn;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec4 vFix;\nvarying float vOn;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vFix.rgb;\nif (vFix.a > 1.5) diffuseColor.rgb *= 0.25;') // prettier-ignore
      .replace('#include <emissivemap_fragment>', 'if (vFix.a > 1.5) totalEmissiveRadiance += vFix.rgb * 0.8 * uNight;') // prettier-ignore
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (vOn < 0.999 && ${FADE_NOISE_GLSL} >= vOn) discard;`); // prettier-ignore
  };
  m.customProgramCacheKey = () => 'fixed-colours';
  return moves(m);
}
