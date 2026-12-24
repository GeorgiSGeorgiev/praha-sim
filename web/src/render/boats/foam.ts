// White water: the wake behind a boat under way and the foam below the weirs. Flat quads a hair over the
// river; noise drifts through them. Two draws.
import * as THREE from 'three';
import type { BoatsFile } from '../../core/boats';
import { shared } from '../materials';

const LIFT_M = 0.06;
const TIME = { value: 0 };

const NOISE = /* glsl */ `
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}`;

function material(body: string, attrs: string, vary: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: TIME, uNight: shared.uNight },
    vertexShader: `${attrs}
      varying vec2 vUv2; varying float vOn; varying float vDist; varying vec2 vLen;
      void main() { ${vary} vec4 mv = viewMatrix * vec4(w, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; uniform float uNight;
      varying vec2 vUv2; varying float vOn; varying float vDist; varying vec2 vLen;
      ${NOISE}
      void main() { ${body}
        a *= vOn * exp(-vDist / 1400.0);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.86, 0.92, 0.95) * mix(1.0, 0.22, uNight), a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
}

export class Foam {
  readonly wakes: THREE.InstancedMesh;
  weirs: THREE.Mesh | null = null;
  private readonly at: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(readonly capacity: number) {
    // x: 0 at the stern to −1 at the end; z: −1 … 1
    const g = new THREE.PlaneGeometry(1, 2, 8, 2);
    g.rotateX(-Math.PI / 2);
    g.translate(-0.5, 0, 0);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.at.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAt', this.at);
    this.wakes = new THREE.InstancedMesh(
      g,
      material(
        // two arms that open behind the stern, and the churned water between them
        `float s = -vUv2.x; float z = abs(vUv2.y);
         float n = vn(vec2(vUv2.x * vLen.x * 0.5 + uTime * 0.6, vUv2.y * vLen.y * 0.9)) * 0.7 + 0.3 * vn(vUv2 * vLen * 1.7);
         float arm = smoothstep(0.16, 0.0, abs(z - (0.22 + 0.72 * s)));
         float mid = smoothstep(0.3, 0.0, z) * (1.0 - s) * 0.8;
         float a = (arm * 0.55 + mid) * smoothstep(0.25, 0.75, n) * (1.0 - s) * smoothstep(0.0, 0.03, s + 0.01);`,
        'attribute vec3 aAt;',
        'vUv2 = vec2(position.x, position.z); vLen = aAt.yz; vOn = aAt.x; vec3 w = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;',
      ),
      capacity,
    );
    this.wakes.name = 'boat-wakes';
    this.wakes.frustumCulled = false;
    this.wakes.renderOrder = 2;
    this.wakes.count = 0;
  }

  /** The weirs: a band of white water below each line, moving downstream. */
  setWeirs(f: BoatsFile): void {
    const pos: number[] = [];
    const uv: number[] = [];
    for (const w of f.weirs) {
      const width = 5 + 3.2 * w.fall;
      let s = 0;
      for (let i = 0; i + 3 < w.p.length; i += 2) {
        const [ax, az, bx, bz] = [w.p[i]!, w.p[i + 1]!, w.p[i + 2]!, w.p[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        // downstream is north at the two weirs of the upper river and east at Štvanice
        let [nx, nz] = [-(bz - az) / l, (bx - ax) / l];
        if (w.id === 'weir-helmovsky' ? nx < 0 : nz > 0) [nx, nz] = [-nx, -nz];
        const y = w.y + LIFT_M;
        const p = (x: number, z: number, d: number, at: number): void => {
          pos.push(x + nx * d, y, z + nz * d);
          uv.push(at, (d + 1) / (width + 1), width);
        };
        for (const [x, z, d, at] of [
          [ax, az, -1, s], [bx, bz, -1, s + l], [bx, bz, width, s + l],
          [ax, az, -1, s], [bx, bz, width, s + l], [ax, az, width, s],
        ] as const) p(x, z, d, at); // prettier-ignore
        s += l;
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(uv, 3));
    const m = material(
      `float d = vUv2.y; float n = vn(vec2(vUv2.x * 0.9, d * vLen.x * 0.7 - uTime * 1.5)) * 0.6 + 0.4 * vn(vec2(vUv2.x * 2.6, d * vLen.x * 1.6 - uTime * 2.4));
       float a = smoothstep(0.0, 0.1, d) * mix(1.0, smoothstep(0.35, 0.75, n), smoothstep(0.05, 0.3, d)) * pow(1.0 - d, 1.3) * 0.95;`,
      'attribute vec3 aW;',
      'vUv2 = aW.xy; vLen = vec2(aW.z, 0.0); vOn = 1.0; vec3 w = position;',
    );
    m.side = THREE.DoubleSide;
    this.weirs = new THREE.Mesh(g, m);
    this.weirs.name = 'weirs';
    this.weirs.renderOrder = 2;
    this.weirs.matrixAutoUpdate = false;
  }

  begin(dt: number): void {
    this.n = 0;
    TIME.value = (TIME.value + dt) % 3600;
  }

  /** A wake from the stern at (x, z) of a boat going along h. */
  push(x: number, y: number, z: number, h: number, length: number, beam: number, on: number): void {
    if (this.n >= this.capacity || on <= 0.01) return;
    const m = this.wakes.instanceMatrix.array as Float32Array;
    const e = this.n * 16;
    const [c, s] = [Math.cos(h), Math.sin(h)];
    m.fill(0, e, e + 16);
    m[e] = c * length;
    m[e + 2] = s * length;
    m[e + 5] = 1;
    m[e + 8] = -s * beam;
    m[e + 10] = c * beam;
    m[e + 12] = x;
    m[e + 13] = y + LIFT_M;
    m[e + 14] = z;
    m[e + 15] = 1;
    this.at.setXYZ(this.n++, on, length, beam);
  }

  commit(): void {
    this.wakes.count = this.n;
    this.wakes.visible = this.n > 0;
    if (!this.n) return;
    this.wakes.instanceMatrix.needsUpdate = true;
    this.at.needsUpdate = true;
  }

  dispose(): void {
    this.wakes.geometry.dispose();
    (this.wakes.material as THREE.Material).dispose();
    this.weirs?.geometry.dispose();
    (this.weirs?.material as THREE.Material | undefined)?.dispose();
  }
}
