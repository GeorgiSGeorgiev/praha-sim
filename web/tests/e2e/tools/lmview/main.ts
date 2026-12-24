// Page of lmview.mjs: landmark models alone on a plain ground, with sun, sky light and shadows.
import * as THREE from 'three';
import { LandmarkLayer } from '../../../../src/render/landmarks/landmark-layer';
import type { LandmarkFile } from '../../../../src/render/landmarks/types';

/** Name, landmark id, the way the camera looks (compass), its pitch down and distance; offset e, n, up (m). */
export type Shot = [string, string, number, number, number, number?, number?, number?];

const [W, H] = [960, 640];
const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setSize(W, H);
gl.shadowMap.enabled = true;
gl.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(gl.domElement);

(window as unknown as Record<string, unknown>).show = (file: LandmarkFile, s: Shot): string => {
  const [, id, heading, pitch, dist, e = 0, n = 0, up = 0] = s;
  const lm = file.landmarks.find((l) => l.id === id);
  if (!lm) return 'no such landmark';
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9c4dc');
  const layer = new LandmarkLayer({ ...file, landmarks: [lm] });
  for (const m of layer.meshes) if (m.name !== 'landmarks-far') scene.add(m);
  const at = new THREE.Vector3(lm.x + e, lm.ground + (lm.height ?? 15) * 0.4 + up, lm.z - n);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#8b8d86' }),
  );
  ground.position.set(lm.x, lm.ground, lm.z);
  ground.receiveShadow = true;
  const [h, p] = [(heading * Math.PI) / 180, (pitch * Math.PI) / 180];
  // the sun stands behind the camera's left shoulder, so every front is seen lit
  const sun = new THREE.DirectionalLight('#fff3df', 3.2);
  const a = h + Math.PI + 0.7;
  sun.position.set(at.x + Math.sin(a) * 160, at.y + 150, at.z - Math.cos(a) * 160);
  sun.target.position.copy(at);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.normalBias = 0.15;
  Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, far: 600 });
  scene.add(ground, sun, sun.target, new THREE.HemisphereLight('#cfe0f2', '#8d8878', 1.5));
  const cam = new THREE.PerspectiveCamera(40, W / H, 0.5, 2000);
  cam.position.set(
    at.x - Math.sin(h) * Math.cos(p) * dist,
    at.y + Math.sin(p) * dist,
    at.z + Math.cos(h) * Math.cos(p) * dist,
  );
  cam.lookAt(at);
  gl.render(scene, cam);
  layer.dispose();
  return `${layer.triangles} triangles`;
};
