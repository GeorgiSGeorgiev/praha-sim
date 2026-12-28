// A steady picture while the camera moves (user 2026-12-28: thin lines of far windows, ornaments and small details
// flickered). A line thinner than a pixel is hit in one frame and missed in the next. So every picture is drawn from a
// place a fraction of a pixel beside the last one, and laid over what the pictures before it showed, moved to where the
// camera sees it now: over a few frames a pixel takes the mean of all that lies in it. Costs one pass over the picture,
// where four samples a pixel would cost a third of the frame on the graphics of a laptop.
//
// The past counts in full where the depth says that the same surface was there. Where another one was, and for what moves
// by itself (people, cars, boats: moves.ts), it counts only within the colours that lie round the pixel now, or it would
// leave a trail. Rain, snow and spray are too thin and fast for that and are drawn over the finished picture.
import * as THREE from 'three';
import { AIR, AIR_ROW } from './air';
import { STILL_FROM } from './moves';

/** Objects on this layer are drawn after the pictures are laid over each other. */
export const AFTER_LAYER = 5;
/** Places within the pixel, one after the other (Halton 2, 3). */
const PLACES = 8;
/** The new picture's share: at rest, and where the picture moves by a pixel or more (a longer past would blur it). */
const NEW = [0.1, 0.2] as const;
/** How sharp the past is looked up: 0.5 is plain Catmull-Rom, which gets softer with every picture (tests/visual/sharpness.mjs). */
const SHARP = 0.75;

const halton = (i: number, b: number): number => {
  let [f, r] = [1, 0];
  for (let k = i; k > 0; k = Math.floor(k / b)) {
    f /= b;
    r += f * (k % b);
  }
  return r;
};

const VERT = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const LAY = /* glsl */ `
uniform sampler2D tNow;
uniform highp sampler2D tDepth;
uniform sampler2D tPast;
uniform highp sampler2D tPastDepth;
uniform vec4 uLens3; // near, far, a pixel at 1 m (m)
uniform mat4 uBack; // from the picture now to the one before (clip space)
uniform vec4 uSize; // pixels, 1 / pixels
uniform float uTurn; // another number for each picture
uniform float uNew; // 1: nothing drawn before counts
const float S_ = ${SHARP.toFixed(2)};
// Catmull-Rom in five looks, a little crisper: stays sharp however long it is carried along (a: did anything move there)
vec4 past(vec2 p) {
  vec2 c = floor(p - 0.5) + 0.5;
  vec2 f = p - c;
  vec2 w0 = f * (-S_ + f * (2.0 * S_ - S_ * f));
  vec2 w1 = 1.0 + f * f * (S_ - 3.0 + (2.0 - S_) * f);
  vec2 w2 = f * (S_ + f * (3.0 - 2.0 * S_ + (S_ - 2.0) * f));
  vec2 w3 = f * f * S_ * (f - 1.0);
  vec2 w = w1 + w2;
  vec2 m = (c + w2 / w) * uSize.zw;
  vec2 a = (c - 1.0) * uSize.zw;
  vec2 b = (c + 2.0) * uSize.zw;
  vec4 mid = texture2D(tPast, m);
  // (at rest the place is a pixel's own: no more to look up)
  if (abs(f.x - 0.5) > 0.49 && abs(f.y - 0.5) > 0.49) return mid;
  vec4 s = vec4(mid.rgb, 1.0) * (w.x * w.y);
  s += vec4(texture2D(tPast, vec2(m.x, a.y)).rgb, 1.0) * (w.x * w0.y);
  s += vec4(texture2D(tPast, vec2(a.x, m.y)).rgb, 1.0) * (w0.x * w.y);
  s += vec4(texture2D(tPast, vec2(b.x, m.y)).rgb, 1.0) * (w3.x * w.y);
  s += vec4(texture2D(tPast, vec2(m.x, b.y)).rgb, 1.0) * (w.x * w3.y);
  return vec4(max(s.rgb / s.a, 0.0), mid.a);
}
float metres(float z) {
  return uLens3.x * uLens3.y / (uLens3.y - z * (uLens3.y - uLens3.x));
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 now = texelFetch(tNow, p, 0);
  gl_FragColor = now;
  if (uNew > 0.99) return;
  vec4 was = uBack * vec4(vec3(gl_FragCoord.xy * uSize.zw, texelFetch(tDepth, p, 0).r) * 2.0 - 1.0, 1.0);
  vec3 from = was.xyz / was.w * 0.5 + 0.5;
  if (was.w <= 0.0 || any(lessThan(from.xy, vec2(0.0))) || any(greaterThan(from.xy, vec2(1.0)))) return;
  vec2 at = from.xy * uSize.xy;
  // the same surface was there: as far from the eye as it must have been, but for the slope within a pixel or two
  float d = metres(from.z);
  float off = abs(metres(texelFetch(tPastDepth, ivec2(at), 0).r) - d) / (d * uLens3.z);
  vec4 h = past(at);
  // (something has just left this place: nothing of it stays)
  if (h.a < ${STILL_FROM} && now.a > ${STILL_FROM}) return;
  if (off > 3.0 || min(now.a, h.a) < ${STILL_FROM}) {
    ivec2 last = ivec2(uSize.xy) - 1;
    vec3 lo = now.rgb;
    vec3 hi = now.rgb;
    for (int k = 0; k < 4; k++) {
      vec3 n = texelFetch(tNow, clamp(p + ivec2((k & 1) * 2 - 1, (k & 2) - 1), ivec2(0), last), 0).rgb;
      lo = min(lo, n);
      hi = max(hi, n);
    }
    h.rgb = mix(clamp(h.rgb, lo, hi), h.rgb, min(now.a, h.a) < ${STILL_FROM} ? 0.0 : 1.0 - smoothstep(3.0, 6.0, off));
  }
  float k = mix(${NEW[0].toFixed(2)}, ${NEW[1].toFixed(2)}, min(distance(at, gl_FragCoord.xy), 1.0));
  // (rounded up or down by chance: a tenth of a small difference would round to nothing, and a faint trail stay for ever)
  float chance = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uTurn, vec2(0.06711056, 0.00583715))));
  gl_FragColor.rgb = mix(h.rgb, now.rgb, k) + (chance - 0.5) / 255.0;
}`;

