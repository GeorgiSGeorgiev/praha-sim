// The sky dome: the colours of render/air.ts (so the haze over the city always meets it without a seam); heaped clouds
// with a flat dark foot and bright tops, lit by the sun where it stands, that pass overhead in true perspective; streaks
// of ice cloud above them; the sun's disc, the moon in its phase, the stars; lightning in the clouds; a rainbow
// opposite a low sun in a shower. Dithered against bands in the slow gradients of dusk.
import * as THREE from 'three';
import type { TierName } from '../core/tier';
import { AIR_DECL, AIR_SKY, airUniform } from './air';
import { skyNoise } from './sky-noise';

/** Heights (m) of the foot and the thickness of the heaped clouds, and of the ice clouds; m the noise spans. */
export const CLOUDS = { base: 1200, thick: 1500, ice: 7500, tile: 9000, iceTile: 42000 } as const;
/** Slices through a cloud per graphics tier. */
const STEPS: Record<TierName, number> = { low: 3, medium: 5, high: 7 };
const f1 = (v: number): string => v.toFixed(1);

const FRAG = /* glsl */ `${AIR_DECL}${AIR_SKY}
varying vec3 vWay;
uniform sampler2D uNoise;
uniform vec2 uDrift; // how far the wind has carried the clouds (m)
uniform vec4 uCloudSun; // sunlight on the clouds; how closed the deck is
uniform vec4 uCloudFoot; // light on their shaded feet; storm
uniform vec4 uMoon; // direction, brightness
uniform vec4 uNightSky; // stars; turn of the sky (cos, sin); rainbow
uniform vec4 uStrike; // direction of the lightning, brightness now
float rnd3(vec3 p) {
  uvec3 q = uvec3(ivec3(p) + 4096) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (q.x ^ q.y ^ q.z) * 1597334673u;
  return float(n ^ (n >> 15u)) / 4294967295.0;
}
float cloudAt(vec2 p, float h, float cover, float rough) {
  vec4 n = texture2D(uNoise, p / ${f1(CLOUDS.tile)});
  // round tops: the higher the slice the less of a cloud it cuts; ragged by finer noise near by
  return mix(n.r, n.a, 0.36) - (1.0 - cover) - 0.34 * h * h - rough * (0.62 - n.g) * (0.35 + 0.65 * h);
}
vec3 stars(vec3 d) {
  vec3 q = 46.0 * vec3(d.x, d.y * uNightSky.y - d.z * uNightSky.z, d.y * uNightSky.z + d.z * uNightSky.y);
  float px = max(length(fwidth(q)), 0.012);
  vec3 c = floor(q);
  vec3 s = 46.0 * normalize(c + 0.5 + 0.7 * (vec3(rnd3(c), rnd3(c + 17.0), rnd3(c + 41.0)) - 0.5));
  float big = rnd3(c + 71.0);
  if (floor(s) != c || big < 0.86) return vec3(0.0);
  float r = length(q - s) / px;
  float mag = pow((big - 0.86) / 0.14, 5.0);
  return mix(vec3(1.0, 0.84, 0.68), vec3(0.75, 0.86, 1.0), rnd3(c + 97.0)) * (0.05 + 0.95 * mag) * exp(-r * r * 0.9);
}
void main() {
  vec3 d = normalize(vWay);
  vec3 c = airSky(d);
  float s = max(dot(d, uAir[0].xyz), 0.0);
  float clear = 1.0; // what the clouds let through of what stands behind them
  vec3 cloud = vec3(0.0);
  float cover = uAir[13].w;
  cover -= 0.75 * cover * (1.0 - cover); // (seen from the side the heaps hide more sky than they cover)
  float veil = smoothstep(0.012, 0.16, d.y); // clouds melt into the haze at the horizon
  if (veil > 0.0) {
    // the world is round: a layer comes down to the horizon instead of running out for ever
    float slope = 1.0 / (d.y + 0.05);
    float forward = s * s;
    forward *= forward;
    if (cover > 0.03) { // heaped clouds, slice by slice from their feet up
      float closed = uCloudSun.w;
      vec2 sun = uAir[0].xz * (420.0 / max(uAir[0].y + 0.35, 0.35));
      float rough = 0.06 + 0.3 * (1.0 - smoothstep(4.0, 14.0, slope));
      float soft = mix(5.5, 2.6, closed);
      for (int k = 0; k < STEPS; k++) {
        float h = (float(k) + 0.5) / float(STEPS);
        vec2 p = cameraPosition.xz + d.xz * slope * (${f1(CLOUDS.base)} + h * ${f1(CLOUDS.thick)}) + uDrift;
        float v = cloudAt(p, h, cover, rough);
        if (v > 0.0) {
          float thick = min(v * soft, 1.0);
          float a = 1.0 - exp(-thick * 16.0 / float(STEPS));
          float shade = max(cloudAt(p + sun, h + 0.25, cover, 0.1), 0.0); // cloud between here and the sun
          float lit = exp(-shade * 5.0) * (0.5 + 0.5 * h) * (0.72 + 0.28 * thick);
          lit += forward * 0.9 * exp(-thick * 3.0); // the bright rim of a cloud before the sun
          vec3 col = uCloudFoot.rgb * (0.84 + 0.36 * h - 0.14 * thick * (1.0 - closed)) + uCloudSun.rgb * lit;
          // a closed deck: grey with a slow swell in it
          col = mix(col, uCloudFoot.rgb * (1.16 - (0.5 + 0.25 * uCloudFoot.w) * v), closed);
          cloud += clear * a * col;
          clear *= 1.0 - a;
          if (clear < 0.02) break; // (nothing is seen through it any more)
        }
      }
    }
    // ice cloud high above: thin streaks
    vec2 q = (cameraPosition.xz + d.xz * slope * ${f1(CLOUDS.ice)}) / ${f1(CLOUDS.iceTile)} + uDrift * 0.00002;
    vec4 n = texture2D(uNoise, vec2(0.94 * q.x - 0.34 * q.y, 0.34 * q.x + 0.94 * q.y));
    float ice = smoothstep(0.42, 0.95, n.b * 0.75 + n.a * (0.28 + 0.2 * cover)) * 0.5 * (1.0 - uCloudSun.w);
    cloud += clear * ice * (uCloudFoot.rgb * 0.95 + uCloudSun.rgb * (0.5 + forward));
    clear *= 1.0 - ice;
    if (uStrike.w > 0.0) { // lightning: the cloud lights up from inside round the bolt
      float g = max(dot(d, uStrike.xyz), 0.0);
      float ragged = 0.55 + 0.9 * texture2D(uNoise, d.xz * slope * 0.12).r;
      cloud += (1.0 - clear) * vec3(0.72, 0.78, 1.0) * uStrike.w * ragged * (0.1 + 1.5 * pow(g, 60.0) + 0.5 * pow(g, 9.0));
    }
    cloud *= veil;
    clear = 1.0 - (1.0 - clear) * veil;
  }
  // behind the clouds: stars, moon, sun
  vec3 far = vec3(0.0);
  if (uNightSky.x > 0.0) far += stars(d) * uNightSky.x * smoothstep(0.02, 0.3, d.y);
  float m = dot(d, uMoon.xyz);
  if (uMoon.w > 0.0 && m > 0.98) {
    // the disc, larger than life as a lens shows it, lit from where the sun is
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), uMoon.xyz));
    vec3 up = cross(uMoon.xyz, side);
    vec2 o = vec2(dot(d, side), dot(d, up)) / 0.0072;
    float r2 = dot(o, o);
    vec3 n = side * o.x + up * o.y - uMoon.xyz * sqrt(max(1.0 - r2, 0.0));
    float seas = 0.72 + 0.5 * smoothstep(0.25, 0.75, texture2D(uNoise, o * 0.035 + 0.31).r);
    float day = smoothstep(-0.06, 0.14, dot(n, uAir[0].xyz)) * seas + 0.012;
    far += uMoon.w * vec3(1.0, 0.96, 0.88) * day * (1.0 - smoothstep(0.9, 1.05, r2));
    far += uMoon.w * vec3(0.021, 0.0245, 0.0315) * exp(-0.35 * sqrt(r2));
  }
  // a slightly soft disc, larger than life as every lens draws it
  far += uAir[4].rgb * 22.0 * smoothstep(0.99985, 0.99996, s) * smoothstep(-0.012, 0.004, d.y);
  c = (c + far) * clear + cloud;
  if (uNightSky.w > 0.0) {
    // the rainbow: 40 (violet) to 42 degrees (red) round the point opposite the sun, brighter inside it
    float a = degrees(acos(clamp(-dot(d, uAir[0].xyz), -1.0, 1.0)));
    float t = (a - 39.8) / 2.6;
    vec3 bow = max(1.0 - 3.4 * abs(vec3(t - 0.85, t - 0.5, t - 0.15)), 0.0);
    bow = bow * vec3(0.3, 0.24, 0.32) + 0.035 * (1.0 - smoothstep(30.0, 41.0, a));
    c += uNightSky.w * smoothstep(0.0, 0.06, d.y) * bow;
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}`;

