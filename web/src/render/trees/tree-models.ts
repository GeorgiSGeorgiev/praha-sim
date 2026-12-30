// What the tree shaders read, made once: every kind's model in one float texture (tree-build.ts), the kinds' colours,
// the leaf pictures (leaf-sheet.ts), and small pictures of each model from twelve sides for the trees far away. So a
// far tree has the outline and the colours of the near one, whatever its kind (they were 14-triangle diamonds, user
// 2026-12-29).
import * as THREE from 'three';
import { buildTree, CORNER, FINE_QUADS, LOW_QUADS, MID_QUADS, thinTree } from './tree-build';
import { KIND_TEXELS, KINDS, SPRITES, treeKindTable } from './kinds';
import { leafSheet, twigBox } from './leaf-sheet';

const TEXELS = 2048;
/** Rows of a kind in the model texture: three of the fine model, one of the middle one, one of the light one. */
const ROWS = 5;
const ROW = { fine: 0, mid: 3, low: 4 } as const;

/** A far tree's pictures: seen from 4 sides at 3 heights of the eye (degrees above the horizon). */
export const VIEWS = { sides: 4, heights: [4, 32, 75], px: 128, cols: 16, margin: 1.06 } as const;
const CELLS = VIEWS.sides * VIEWS.heights.length;
const ATLAS_ROWS = Math.ceil((KINDS.length * CELLS) / VIEWS.cols);
const rad = (i: number): string => ((VIEWS.heights[i]! * Math.PI) / 180).toFixed(6);

export const treeUniforms: Record<
  'uTreeModels' | 'uTreeKinds' | 'uLeafSheet' | 'uTreePics',
  { value: THREE.Texture | null }
> = {
  uTreeModels: { value: null },
  uTreeKinds: { value: null },
  uLeafSheet: { value: null },
  uTreePics: { value: null },
};

const geometries: Partial<Record<'fine' | 'mid' | 'low' | 'far', THREE.BufferGeometry>> = {};

/** Quads whose corners only carry their number: the vertex shader looks the corner up (TREE_READ_GLSL). */
function numbered(quads: number): THREE.BufferGeometry {
  const pos = new Float32Array(quads * 12);
  const index = new Uint16Array(quads * 6);
  for (let q = 0; q < quads; q++) {
    for (let c = 0; c < 4; c++) pos[(q * 4 + c) * 3] = q * 4 + c;
    index.set([0, 1, 2, 0, 2, 3].map((c) => q * 4 + c), q * 6); // prettier-ignore
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // (without normals three would shade the quads flat; the real ones come with the corners)
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(quads * 12), 3, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  // (the instances' spheres are set by hand: tile-view.ts)
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 0.75);
  return g;
}

export const fineTree = (): THREE.BufferGeometry => (geometries.fine ??= numbered(FINE_QUADS));
export const midTree = (): THREE.BufferGeometry => (geometries.mid ??= numbered(MID_QUADS));
export const lowTree = (): THREE.BufferGeometry => (geometries.low ??= numbered(LOW_QUADS));

/** A far tree: one card that turns to the eye. */
export function farTree(): THREE.BufferGeometry {
  if (geometries.far) return geometries.far;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 0.75);
  return (geometries.far = g);
}

/** Reads a corner of a model and a kind's row. TREE_ROW: which model. */
export const TREE_READ_GLSL = /* glsl */ `
uniform highp sampler2D uTreeModels;
uniform highp sampler2D uTreeKinds;
vec4 treeCorner(int kind, float id, int part) {
  int i = int(id + 0.5) * 2 + part;
  return texelFetch(uTreeModels, ivec2(i & ${TEXELS - 1}, kind * ${ROWS} + TREE_ROW + (i >> 11)), 0);
}
vec4 treeKind(int kind, int k) { return texelFetch(uTreeKinds, ivec2(k, kind), 0); }
`;
export const treeRow = (kind: 'fine' | 'mid' | 'low'): number => ROW[kind];

/** The share of the full model's sprays whose twigs a bare tree shows; the lighter models have no twig to spare. */
const BARE_SPRAYS = 0.42;

