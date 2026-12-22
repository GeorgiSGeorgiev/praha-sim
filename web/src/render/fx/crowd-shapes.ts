// Shapes of a race and a rally (crowd-layer.ts): crowd-control fences, a start and finish arch, a stage with
// loudspeakers, megaphones, flags and signs with short messages. The messages are our own and take no
// side; as everything written in the street they are in Czech. No logos, sponsors or real slogans.
import * as THREE from 'three';
import { box, merged, paint } from './works-shapes';

export const FENCE_M = 2.2;

/** A steel crowd-control fence along x, 2.2 m long. */
export function fenceShape(): THREE.BufferGeometry {
  const steel = 0xb4b9bd;
  const h = FENCE_M / 2 - 0.03;
  const parts = [
    box(-h, h, 1.04, 1.08, -0.02, 0.02, steel),
    box(-h, h, 0.2, 0.24, -0.02, 0.02, steel),
    box(-h, -h + 0.04, 0.1, 1.08, -0.02, 0.02, steel),
    box(h - 0.04, h, 0.1, 1.08, -0.02, 0.02, steel),
    box(-h + 0.2, -h + 0.26, 0, 0.12, -0.3, 0.3, steel),
    box(h - 0.26, h - 0.2, 0, 0.12, -0.3, 0.3, steel),
  ];
  for (let k = 1; k < 10; k++) {
    const x = -h + (2 * h * k) / 10;
    parts.push(box(x - 0.012, x + 0.012, 0.22, 1.06, -0.01, 0.01, steel));
  }
  return merged(parts);
}

/** A hand megaphone, its horn along x from the mouth (origin). */
export function megaphoneShape(): THREE.BufferGeometry {
  const horn = new THREE.CylinderGeometry(0.15, 0.045, 0.3, 12, 1, false);
  horn.rotateZ(-Math.PI / 2);
  horn.translate(0.2, 0, 0);
  return merged([
    paint(horn, 0xe9e7e0),
    box(-0.04, 0.08, -0.05, 0.05, -0.05, 0.05, 0xb02a22),
    box(0.02, 0.06, -0.2, -0.04, -0.02, 0.02, 0x24262a),
  ]);
}

/** A stage facing −x: deck, back wall, a lectern, a loudspeaker stack on each side. */
export function stageShape(): THREE.BufferGeometry {
  const parts = [
    box(0, 4, 0, 1, -3.5, 3.5, 0x2a2d31),
    box(-0.04, 0, 0.05, 0.95, -3.5, 3.5, 0x46505a),
    box(3.8, 4, 1, 4.1, -3.5, 3.5, 0x2f4c6b),
    box(3.75, 3.85, 1.6, 3.4, -2.6, 2.6, 0xe6e3d8),
    box(0.7, 1.1, 1, 2.05, -0.3, 0.3, 0x6b5138),
  ];
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const z = s * 4.2;
      const y = k * 1.05;
      parts.push(box(-0.1, 0.8, y, y + 1, z - 0.45, z + 0.45, 0x17181a));
      parts.push(box(-0.13, -0.1, y + 0.1, y + 0.9, z - 0.36, z + 0.36, 0x3b3e42));
    }
  return merged(parts);
}

/** An inflatable arch over the track (across z, 1 unit = 1 m; its legs at ±half). */
export function archShape(half: number): THREE.BufferGeometry {
  const c = 0x2f6fb2;
  const parts = [box(-0.5, 0.5, 3.7, 4.9, -half - 1, half + 1, c)];
  for (const s of [-1, 1]) {
    const leg = new THREE.CylinderGeometry(0.5, 0.6, 4, 12);
    leg.translate(0, 2, s * (half + 0.5));
    parts.push(paint(leg, c));
  }
  return merged(parts);
}

/** Cells of the sign atlas (4 × 4): rally signs first, then what fans hold up, then the arch. */
export const RALLY_SIGNS = 10;
export const FAN_SIGNS = 5;
const TEXTS = [
  'MĚSTO PRO LIDI',
  'VÍCE ZELENĚ',
  'MÉNĚ HLUKU',
  'DOSTUPNÉ BYDLENÍ',
  'SLYŠÍTE NÁS?',
  'NAŠE ULICE',
  'VÍCE STROMŮ',
  'CHCEME ODPOVĚĎ',
  'SPOLU',
  'NEJSME TICHO',
  'DO TOHO!',
  'BĚŽ, TÁTO!',
  'JEŠTĚ KOUSEK!',
  'MÁMO, DÁŠ TO!',
  'HOP HOP HOP',
  'START · CÍL',
];
const PAPER = ['#f4f1e6', '#f3dc6a', '#c9a676', '#f4f1e6', '#e9efe9'];
const INK = ['#1c1c1e', '#a51f1a', '#1c1c1e', '#1f3f86', '#1d5a33'];