const COPY = /* glsl */ `
uniform sampler2D tNow;
void main() { gl_FragColor = vec4(texelFetch(tNow, ivec2(gl_FragCoord.xy), 0).rgb, 1.0); }`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

/** A picture like the one on screen: tone and colour are finished in the materials, as they are for the screen. */
function screenLike(w: number, h: number, depth: boolean): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: depth,
    generateMipmaps: false,
    internalFormat: 'RGBA8',
    colorSpace: THREE.SRGBColorSpace,
  });
  (t as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  if (depth) t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  return t;
}

export class Steady {
  private now: THREE.WebGLRenderTarget | null = null;
  /** The one before, for its depth. */
  private before: THREE.WebGLRenderTarget | null = null;
  private past: THREE.WebGLRenderTarget | null = null;
  private next: THREE.WebGLRenderTarget | null = null;
  private readonly lay = pass(LAY, {
    tNow: { value: null },
    tDepth: { value: null },
    tPast: { value: null },
    tPastDepth: { value: null },
    uLens3: { value: new THREE.Vector4() },
    uBack: { value: new THREE.Matrix4() },
    uSize: { value: new THREE.Vector4() },
    uNew: { value: 1 },
    uTurn: { value: 0 },
  });
  private readonly copy = pass(COPY, { tNow: { value: null } });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copy);
  private readonly flat = new THREE.Scene();
  private readonly eye = new THREE.Camera();
  private readonly size = new THREE.Vector2();
  private readonly was = new THREE.Matrix4();
  private readonly proj = new THREE.Matrix4();
  private frame = 0;
  /** Nothing drawn before counts (the first picture, another size, a cut to another place). */
  private fresh = true;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    /** Whether anything on AFTER_LAYER is there. */
    private readonly after: () => boolean,
  ) {
    this.quad.frustumCulled = false;
    this.flat.add(this.quad);
  }

  /** The next picture stands alone. */
  cut(): void {
    this.fresh = true;
  }

  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.flat, this.eye);
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    if (this.now?.width !== w || this.now.height !== h) {
      this.free();
      this.now = screenLike(w, h, true);
      this.before = screenLike(w, h, true);
      this.past = screenLike(w, h, false);
      this.next = screenLike(w, h, false);
      this.fresh = true;
    }
    const now = this.before!;
    this.before = this.now;
    this.now = now;
    const u = this.lay.uniforms;
    // (the reprojection knows nothing of the shift: it is part of the picture's noise)
    this.proj.copy(cam.projectionMatrix);
    const at = (u.uBack!.value as THREE.Matrix4).multiplyMatrices(
      cam.projectionMatrix,
      cam.matrixWorldInverse,
    );
    const back = at.clone().invert().premultiply(this.was);
    this.was.copy(at);
    at.copy(back);
    const i = (this.frame++ % PLACES) + 1;
    const [jx, jy] = [halton(i, 2) - 0.5, halton(i, 3) - 0.5];
    const e = cam.projectionMatrix.elements;
    e[8]! -= (2 * jx) / w;
    e[9]! -= (2 * jy) / h;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    // where the shadows' tap is in this picture: turn and reach step by two numbers that never fall into step
    AIR[AIR_ROW.range * 4 + 3] = ((this.frame * 0.7548777) % 1) * 2 * Math.PI + 0.001;
    AIR[AIR_ROW.side * 4 + 3] = Math.sqrt((this.frame * 0.569_840_3) % 1);
    r.setRenderTarget(now);
    r.render(scene, cam);
    cam.projectionMatrix.copy(this.proj);
    cam.projectionMatrixInverse.copy(this.proj).invert();

    u.tNow!.value = now.texture;
    u.tDepth!.value = now.depthTexture;
    u.tPast!.value = this.past!.texture;
    u.tPastDepth!.value = this.before!.depthTexture;
    const px = (2 * Math.tan((cam.fov * Math.PI) / 360)) / cam.zoom / h;
    (u.uLens3!.value as THREE.Vector4).set(cam.near, cam.far, px, 0);
    (u.uSize!.value as THREE.Vector4).set(w, h, 1 / w, 1 / h);
    u.uTurn!.value = (this.frame % 64) * 5.588;
    u.uNew!.value = this.fresh ? 1 : 0;
    this.fresh = false;
    const { autoClear, shadowMap } = r;
    const shadows = shadowMap.autoUpdate;
    r.autoClear = false;
    shadowMap.autoUpdate = false;
    this.draw(this.lay, this.next);
    [this.past, this.next] = [this.next, this.past];
    this.copy.uniforms.tNow!.value = this.past!.texture;
    if (this.after()) {
      this.draw(this.copy, now);
      const mask = cam.layers.mask;
      const bg = scene.background;
      scene.background = null;
      cam.layers.set(AFTER_LAYER);
      r.render(scene, cam);
      cam.layers.mask = mask;
      scene.background = bg;
      this.copy.uniforms.tNow!.value = now.texture;
    }
    if (!this.show(this.after() ? now : this.past!, w, h)) this.draw(this.copy, null);
    r.autoClear = autoClear;
    shadowMap.autoUpdate = shadows;
  }

  /** The finished picture to the screen as a plain copy, cheaper than one more pass. */
  private show(t: THREE.WebGLRenderTarget, w: number, h: number): boolean {
    const r = this.renderer;
    const fb = (r.properties.get(t) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer;
    if (!(fb instanceof WebGLFramebuffer)) return false;
    r.setRenderTarget(null);
    const gl = r.getContext() as WebGL2RenderingContext;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return true;
  }

  private free(): void {
    for (const t of [this.now, this.before, this.past, this.next]) {
      t?.depthTexture?.dispose();
      t?.dispose();
    }
  }

  dispose(): void {
    this.free();
    this.lay.dispose();
    this.copy.dispose();
    this.quad.geometry.dispose();
  }
}