/** Card number, light and picture coordinate out of the two texels of a corner. */
export const TREE_CARD_GLSL = /* glsl */ `
vec3 treeCard(vec4 c0) { // x, y in the picture; z: its layer, -1 wood
  if (c0.w < -0.5) return vec3(0.0, 0.0, -1.0);
  float corner = mod(c0.w, 4.0);
  return vec3(corner > 0.5 && corner < 2.5 ? 1.0 : 0.0, corner > 1.5 ? 1.0 : 0.0, floor(c0.w / 4.0));
}
// A crown has as many sprays as its leaves need. Bare, all their twigs would be a thicket nobody sees through, which
// also cost a third of a winter frame (nothing behind a twig is hidden): the rest comes out with the leaves.
bool sprayHere(float no, float leaves) {
  return fract(no * 0.7548777) <= ${BARE_SPRAYS.toFixed(2)} + ${(1 - BARE_SPRAYS).toFixed(2)} * smoothstep(0.0, 0.35, leaves);
}
`;

const box = (s: (typeof SPRITES)[number]): string => `vec4(${twigBox(s).map((v) => v.toFixed(4)).join(', ')})`; // prettier-ignore

/**
 * A card of a bare tree is cut to its twigs, which fill hardly 6 tenths of the picture: the graphics chip pays for the
 * empty part of every card as for the full one (half the time of the trees in a winter street, 2026-12-30).
 */
export const TREE_BARE_GLSL = /* glsl */ `
const vec4 TWIG_BOX[${SPRITES.length}] = vec4[${SPRITES.length}](${SPRITES.map(box).join(', ')});
void bareCard(int kind, float id, float leaves, inout vec3 at, inout vec3 card) {
  if (card.z < -0.5 || leaves >= 0.01) return;
  float first = id - mod(id + 0.5, 4.0) + 0.5;
  vec3 a = treeCorner(kind, first, 0).xyz;
  vec4 b = TWIG_BOX[int(card.z + 0.5)];
  card.xy = mix(b.xz, b.yw, card.xy);
  at = a + (treeCorner(kind, first + 1.0, 0).xyz - a) * card.x + (treeCorner(kind, first + 3.0, 0).xyz - a) * card.y;
}
`;

