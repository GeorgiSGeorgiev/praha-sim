// The light of a film set at night (user 2026-12-27: each set in its own mood): pools of coloured light on the ground
// under lamps and neon, shafts that show in fog, bright windows and muzzle flashes. One draw for all of it: quads that
// add light, soft at the edge, and leave no depth, so they never fight with the panels behind them.
import * as THREE from 'three';
import { shared } from '../materials';

/** Lies on the ground, stands in a wall (turned by h), faces the camera, a shaft from a lamp down; a level bank of mist
 *  that also hides what is under it; the dark round a set, where the street lamps are off (put before the light); a
 *  cloud of fog that faces the camera and hides what is behind it. */
export const GLOW = { pool: 0, wall: 1, ball: 2, shaft: 3, mist: 4, shade: 5, cloud: 6 } as const;
const MOST = 420;

const VERT = /* glsl */ `
attribute vec4 aAt; // x, y, z, heading
attribute vec4 aSize; // wide, high, kind, strength
attribute vec3 aTint;
varying vec2 vQ;
varying vec4 vTint;
varying float vKind;
varying vec2 vLevel;
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 p = aAt.xyz;
  float c = cos(aAt.w);
  float s = sin(aAt.w);
  vQ = position.xy * 2.0;
  vKind = aSize.z;
  vTint = vec4(aTint, aSize.w);
  vec4 mvPosition;
  if (aSize.z < 0.5 || (aSize.z > 3.5 && aSize.z < 5.5)) {
    vec2 q = position.xy * aSize.xy;
    p += vec3(q.x * c - q.y * s, 0.0, q.x * s + q.y * c);
    mvPosition = viewMatrix * vec4(p, 1.0);
  } else if (aSize.z < 1.5) {
    p += vec3(-s * position.x * aSize.x, position.y * aSize.y, c * position.x * aSize.x);
    mvPosition = viewMatrix * vec4(p, 1.0);
  } else if (aSize.z < 2.5 || aSize.z > 5.5) {
    mvPosition = viewMatrix * vec4(p, 1.0);
    // (a lamp's glare is before the body it sits in, not cut by it)
    if (aSize.z < 2.5) mvPosition.xyz *= 1.0 - min(0.6, 0.45 * aSize.x) / max(1.0, length(mvPosition.xyz));
    mvPosition.xy += position.xy * aSize.xy;
  } else {
    // a shaft: turns round its axis to the eye, narrow at the lamp, wide at the ground
    vec3 a = vec3(c, 0.0, s) * aSize.x;
    vec3 way = normalize(vec3(a.x, -aSize.y, a.z));
    vec3 mid = p + 0.5 * vec3(a.x, -aSize.y, a.z);
    vec3 side = normalize(cross(way, cameraPosition - mid));
    float u = 0.5 - position.y;
    p += u * vec3(a.x, -aSize.y, a.z) + side * position.x * mix(0.7, aSize.y * 0.75, u);
    mvPosition = viewMatrix * vec4(p, 1.0);
  }
  if (aSize.w <= 0.004) mvPosition = vec4(0.0, 0.0, 1e6, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  vTint.w *= exp(mvPosition.z / 2600.0);
  vLevel = vec2(cameraPosition.y - p.y, -mvPosition.z);
}`;

const FRAG = /* glsl */ `
varying vec2 vQ;
varying vec4 vTint;
varying float vKind;
varying vec2 vLevel;
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  float a;
  if (vKind > 0.5 && vKind < 1.5) {
    // (a lamp from afar: a soft oval, no corner anywhere)
    a = smoothstep(1.0, 0.0, length(vQ)) * 1.25;
  }
  else if (vKind > 2.5 && vKind < 3.5) {
    float u = 0.5 - 0.5 * vQ.y;
    a = pow(max(1.0 - abs(vQ.x), 0.0), 1.5) * (1.0 - u) * smoothstep(0.0, 0.05, u) * 0.8;
  } else {
    float d = min(length(vQ), 1.0);
    a = (1.0 - d) * (1.0 - d) * (1.0 + 2.0 * d);
  }
  a *= vTint.w;
  // (a bank of fog at the height of the eye would end in a hard line)
  if (vKind > 3.5 && vKind < 4.5) a *= smoothstep(0.0, 0.035, abs(vLevel.x) / max(vLevel.y, 0.1));
  if (a < 0.003) discard;
  gl_FragColor = vKind > 4.5 && vKind < 5.5 ? vec4(0.0, 0.0, 0.0, a) : vec4(pow(vTint.rgb, vec3(1.0 / 2.2)) * a, vKind > 3.5 ? a : 0.0);
}`;

export class Glow {
  readonly mesh: THREE.InstancedMesh;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly c = new THREE.Color();
  n = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.PlaneGeometry(1, 1);
    const attr = (name: string, k: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MOST * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.at = attr('aAt', 4);
    this.size = attr('aSize', 4);
    this.tint = attr('aTint', 3);
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      // light adds (alpha 0), mist and shade also cover (alpha > 0)
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(g, m, MOST);
    this.mesh.name = 'street-glow';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  /** How dark it is: 0 by day, 1 at night. */
  get night(): number {
    return shared.uNight.value;
  }

  put(
    kind: number,
    x: number,
    y: number,
    z: number,
    h: number,
    wide: number,
    high: number,
    hex: number,
    strength: number,
  ): void {
    if (this.n >= MOST || strength <= 0.004) return;
    const i = this.n++;
    this.at.setXYZW(i, x, y, z, h);
    this.size.setXYZW(i, wide, high, kind, strength);
    this.c.setHex(hex);
    this.tint.setXYZ(i, this.c.r, this.c.g, this.c.b);
  }

  commit(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const a of [this.at, this.size, this.tint]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
