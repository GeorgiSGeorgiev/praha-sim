// The sky dome: the colours of render/air.ts (so the haze over the city always meets it without a seam)
// plus the sun's disc, dithered against bands in the slow gradients of dusk.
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
void main() {
  vec3 d = normalize(vDir);
  vec3 c = airSky(d);
  float s = max(dot(d, uAir[0].xyz), 0.0);
  // a slightly soft disc, larger than life as every lens draws it
  c += uAir[4].rgb * 22.0 * smoothstep(0.99985, 0.99996, s) * smoothstep(-0.012, 0.004, d.y);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}`,
    });
    super(new THREE.SphereGeometry(radius, 24, 12), mat);
    this.frustumCulled = false;
    this.renderOrder = -1;
  }
}