export class GradientSky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  /** What the shader above is told (render/sky-look.ts fills it). */
  readonly look = {
    drift: new THREE.Vector2(),
    sun: new THREE.Vector4(),
    foot: new THREE.Vector4(),
    moon: new THREE.Vector4(0, -1, 0, 0),
    night: new THREE.Vector4(0, 1, 0, 0),
    strike: new THREE.Vector4(0, 1, 0, 0),
  };

  constructor(radius: number, tier: TierName) {
    const noise: THREE.IUniform<THREE.Texture | null> = { value: null };
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { STEPS: STEPS[tier] },
      vertexShader: `varying vec3 vWay;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWay = w.xyz - cameraPosition;
  vec4 p = projectionMatrix * viewMatrix * w;
  gl_Position = p.xyww; // always at the far plane
}`,
      fragmentShader: FRAG,
    });
    super(new THREE.SphereGeometry(radius, 24, 12), mat);
    const L = this.look;
    mat.uniforms = {
      uAir: airUniform,
      uNoise: noise,
      uDrift: { value: L.drift },
      uCloudSun: { value: L.sun },
      uCloudFoot: { value: L.foot },
      uMoon: { value: L.moon },
      uNightSky: { value: L.night },
      uStrike: { value: L.strike },
    };
    this.frustumCulled = false;
    // after everything solid: only the pixels where the sky shows are worked out (it was drawn first)
    this.renderOrder = 0.9;
    this.onBeforeRender = (renderer) => {
      noise.value ??= skyNoise(renderer);
    };
  }
}
