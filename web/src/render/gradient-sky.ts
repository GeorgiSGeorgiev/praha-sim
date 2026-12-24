// The sky dome: the colours of render/air.ts (so the haze over the city always meets it without a seam),
// drifting clouds (uAir[13].w: cloud cover) and the sun's disc, dithered against bands in the slow gradients of dusk.
import * as THREE from 'three';
import { AIR_DECL, AIR_SKY, airUniform } from './air';

export class GradientSky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  constructor(radius: number) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uAir: airUniform },
      vertexShader: `varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}`,
      fragmentShader: `${AIR_DECL}${AIR_SKY}
varying vec3 vDir;
float skyHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x), mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = airSky(d);
  float cover = uAir[13].w;
  float veil = smoothstep(0.02, 0.2, d.y); // clouds melt into the haze at the horizon
  float cloud = 0.0;
  if (cover > 0.02 && veil > 0.0) {
    // a flat deck of clouds, seen in perspective, drifting with the west wind
    vec2 q = d.xz / (d.y + 0.12) * 1.6 + vec2(uAir[0].w * 0.006, 0.0);
    float n = 0.52 * skyNoise(q) + 0.28 * skyNoise(q * 2.3 + 7.1) + 0.2 * skyNoise(q * 5.1 - 3.7);
    float edge = 0.78 - 0.72 * cover;
    cloud = smoothstep(edge, edge + 0.26, n) * veil;
    // lit from above: thick parts darker, thin ones bright; on a closed deck the pattern stays faint
    float bright = dot(uAir[2].rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 white = mix(vec3(bright), uAir[2].rgb + uAir[3].rgb * 0.5, 0.5) * (1.28 - 0.5 * smoothstep(0.4, 0.9, n));
    c = mix(c, white, cloud * mix(0.85, 0.5, smoothstep(0.7, 1.0, cover)));
  }
  float s = max(dot(d, uAir[0].xyz), 0.0);
  // a slightly soft disc, larger than life as every lens draws it
  c += (1.0 - cloud) * uAir[4].rgb * 22.0 * smoothstep(0.99985, 0.99996, s) * smoothstep(-0.012, 0.004, d.y);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}`,
    });
    super(new THREE.SphereGeometry(radius, 24, 12), mat);
    this.frustumCulled = false;
    // after everything solid: only the pixels where the sky shows are worked out (it was drawn first)
    this.renderOrder = 0.9;
  }
}