export function signAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  TEXTS.forEach((t, k) => {
    const x = (k % 4) * 256;
    const y = (k >> 2) * 128;
    const arch = k === TEXTS.length - 1;
    g.fillStyle = arch ? '#2f6fb2' : PAPER[k % PAPER.length]!;
    g.fillRect(x, y, 256, 128);
    g.fillStyle = arch ? '#ffffff' : INK[(k * 3) % INK.length]!;
    // long messages on two lines
    const words = t.split(' ');
    const two = !arch && t.length > 9 && words.length > 1;
    const cut = Math.ceil(words.length / 2);
    const lines = two ? [words.slice(0, cut).join(' '), words.slice(cut).join(' ')] : [t];
    const longest = Math.max(...lines.map((l) => l.length));
    const size = Math.min(two ? 54 : 72, 400 / longest);
    g.font = `bold ${size}px "Segoe Print", "Comic Sans MS", Arial, sans-serif`;
    if (arch) g.font = 'bold 42px Arial, sans-serif';
    lines.forEach((l, i) => {
      g.save();
      g.translate(x + 128, y + 64 + (i - (lines.length - 1) / 2) * size * 1.08);
      if (!arch) g.rotate(((k % 3) - 1) * 0.03);
      g.fillText(l, 0, 0, 240);
      g.restore();
    });
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * A sign held up: a stick (x forward, y up from the hand) and a board readable from both sides. Its cell of
 * the atlas is the instance attribute aCell; the stick's uv lies outside [0, 1] and stays plain wood.
 */
export function signShape(): THREE.BufferGeometry {
  const w = 0.5;
  const pos: number[] = [];
  const uv: number[] = [];
  const quad = (p: number[][], u: number[][]): void => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[k]!);
      uv.push(...u[k]!);
    }
  };
  const full = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const wood = full.map(() => [-1, -1]);
  // seen from ahead (+x) z runs right to left
  for (const s of [1, -1])
    quad(
      [
        [s * 0.015, 0.4, s * w],
        [s * 0.015, 0.4, -s * w],
        [s * 0.015, 0.9, -s * w],
        [s * 0.015, 0.9, s * w],
      ],
      full,
    );
  for (const s of [1, -1])
    quad(
      [
        [0, -0.3, s * 0.02],
        [0, -0.3, -s * 0.02],
        [0, 0.42, -s * 0.02],
        [0, 0.42, s * 0.02],
      ],
      wood,
    );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function signMaterial(map: THREE.Texture): THREE.Material {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.FrontSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uSigns = { value: map };
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aCell;\nvarying vec2 vSign;\nvarying float vWood;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vWood = uv.x < -0.5 ? 1.0 : 0.0;
vSign = (vec2(mod(aCell, 4.0), 3.0 - floor(aCell / 4.0)) + uv) / 4.0;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uSigns;\nvarying vec2 vSign;\nvarying float vWood;',
      )
      .replace(
        '#include <color_fragment>',
        'diffuseColor.rgb = vWood > 0.5 ? vec3(0.35, 0.24, 0.13) : texture2D(uSigns, vSign).rgb;',
      );
  };
  return mat;
}

/** A flag on a pole (from the hand up), its cloth streaming along −x. */
export function flagShape(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1.15, 0.75, 8, 2);
  g.translate(-0.575, 1.25, 0);
  const pole = new THREE.BoxGeometry(0.03, 2, 0.03);
  pole.translate(0.01, 0.65, 0);
  const uv = pole.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, -1, -1);
  return merged([g, pole]);
}

/** Czech flags (instance colour black) and plain ones in the instance's colour, waving. */
export function flagMaterial(time: { value: number }): THREE.Material {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vCloth;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vCloth = uv;
if (uv.x > -0.5) {
  float d = 1.0 - uv.x;
  float ph = uTime * 6.0 - d * 7.0 + instanceMatrix[3].x * 3.0 + instanceMatrix[3].z;
  transformed.z += sin(ph) * 0.13 * d;
  transformed.y -= 0.12 * d * d;
}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCloth;')
      .replace(
        '#include <color_fragment>',
        `if (vCloth.x < -0.5) diffuseColor.rgb = vec3(0.45, 0.45, 0.47);
else if (vColor.r + vColor.g + vColor.b > 0.01) diffuseColor.rgb = vColor.rgb;
else {
  // white over red, a blue wedge to the middle at the pole
  float h = 1.0 - vCloth.x;
  diffuseColor.rgb = vCloth.y > 0.5 ? vec3(0.9) : vec3(0.68, 0.03, 0.06);
  if (h * 1.0 < 0.5 - abs(vCloth.y - 0.5)) diffuseColor.rgb = vec3(0.01, 0.06, 0.24);
}`,
      );
  };
  return mat;
}
