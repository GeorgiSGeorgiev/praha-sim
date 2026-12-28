// The one picture every cloud is cut from: soft noise that repeats without a seam, drawn once by the graphics card
// into a half-float texture (8 bits would show as steps when a cloud fills the screen).
// r: heaped clouds, g: their ragged edges, b: streaks of ice cloud, a: where more and fewer clouds are.
// r and a are spread evenly over 0 - 1, so a cloud cover of 0.4 covers about 40 % of the sky.
import * as THREE from 'three';

const SIZE = 1024;

const FRAG = /* glsl */ `
varying vec2 vUv;
vec2 rnd(vec2 p, vec2 per) {
  uvec2 q = uvec2(mod(p, per)) * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334673u;
  uvec2 r = uvec2(n, n * 3812015801u);
  r ^= r >> 15u;
  return vec2(r) / 4294967295.0;
}
float grad(vec2 p, float per) { // gradient noise, about -0.7 ... 0.7
  vec2 i = floor(p), f = fract(p), e = vec2(1.0, 0.0), w = vec2(per);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = rnd(i, w) * 2.0 - 1.0, b = rnd(i + e, w) * 2.0 - 1.0;
  vec2 c = rnd(i + e.yx, w) * 2.0 - 1.0, d = rnd(i + 1.0, w) * 2.0 - 1.0;
  return mix(mix(dot(a, f), dot(b, f - e), u.x), mix(dot(c, f - e.yx), dot(d, f - 1.0), u.x), u.y);
}
float cells(vec2 p, float per) { // round heaps: 1 in the middle of a cell, 0 between them
  p *= per;
  vec2 i = floor(p), f = fract(p);
  float m = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 r = o + rnd(i + o + per, vec2(per)) - f;
    m = min(m, dot(r, r));
  }
  return 1.0 - sqrt(m);
}
float fbm(vec2 p, float per, int n) {
  float s = 0.0, a = 0.5;
  for (int k = 0; k < n; k++) { s += a * grad(p * per + per, per); per *= 2.0; a *= 0.5; }
  return s;
}
float streaks(vec2 p) { // stretched along x
  float s = 0.0, a = 0.5;
  vec2 per = vec2(3.0, 14.0), e = vec2(1.0, 0.0);
  for (int k = 0; k < 6; k++) {
    vec2 u = (p + 1.0) * per;
    vec2 i = floor(u), f = fract(u);
    f = f * f * (3.0 - 2.0 * f);
    s += a * mix(mix(rnd(i, per).x, rnd(i + e, per).x, f.x), mix(rnd(i + e.yx, per).x, rnd(i + 1.0, per).x, f.x), f.y);
    per *= 2.0;
    a *= 0.5;
  }
  return s;
}
float even(float v, float mean, float dev) { // a bell of values spread evenly over 0 - 1
  float t = (v - mean) / dev * 0.85;
  return 0.5 + 0.5 * t / sqrt(1.0 + t * t);
}
void main() {
  vec2 p = vUv;
  vec2 warp = 0.035 * vec2(fbm(p, 5.0, 4), fbm(p.yx, 7.0, 4));
  vec2 w = p + warp + 1.0;
  float heaps = 0.5 * cells(w, 7.0) + 0.3 * cells(w, 15.0) + 0.2 * cells(w, 31.0);
  float g = 0.5 * cells(p + 1.0, 40.0) + 0.3 * cells(p + 1.0, 83.0) + 0.2 * cells(p + 1.0, 167.0);
  vec2 q = p + 0.09 * vec2(fbm(p, 3.0, 4), fbm(p.yx, 4.0, 4));
  gl_FragColor = vec4(even(heaps + 0.9 * fbm(p, 6.0, 6), 0.5, 0.17), g, streaks(q), even(fbm(p, 3.0, 5), 0.0, 0.13));
}`;

let shot: THREE.WebGLRenderTarget | null = null;

/** The noise; drawn at the first call, given back to every later one. */
export function skyNoise(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (shot) return shot.texture;
  shot = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
    anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()),
  });
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  quad.frustumCulled = false;
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(shot);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(was);
  quad.geometry.dispose();
  quad.material.dispose();
  return shot.texture;
}
