// Every species of the zoo on a board, each scaled to fill its square, to check bodies and coats by eye:
// tests/e2e/tools/lineup.mjs opens this on the dev server. ?ids=a,b ?pose=walk|graze|lie|sit|fly ?fine=0.5 ?male=0
import * as THREE from 'three';
import { animalMaterial, Poses } from '../../../src/render/zoo/animal-look';
import { grow, still } from '../../../src/render/zoo/grow';
import type { ZooFile } from '../../../src/render/zoo/data';

const ask = new URLSearchParams(location.search);
const zoo = (await (await fetch('/data/zoo.json')).json()) as ZooFile;
const ids = ask.get('ids')?.split(',') ?? Object.keys(zoo.species);
const cols = Number(ask.get('cols') ?? 10);
const S = Number(ask.get('px') ?? 190);
const rows = Math.ceil(ids.length / cols);
const pose = ask.get('pose') ?? 'stand';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(cols * S, rows * S);
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb48a);
scene.add(new THREE.HemisphereLight(0xdfe8f5, 0x8a8468, 2.2));
const sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
sun.position.set(3, 5, 4);
scene.add(sun);
const cam = new THREE.OrthographicCamera(0, cols, 0, -rows, -20, 20);
const grown = ids.map((id) =>
  grow(id, zoo.species[id]!, ask.get('male') !== '0', Number(ask.get('fine') ?? 1)),
);
const poses = new Poses(ids.length);
const v = grown.reduce((n, g) => n + g.geometry.getAttribute('position').count, 0);
const t = grown.reduce((n, g) => n + g.geometry.index!.count, 0);
const mesh = new THREE.BatchedMesh(ids.length, v, t, animalMaterial(poses));
mesh.frustumCulled = false;
mesh.perObjectFrustumCulled = false;
const o = new THREE.Object3D();
grown.forEach((g, i) => {
  const id = mesh.addInstance(mesh.addGeometry(g.geometry));
  g.geometry.computeBoundingBox();
  const b = g.geometry.boundingBox!;
  const turn = Number(ask.get('turn') ?? 0.5);
  const wide = (b.max.x - b.min.x) * Math.cos(turn) + 2 * b.max.z * Math.sin(turn);
  const k = 0.84 / Math.max(wide, (b.max.y - b.min.y) * 1.08, 0.01);
  const mid = (b.max.x + b.min.x) / 2;
  o.position.set((i % cols) + 0.5 - mid * k * Math.cos(turn), -Math.floor(i / cols) - 0.93, 0);
  o.rotation.set(0.14, -turn, 0, 'XYZ');
  o.scale.setScalar(k);
  o.updateMatrix();
  mesh.setMatrixAt(id, o.matrix);
  still(poses, id, g);
  const walk = pose === 'walk' ? 1 : 0;
  poses.set(
    id,
    0,
    Number(ask.get('phase') ?? 0.3),
    g.frame.stride,
    walk,
    pose === 'graze' ? g.frame.graze : 0,
  );
  poses.set(id, 1, pose === 'lie' ? 1 : pose === 'sit' ? -1 : 0, 0, 0, 1);
  poses.set(id, 2, pose === 'fly' ? 1 : 0, 0.3, 0, g.gait);
});
poses.texture.needsUpdate = true;
scene.add(mesh);
renderer.render(scene, cam);
console.info(`lineup ${ids.length} species, ${v} corners, ${t / 3} triangles`);
document.documentElement.dataset.ready = '1';
