// The patch of street a repair digs up (works-layer.ts): one flat quad per site that shows, looked at from
// any angle, a pit with its walls (asphalt, gravel, soil), the pipe on its floor and the new piece in it,
// then the fill, then fresh asphalt. The inside is worked out per pixel (interior mapping): the terrain
// and the road stay whole, nothing is cut out of them. Lit, fogged and shadowed as any Lambert surface.
import * as THREE from 'three';

/** Half the pit's length and width (m), and its full depth. */
export const PIT_L = 2.3;
export const PIT_W = 0.95;
export const PIT_DEEP = 1.7;

/** Instance attribute aPit: depth (m), new pipe (0–1), asphalt laid along x (0–1), alpha. */
export function pitMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aPit;\nvarying vec4 vPit;\nvarying vec3 vAt;\nvarying vec3 vEye;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vPit = aPit;
  vAt = position;
  // the eye in the pit's frame (the instance matrix only turns and moves)
  vec3 e = cameraPosition - instanceMatrix[3].xyz;
  vEye = vec3(dot(e, instanceMatrix[0].xyz), dot(e, instanceMatrix[1].xyz), dot(e, instanceMatrix[2].xyz));`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vPit;
varying vec3 vAt;
varying vec3 vEye;
float pitHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 pitWall(float down, vec2 at) {
  float n = pitHash(floor(at * 14.0));
  if (down < 0.12) return vec3(0.045) * (0.8 + 0.4 * n);
  if (down < 0.42) return vec3(0.24, 0.22, 0.19) * (0.7 + 0.5 * n);
  return vec3(0.17, 0.105, 0.06) * (0.75 + 0.45 * n);
}
vec3 pitInside(vec3 p, vec3 rd, float deep, float fresh) {
  float tf = -deep / min(rd.y, -1e-3);
  float tx = ((rd.x > 0.0 ? ${PIT_L.toFixed(2)} : -${PIT_L.toFixed(2)}) - p.x) / (abs(rd.x) < 1e-4 ? 1e-4 : rd.x);
  float tz = ((rd.z > 0.0 ? ${PIT_W.toFixed(2)} : -${PIT_W.toFixed(2)}) - p.z) / (abs(rd.z) < 1e-4 ? 1e-4 : rd.z);
  float t = min(tf, min(tx, tz));
  vec3 h = p + rd * t;
  vec3 c = t == tf ? vec3(0.15, 0.095, 0.055) * (0.75 + 0.45 * pitHash(floor(h.xz * 12.0)))
    : pitWall(-h.y, t == tx ? h.zy : h.xy);
  c *= 1.0 - 0.5 * clamp(-h.y / ${PIT_DEEP.toFixed(2)}, 0.0, 1.0);
  // the pipe along the pit, laid bare as the dig comes down to it
  float r = 0.17;
  vec2 o = vec2(p.y + ${(PIT_DEEP - 0.3).toFixed(2)}, p.z);
  vec2 d = rd.yz;
  float a = dot(d, d);
  float b = dot(o, d);
  float q = b * b - a * (dot(o, o) - r * r);
  if (q > 0.0) {
    float tp = (-b - sqrt(q)) / a;
    vec3 g = p + rd * tp;
    if (tp > 0.0 && tp < t && abs(g.x) < ${PIT_L.toFixed(2)}) {
      vec3 old = vec3(0.14, 0.09, 0.07);
      vec3 pipe = abs(g.x) < 0.85 ? mix(old, vec3(0.03, 0.12, 0.32), fresh) : old;
      if (abs(abs(g.x) - 0.85) < 0.07) pipe = mix(old, vec3(0.35), fresh);
      c = pipe * (0.55 + 0.6 * clamp((g.y - o.x + p.y) / r, 0.0, 1.0));
    }
  }
  return c;
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
  float edge = max(abs(vAt.x) - ${PIT_L.toFixed(2)}, abs(vAt.z) - ${PIT_W.toFixed(2)});
  float laid = step(vAt.x, mix(-${(PIT_L + 0.3).toFixed(2)}, ${(PIT_L + 0.3).toFixed(2)}, vPit.z)) * step(0.001, vPit.z);
  float grain = pitHash(floor(vAt.xz * 22.0));
  vec3 fill = vec3(0.25, 0.22, 0.18) * (0.7 + 0.5 * grain);
  vec3 tar = vec3(0.022) * (0.75 + 0.5 * grain);
  vec3 inside = vPit.x > 0.02 ? pitInside(vAt, normalize(vAt - vEye), vPit.x, vPit.y) : fill;
  float in0 = step(edge, 0.0);
  diffuseColor.rgb = mix(inside, tar, laid);
  // the asphalt laps a little over the cut; before it only the pit itself shows
  diffuseColor.a = vPit.w * max(in0, laid);
  if (diffuseColor.a < 0.01) discard;`,
      );
  };
  return mat;
}
