// A gentle glow round the brightest spots at golden hour and dusk: the finished picture is copied at a
// quarter of its size, its brightest part blurred and added back. It works on the picture on screen, so
// the scene keeps its cheap direct rendering, and the pass does not run at all while its strength is 0.
import * as THREE from 'three';
import { BLOOM } from './light-config';

const VERT = `varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = `uniform sampler2D tMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0);
    c += texture2D(tMap, vUv + o * uStep).rgb;
  }
  c *= 0.25;
  float hi = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(${BLOOM.from.toFixed(2)}, ${BLOOM.full.toFixed(2)}, hi), 1.0);
}`;

const BLUR = `uniform sampler2D tMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 0.227;
  c += (texture2D(tMap, vUv + uStep * 1.385).rgb + texture2D(tMap, vUv - uStep * 1.385).rgb) * 0.316;
  c += (texture2D(tMap, vUv + uStep * 3.231).rgb + texture2D(tMap, vUv - uStep * 3.231).rgb) * 0.0705;
  gl_FragColor = vec4(c, 1.0);
}`;

const ADD = `uniform sampler2D tMap;
uniform float uStrength;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(tMap, vUv).rgb * uStrength, 1.0); }`;

function pass(fragmentShader: string, extra: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() }, ...extra },
    vertexShader: VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

export class Bloom {
  private frame: THREE.FramebufferTexture | null = null;
  private readonly a = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly b = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly bright = pass(BRIGHT);
  private readonly blur = pass(BLUR);
  private readonly add = pass(ADD, { uStrength: { value: 0 } });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bright);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly size = new THREE.Vector2();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.add.blending = THREE.AdditiveBlending;
    this.add.transparent = true;
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private draw(m: THREE.ShaderMaterial, map: THREE.Texture, to: THREE.WebGLRenderTarget | null): void {
    m.uniforms.tMap!.value = map;
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  /** Add the glow to the picture just rendered to the canvas. */
  render(strength: number): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    if (w < 8 || h < 8) return;
    if (!this.frame || this.frame.image.width !== w || this.frame.image.height !== h) {
      this.frame?.dispose();
      this.frame = new THREE.FramebufferTexture(w, h);
      this.frame.minFilter = this.frame.magFilter = THREE.LinearFilter;
      this.a.setSize(w >> 2, h >> 2);
      this.b.setSize(w >> 2, h >> 2);
    }
    const auto = r.autoClear;
    r.autoClear = false;
    r.copyFramebufferToTexture(this.frame);
    this.bright.uniforms.uStep!.value.set(1 / w, 1 / h);
    this.draw(this.bright, this.frame, this.a);
    for (const k of [1, 2.6]) {
      this.blur.uniforms.uStep!.value.set((4 * k) / w, 0);
      this.draw(this.blur, this.a.texture, this.b);
      this.blur.uniforms.uStep!.value.set(0, (4 * k) / h);
      this.draw(this.blur, this.b.texture, this.a);
    }
    this.add.uniforms.uStrength!.value = strength * BLOOM.strength;
    this.draw(this.add, this.a.texture, null);
    r.autoClear = auto;
  }

  dispose(): void {
    this.frame?.dispose();
    this.a.dispose();
    this.b.dispose();
    for (const m of [this.bright, this.blur, this.add]) m.dispose();
    this.quad.geometry.dispose();
  }
}
