import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { Rng } from '../core/rng';
import { sunAt, type SunState } from '../core/sun';

export interface SceneHandle {
  setTime(date: Date): SunState;
  dispose(): void;
}

/**
 * M0 placeholder scene: real Prague sun/sky, origin marker (Old Town Square), north arrow and
 * clearly placeholder blocks. Real terrain/buildings arrive with the data pipeline (M1/M2).
 */
export function createScene(canvas: HTMLCanvasElement): SceneHandle {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 20000);
  camera.position.set(-600, 450, 700);

  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 50;
  controls.maxDistance = 8000;

  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x4a4a3a, 0.6);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(hemi, sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(6000, 6000),
    new THREE.MeshLambertMaterial({ color: 0x8a9a6b }),
  );
  ground.rotation.x = -Math.PI / 2;
  const grid = new THREE.GridHelper(6000, 60, 0x55624a, 0x6f7d5c);
  grid.position.y = 0.05;
  scene.add(ground, grid);

  const marker = new THREE.Mesh(
    new THREE.CylinderGeometry(6, 6, 80, 12),
    new THREE.MeshLambertMaterial({ color: 0xc0392b }),
  );
  marker.position.y = 40;
  const north = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0, 2, 0),
    400,
    0x1f3a93,
    60,
    30,
  );
  scene.add(marker, north);

  scene.add(createPlaceholderBlocks(400, new Rng(20261128)));

  const skyDay = new THREE.Color(0x9ec9f0);
  const skyNight = new THREE.Color(0x0b1026);
  const sky = new THREE.Color();
  scene.background = sky;

  function setTime(date: Date): SunState {
    const st = sunAt(date);
    sun.position.set(st.dir[0] * 2000, st.dir[1] * 2000, st.dir[2] * 2000);
    const day = THREE.MathUtils.clamp((st.altitudeDeg + 6) / 18, 0, 1); // blend through civil twilight
    sky.lerpColors(skyNight, skyDay, day);
    sun.intensity = 2.2 * day;
    hemi.intensity = 0.15 + 0.5 * day;
    return st;
  }

  function resize(): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  let raf = 0;
  const loop = (): void => {
    controls.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  loop();

  return {
    setTime,
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      controls.dispose();
      renderer.dispose();
    },
  };
}

function createPlaceholderBlocks(count: number, rng: Rng): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0xe8e2d6 }),
    count,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const r = 120 + rng.next() * 1400;
    const a = rng.next() * Math.PI * 2;
    const h = 8 + rng.next() * 22;
    s.set(14 + rng.next() * 30, h, 12 + rng.next() * 24);
    p.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
    q.setFromAxisAngle(up, rng.next() * Math.PI);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  }
  return mesh;
}