function modelTexture(): THREE.DataTexture {
  const h = KINDS.length * ROWS;
  const data = new Float32Array(TEXELS * h * 4);
  KINDS.forEach((k, i) => {
    data.set(buildTree(k, FINE_QUADS, i), i * ROWS * TEXELS * 4);
    const mid = buildTree(k, MID_QUADS, i);
    data.set(mid, (i * ROWS + ROW.mid) * TEXELS * 4);
    data.set(thinTree(mid, LOW_QUADS), (i * ROWS + ROW.low) * TEXELS * 4);
  });
  if (FINE_QUADS * 4 * CORNER > ROW.mid * TEXELS * 4) throw new Error('tree model too large for its rows');
  const t = new THREE.DataTexture(data, TEXELS, h, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}

/** Where the light falls on a leaf and how much of the picture's edge is kept when it gets small. */
export const LEAF_ALPHA_GLSL = /* glsl */ `
float leafKeep(vec2 uv) {
  float px = max(length(dFdx(uv)), length(dFdy(uv))) * 256.0;
  return 1.0 + 0.3 * clamp(log2(max(px, 1.0)), 0.0, 6.0);
}
`;

// One instance per picture, so the whole sheet is one draw: a render of its own for each of them had the sheet
// resolved and its mipmaps made 552 times, 4 s before the first picture of the city (2026-12-30).
const BAKE_VERTEX = /* glsl */ `
#define TREE_ROW 0
${TREE_READ_GLSL}
${TREE_CARD_GLSL}
varying vec3 vCard;
varying vec2 vLit;
varying vec2 vIn;
void main() {
  int kind = gl_InstanceID / ${CELLS};
  int view = gl_InstanceID % ${CELLS};
  vec4 c0 = treeCorner(kind, position.x, 0);
  vec4 c1 = treeCorner(kind, position.x, 1);
  float aspect = treeKind(kind, 0).x;
  vCard = treeCard(c0);
  vec3 n = normalize(c1.xyz * vec3(1.0 / aspect, 1.0, 1.0 / aspect));
  vLit = vec2(fract(c1.w * 0.5) * 2.0, n.y);
  float a = float(view % ${VIEWS.sides}) * ${((Math.PI * 2) / VIEWS.sides).toFixed(6)};
  int high = view / ${VIEWS.sides};
  float e = high == 0 ? ${rad(0)} : high == 1 ? ${rad(1)} : ${rad(2)};
  vec3 eye = vec3(sin(a) * cos(e), sin(e), cos(a) * cos(e));
  vec3 right = vec3(cos(a), 0.0, -sin(a));
  vec3 p = c0.xyz * vec3(aspect, 1.0, aspect) - vec3(0.0, 0.5, 0.0);
  vIn = vec2(dot(p, right) / aspect, dot(p, cross(eye, right)) / (cos(e) + aspect * sin(e))) * ${(2 / VIEWS.margin).toFixed(6)};
  vec2 at = vec2(gl_InstanceID % ${VIEWS.cols}, gl_InstanceID / ${VIEWS.cols}) + 0.5 + 0.5 * vIn;
  gl_Position = vec4(at / vec2(${VIEWS.cols}, ${ATLAS_ROWS}) * 2.0 - 1.0, -dot(p, eye) * 0.25, 1.0);
}`;

const BAKE_FRAGMENT = /* glsl */ `
uniform highp sampler2DArray uLeafSheet;
uniform bool uBare;
varying vec3 vCard;
varying vec2 vLit;
varying vec2 vIn;
${LEAF_ALPHA_GLSL}
void main() {
  if (max(abs(vIn.x), abs(vIn.y)) > 1.0) discard; // the neighbour's picture
  float light = clamp(vLit.x, 0.0, 1.0) * (0.86 + 0.24 * vLit.y);
  if (vCard.z < -0.5) { gl_FragColor = uBare ? vec4(0.0, 1.0, 0.0, 0.0) : vec4(0.0, 0.0, light, 1.0); return; }
  vec4 t = texture(uLeafSheet, vCard);
  float keep = leafKeep(vCard.xy);
  float leaf = uBare ? 0.0 : t.r * keep;
  if (max(leaf, t.g * keep) < 0.5) discard;
  if (uBare) { gl_FragColor = vec4(0.0, 1.0, 0.0, 0.0); return; }
  bool isLeaf = leaf >= 0.5;
  gl_FragColor = vec4(isLeaf ? 1.0 : 0.0, 0.0, light * (isLeaf ? mix(0.62, 1.16, t.b) : 1.0), 1.0);
}`;

/** Paint the pictures of all kinds: red leaf, green twigs and trunk alone (the bare tree), blue light, alpha all. */
function paint(renderer: THREE.WebGLRenderer): THREE.Texture {
  const { px, cols } = VIEWS;
  const rt = new THREE.WebGLRenderTarget(cols * px, ATLAS_ROWS * px, {
    samples: 4,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
  });
  const uniforms = { ...treeUniforms, uBare: { value: false } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: BAKE_VERTEX,
    fragmentShader: BAKE_FRAGMENT,
    side: THREE.DoubleSide,
    blending: THREE.NoBlending,
  });
  const all = new THREE.InstancedBufferGeometry();
  all.attributes = fineTree().attributes;
  all.index = fineTree().index;
  all.instanceCount = KINDS.length * CELLS;
  const mesh = new THREE.Mesh(all, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.Camera();
  const was = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, alpha: renderer.getClearAlpha() };
  const colour = renderer.getClearColor(new THREE.Color());
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(rt);
  renderer.clear();
  for (const bare of [false, true]) {
    uniforms.uBare.value = bare;
    // the second round adds the bare tree, into green alone
    if (bare) {
      renderer.clearDepth();
      material.blending = THREE.CustomBlending;
      material.blendEquation = THREE.MaxEquation;
      material.blendSrc = material.blendDst = THREE.OneFactor;
    }
    renderer.render(scene, cam);
  }
  renderer.setRenderTarget(was.rt);
  renderer.setClearColor(colour, was.alpha);
  renderer.autoClear = was.auto;
  material.dispose();
  return rt.texture;
}

/** Picks a far tree's pictures and reads them. */
export const TREE_PICS = { cols: VIEWS.cols, rows: ATLAS_ROWS, cells: CELLS } as const;

/** Make everything the trees need. Call once, before the first frame. */
export function installTrees(renderer: THREE.WebGLRenderer): void {
  const kinds = new THREE.DataTexture(
    treeKindTable(),
    KIND_TEXELS,
    KINDS.length,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  kinds.needsUpdate = true;
  treeUniforms.uTreeKinds.value = kinds;
  treeUniforms.uTreeModels.value = modelTexture();
  treeUniforms.uLeafSheet.value = leafSheet();
  treeUniforms.uTreePics.value = paint(renderer);
}
