// The look of a building site: vertex colours; every piece grows out of its foot, the site's own pieces with
// uGrow, a floor of a shell when the building work (uBuild) has come to it. The shadow grows with it.
import * as THREE from 'three';
import { addFade, type FadeUniform } from '../fade';
import { SPAN } from './site-shape';

export interface SiteUniforms {
  uGrow: { value: number };
  uBuild: { value: number };
  uFade: FadeUniform;
}

const DECL = /* glsl */ `
attribute float aFoot;
attribute float aFrom;
uniform float uGrow;
uniform float uBuild;
`;
const GROW = /* glsl */ `
float gs = aFrom < 0.0 ? uGrow : smoothstep(aFrom, aFrom + ${SPAN.toFixed(3)}, uBuild);
transformed.y = aFoot + (transformed.y - aFoot) * gs;
// nothing of a piece that is not there yet: all its corners in one point
if (gs <= 0.0) transformed = vec3(0.0, aFoot, 0.0);
`;

function grows(m: THREE.Material, u: SiteUniforms, key: string): void {
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.uniforms.uGrow = u.uGrow;
    s.uniforms.uBuild = u.uBuild;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${GROW}`);
  };
  m.customProgramCacheKey = () => key;
}

/** `fading`: the variant that dissolves; the steady one draws without the discard. */
export function siteMaterial(u: SiteUniforms, fading: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  grows(m, u, 'site');
  return fading ? addFade(m, u.uFade, 'site') : m;
}

export function siteDepth(u: SiteUniforms): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  grows(m, u, 'site-depth');
  return m;
}
