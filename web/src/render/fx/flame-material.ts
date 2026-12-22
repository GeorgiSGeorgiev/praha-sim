// The look of fire and smoke (user 2026-12-22: "fire needs to be more satisfying and scary at the same
// time"). Everything that burns is one instanced mesh of quads, told apart by aParam.w:
//   0 the fire inside a window, on the wall's plane;  1 a tongue of flame standing at a window or on the
//   roof, turned to the camera;  2 a ball of fire rolling up from it, burning out to soot;  3 an ember;
//   4 the light of the fire on what is round it.
// The shapes come from one small tiling noise texture made at start (no asset), scrolled upwards and used
// to eat the flame away from its edges: white-hot inside, orange, then dark red at the rim. The blending
// is premultiplied, so hot parts add light and soot covers. The motion runs in the vertex shader.
import * as THREE from 'three';
import { shared } from '../materials';

export const FLAME = { window: 0, tongue: 1, ball: 2, ember: 3, light: 4 } as const;

const SIZE = 128;
let noise: THREE.DataTexture | null = null;

/** A tiling texture of two independent fractal noises (red, green), stretched to the full range. */
export function noiseTexture(): THREE.DataTexture {
  if (noise) return noise;
  const px = new Uint8Array(SIZE * SIZE * 4);
  const hash = (x: number, y: number, s: number): number => {
    const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const f = new Float32Array(SIZE * SIZE);
  for (let c = 0; c < 2; c++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        let v = 0;
        let amp = 1;
        for (let o = 0, p = 4; o < 4; o++, p *= 2, amp *= 0.55) {
          const gx = (x / SIZE) * p;
          const gy = (y / SIZE) * p;
          const x0 = Math.floor(gx);
          const y0 = Math.floor(gy);
          const tx = gx - x0;
          const ty = gy - y0;
          const u = tx * tx * (3 - 2 * tx);
          const w = ty * ty * (3 - 2 * ty);
          const s = c * 17 + o * 5;
          const a = hash(x0, y0, s) * (1 - u) + hash((x0 + 1) % p, y0, s) * u;
          const b = hash(x0, (y0 + 1) % p, s) * (1 - u) + hash((x0 + 1) % p, (y0 + 1) % p, s) * u;
          v += amp * (a * (1 - w) + b * w);
        }
        f[y * SIZE + x] = v;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    for (let i = 0; i < f.length; i++) px[i * 4 + c] = ((f[i]! - lo) / (hi - lo)) * 255;
  }
  noise = new THREE.DataTexture(px, SIZE, SIZE, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

const FLAME_VERT = /* glsl */ `
attribute vec4 aBase;  // x, y, z, seed
attribute vec4 aParam; // width, height, strength, kind
attribute vec3 aDir;   // outward normal x, z; how far it leans out (m)
uniform float uTime;
uniform vec2 uWind;
varying vec2 vP;     // across -1..1, up 0..1 (tongues, windows), else -1..1 both
varying vec4 vF;     // strength, life 0..1, seed, kind
varying vec2 vScale; // the quad's size (m): the noise keeps its grain on big and small flames
varying float vFogD;
void main() {
  float seed = aBase.w;
  float kind = aParam.w;
  float s = aParam.z;
  float ph = 0.0;
  vec3 n = vec3(aDir.x, 0.0, aDir.y);
  vec3 p = aBase.xyz;
  vec3 toCam = normalize(cameraPosition - p);
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  vec3 up = vec3(0.0, 1.0, 0.0);
  float w = aParam.x;
  float h = aParam.y;
  vec2 q = position.xy; // -0.5..0.5
  vP = vec2(q.x * 2.0, q.y + 0.5);
  if (kind < 0.5) {
    right = vec3(-n.z, 0.0, n.x);
    p += right * (q.x * w) + up * (q.y * h);
  } else if (kind < 1.5) {
    // it breathes: taller and lower, never gone
    float b = 0.82 + 0.18 * sin(uTime * (2.1 + seed * 1.7) + seed * 40.0) + 0.1 * sin(uTime * 6.3 + seed * 90.0);
    h *= mix(0.35, 1.0, s) * b;
    w *= mix(0.6, 1.0, s);
    float y = vP.y;
    // out of the window first, then up; the wind takes the tip
    p += n * aDir.z * (1.0 - exp(-3.0 * y)) + vec3(uWind.x, 0.0, uWind.y) * y * y * h * 0.5;
    // seen from above it lies back a little, so it does not flatten to a line
    vec3 lie = normalize(mix(up, normalize(cross(toCam, right)), 0.45 * clamp(toCam.y, 0.0, 1.0)));
    if (lie.y < 0.0) lie = -lie;
    p += right * (q.x * w) + lie * (y * h) + toCam * 0.7;
  } else if (kind < 2.5) {
    float T = mix(1.1, 1.9, fract(seed * 7.13));
    ph = fract(uTime / T + seed * 11.0);
    float r = w * mix(0.45, 1.25, sqrt(ph)) * mix(0.5, 1.0, s);
    p += n * aDir.z * (1.0 - exp(-4.0 * ph)) + up * (h * ph) + vec3(uWind.x, 0.0, uWind.y) * h * ph * ph;
    p += right * sin(seed * 91.0 + ph * 3.0) * w * 0.35;
    float a = seed * 6.28 + (fract(seed * 31.0) - 0.5) * 2.4 * ph;
    vec2 k = vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
    up = normalize(cross(toCam, right));
    p += (right * k.x + up * k.y) * r + toCam * 0.9;
    vP = q * 2.0;
    w = h = r;
  } else if (kind < 3.5) {
    float T = mix(2.2, 4.8, fract(seed * 5.7));
    ph = fract(uTime / T + seed * 17.0);
    p += up * (h * ph) + n * 1.5 * ph + vec3(uWind.x, 0.0, uWind.y) * h * ph * 1.2;
    float sw = 0.4 + 2.2 * ph;
    p.x += sin(uTime * 2.3 + seed * 70.0) * sw;
    p.z += cos(uTime * 1.9 + seed * 50.0) * sw;
    up = normalize(cross(toCam, right));
    // never thinner than about a pixel or two, or it would flicker away in the distance
    float r = max(w, distance(cameraPosition, p) * 0.0022);
    p += (right * q.x + up * q.y) * r;
    vP = q * 2.0;
  } else {
    up = normalize(cross(toCam, right));
    float b = 0.88 + 0.12 * sin(uTime * 7.0 + seed * 20.0) * sin(uTime * 3.1 + seed * 9.0);
    p += (right * q.x + up * q.y) * w * b + toCam * 1.5;
    vP = q * 2.0;
  }
  if (s <= 0.004) p = vec3(1e7); // not burning: no pixels
  vF = vec4(s, ph, seed, kind);
  vScale = vec2(w, h);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vFogD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FLAME_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uNight;
uniform vec3 fogColor;
uniform float fogNear;
uniform float fogFar;
varying vec2 vP;
varying vec4 vF;
varying vec2 vScale;
varying float vFogD;
vec3 hot(float h) {
  vec3 c = mix(vec3(0.20, 0.025, 0.0), vec3(0.92, 0.22, 0.02), smoothstep(0.02, 0.32, h));
  c = mix(c, vec3(1.0, 0.56, 0.07), smoothstep(0.28, 0.58, h));
  return mix(c, vec3(1.0, 0.95, 0.68), smoothstep(0.58, 0.98, h));
}
void main() {
  float s = vF.x;
  float ph = vF.y;
  float seed = vF.z;
  float kind = vF.w;
  vec3 c;
  float a;    // how much is there
  float cover; // how much of what is behind it hides (the rest only adds light)
  if (kind < 0.5) {
    // the room behind the window burns: brightest at the bottom, rolling
    vec2 uv = vec2(vP.x * 0.22 + seed * 7.0, vP.y * 0.4 - uTime * 0.55);
    float n = texture2D(uNoise, uv).r * 0.65 + texture2D(uNoise, uv * 2.1 + 0.37).g * 0.35;
    float h = (0.45 + 0.75 * s) * (0.55 + 0.9 * n) - vP.y * 0.22;
    a = smoothstep(1.0, 0.86, abs(vP.x)) * smoothstep(0.0, 0.05, vP.y) * smoothstep(1.0, 0.94, vP.y);
    a *= smoothstep(0.0, 0.25, s);
    c = hot(h);
    cover = 0.95;
  } else if (kind < 1.5) {
    float y = vP.y;
    float t = uTime * (1.0 + 0.25 * seed);
    vec2 g = vec2(vScale.x * 0.5, vScale.y) * 0.16;
    float n1 = texture2D(uNoise, vec2(vP.x * g.x + seed * 5.3, y * g.y - t * 0.62)).r;
    float n2 = texture2D(uNoise, vec2(vP.x * g.x * 2.3 - seed * 3.1, y * g.y * 1.9 - t * 1.15)).g;
    // the flame sways more the higher it gets
    float x = vP.x + (n1 - 0.5) * 1.5 * y;
    float prof = mix(0.78, 0.16, y * y) * smoothstep(-0.12, 0.16, y);
    float f = 1.0 - abs(x) / max(prof, 0.02);
    f = f * 0.9 + (n2 * 0.6 + n1 * 0.4 - 0.52) * 1.9 - y * y * 0.95 + 0.12;
    a = smoothstep(0.0, 0.22, f) * smoothstep(1.0, 0.75, y) * smoothstep(1.0, 0.82, abs(vP.x));
    c = hot(clamp(f * 1.05 + 0.18 - y * 0.32, 0.0, 1.0));
    a *= smoothstep(0.0, 0.2, s);
    cover = 0.55;
  } else if (kind < 2.5) {
    float d = length(vP);
    vec2 uv = vP * vScale.x * 0.085 + vec2(seed * 9.7, seed * 4.1 - uTime * 0.12);
    float n = texture2D(uNoise, uv).r * 0.6 + texture2D(uNoise, uv * 2.3 + 0.21).g * 0.4;
    // it burns away from the rim and from holes inside
    float f = (1.0 - d) * 1.35 + (n - 0.5) * 1.6 - ph * 0.85;
    a = smoothstep(0.02, 0.3, f) * smoothstep(1.0, 0.8, d) * smoothstep(0.0, 0.1, ph) * smoothstep(1.0, 0.8, ph);
    float h = f * 1.0 + 0.25 - ph * 0.75;
    float soot = smoothstep(0.35, 0.85, ph);
    c = mix(hot(clamp(h, 0.0, 1.0)), vec3(0.045, 0.035, 0.03), soot * smoothstep(0.55, 0.1, h));
    a *= mix(0.5, 0.9, s) * smoothstep(0.0, 0.2, s) * (1.0 - 0.35 * soot);
    cover = mix(0.5, 1.0, soot);
  } else if (kind < 3.5) {
    a = smoothstep(1.0, 0.2, length(vP)) * smoothstep(0.0, 0.05, ph) * smoothstep(1.0, 0.6, ph) * s;
    a *= 0.6 + 0.4 * sin(uTime * 13.0 + seed * 60.0);
    c = mix(vec3(1.0, 0.75, 0.3), vec3(1.0, 0.3, 0.05), ph);
    cover = 0.2;
  } else {
    float d = 1.0 - min(1.0, length(vP));
    a = d * d * s * mix(0.12, 0.42, uNight);
    c = vec3(1.0, 0.42, 0.10);
    cover = 0.0;
  }
  if (a < 0.004) discard;
  float fg = smoothstep(fogNear, fogFar, vFogD);
  gl_FragColor = vec4(mix(c, fogColor, fg) * a, a * cover);
}`;

const SMOKE_VERT = /* glsl */ `
attribute vec4 aBase;  // x, y, z, seed
attribute vec4 aParam; // size, rise, strength, how white
attribute vec3 aDir;   // outward normal x, z; heat below it 0..1
uniform float uTime;
uniform vec2 uWind;
varying vec2 vP;
varying vec4 vF; // strength, life, seed, white
varying float vHeat;
varying float vFogD;
void main() {
  float seed = aBase.w;
  float T = mix(6.0, 11.0, fract(seed * 7.13));
  float ph = fract(uTime / T + seed);
  float rise = aParam.y;
  vec3 p = aBase.xyz;
  // it leaves the window outwards, rises fast at first and drifts off as it cools
  p.xz += aDir.xy * 2.2 * (1.0 - exp(-6.0 * ph));
  p.y += rise * (1.0 - exp(-1.9 * ph)) * 1.17;
  p.xz += uWind * rise * ph * ph * 1.3;
  p.x += sin(seed * 91.0 + ph * 5.0) * 2.0 * ph;
  p.z += cos(seed * 53.0 + ph * 4.0) * 2.0 * ph;
  float size = aParam.x * mix(0.35, 2.3, pow(ph, 0.7));
  float a = seed * 6.28 + (fract(seed * 13.0) - 0.5) * 1.6 * ph;
  vec2 q = vec2(position.x * cos(a) - position.y * sin(a), position.x * sin(a) + position.y * cos(a));
  if (aParam.z <= 0.004) p = vec3(1e7);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += q * size;
  vP = position.xy * 2.0;
  vF = vec4(aParam.z, ph, seed, aParam.w);
  vHeat = aDir.z;
  vFogD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const SMOKE_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uNight;
uniform vec3 fogColor;
uniform float fogNear;
uniform float fogFar;
varying vec2 vP;
varying vec4 vF;
varying float vHeat;
varying float vFogD;
void main() {
  float d = length(vP);
  float ph = vF.y;
  vec2 uv = vP * 0.2 + vec2(vF.z * 9.7, vF.z * 4.3 - uTime * 0.03);
  float n = texture2D(uNoise, uv).r;
  float m = texture2D(uNoise, uv * 2.4 + 0.3).g;
  float f = (1.0 - d) * 1.5 + (n * 0.65 + m * 0.35 - 0.5) * 1.5 - ph * 0.45;
  float a = smoothstep(0.0, 0.75, f) * smoothstep(1.0, 0.75, d);
  a *= smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.45, 1.0, ph)) * vF.x;
  if (a < 0.006) discard;
  // billows: lighter on top, darker in the folds; steam where water is on the fire
  float lit = 0.65 + 0.5 * (n - 0.5) + 0.25 * vP.y;
  vec3 c = mix(mix(vec3(0.05, 0.047, 0.045), vec3(0.24, 0.23, 0.225), ph), vec3(0.80, 0.80, 0.80), vF.w) * lit;
  c *= mix(1.0, 0.5, uNight);
  // the fire below shines into it
  c += vec3(0.95, 0.30, 0.05) * vHeat * exp(-7.0 * ph) * (0.35 + 0.65 * m);
  gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogNear, fogFar, vFogD)), a * 0.92);
}`;

function material(
  vert: string,
  frag: string,
  time: { value: number },
  wind: THREE.Vector2,
): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uWind: { value: wind } }]),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  m.uniforms.uTime = time;
  m.uniforms.uNight = shared.uNight;
  m.uniforms.uNoise = { value: noiseTexture() };
  return m;
}

export function flameMaterial(time: { value: number }, wind: THREE.Vector2): THREE.ShaderMaterial {
  const m = material(FLAME_VERT, FLAME_FRAG, time, wind);
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  return m;
}

export function smokeMaterial(time: { value: number }, wind: THREE.Vector2): THREE.ShaderMaterial {
  return material(SMOKE_VERT, SMOKE_FRAG, time, wind);
}
