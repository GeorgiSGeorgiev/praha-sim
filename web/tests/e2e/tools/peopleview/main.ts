// Page of peopleview.mjs: people alone on a plain ground, in the clothes and poses of the game.
import * as THREE from 'three';
import { ACT, type Spot } from '../../../../src/core/film-take';
import { KIND, kindLook } from '../../../../src/sim/kinds';
import { pedLook } from '../../../../src/render/agents/ped-look';
import { PeopleBatch } from '../../../../src/render/agents/people-batch';
import { personShape } from '../../../../src/render/agents/person-shape';
import { drawActor } from '../../../../src/render/street/film/acts';
import { filmDress } from '../../../../src/render/street/film/dress';
import { DRESSED } from '../../../../src/render/agents/wardrobe';
import { Kit } from '../../../../src/render/street/kit';
import { dress } from '../../../../src/render/street/looks';
import type { Stage } from '../../../../src/render/street/stage';
import type { StreetTheme } from '../../../../src/core/street-events';

/** Name; who: looks of film/dress.ts, "theme:N" people of a gathering, "ped" passers-by; heading, pitch, distance; warmth. */
export type Shot = [string, string[], number, number, number, number?, number?];

const [W, H] = [1400, 780];
const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setSize(W, H);
gl.shadowMap.enabled = true;
gl.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(gl.domElement);

/** Act, seconds since it began, metres gone. */
const POSES: [number, number, number][] = [
  [ACT.stand, 0, 0],
  [ACT.walk, 0, 0.28],
  [ACT.walk, 0, 0.55],
  [ACT.run, 0.1, 0.4],
  [ACT.run, 0.4, 0.95],
  [ACT.look, 2, 0],
  [ACT.aim, 1, 0],
  [ACT.hands, 1, 0],
  [ACT.sit, 1, 0],
  [ACT.duck, 1, 0],
];

(window as unknown as Record<string, unknown>).show = (s: Shot): string => {
  const [, who, heading, pitch, dist, shift = 0, warm = 0.7] = s;
  DRESSED.warm = warm;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9c4dc');
  const kit = new Kit(scene);
  kit.time.value = 1;
  const from = new THREE.Vector3(who[1] === 'far' ? 1000 : 0, 0, 0);
  kit.begin(from);
  const S = { kit } as Stage;
  let made: PeopleBatch | null = null;
  if (who[0] === 'ped') {
    const l = kindLook(KIND.ped);
    const b = (made = new PeopleBatch(400, 'peds', l));
    b.eye.copy(from);
    const P = pedLook();
    const kinds = [0, 1, 2, 7, 8];
    for (let i = 0; i < 50; i++) {
      const id = 3001 + i * 7;
      const a = kinds[i % 5]!;
      b.push(l, ((i / 10) | 0) * 1.5 - 3, 0, (i % 10) * 0.95 - 4.3, 0, P.top(a), P.topIndex(a, id), 0, 1, P.mask(a, id)); // prettier-ignore
      b.setPose(i % 3 ? 0 : 1, id, 3, P.trousers(a), P.trousersIndex(a, id), 0);
    }
    b.commit();
    scene.add(...b.meshes);
  } else if (who[0]!.includes(':')) {
    const [theme, n] = who[0]!.split(':');
    for (let i = 0; i < Number(n); i++) {
      const d = dress(theme as StreetTheme, i);
      kit.person(d, ((i / 10) | 0) * 1.6 - 3, 0, (i % 10) * 1.05 - 4.7, 0, i, 1, d.pose, i % 2 ? i : null);
    }
  } else
    who.forEach((look, r) =>
      POSES.forEach(([act, since, way], k) => {
        const spot: Spot = { x: -(r * 1.7), y: 0, z: k * 1.05 - 4.7, h: 0, act, since, way, speed: 1.3 };
        drawActor(S, filmDress(look, r + 1), spot, 0, r * 10 + k, 1);
      }),
    );
  kit.commit();
  const at = new THREE.Vector3(who.length > 1 && who[1] !== 'far' ? -0.85 * (who.length - 1) : 0, 0.9, shift);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#8b8d86' }),
  );
  ground.receiveShadow = true;
  const [h, p] = [(heading * Math.PI) / 180, (pitch * Math.PI) / 180];
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 200);
  // (heading 0: from the front)
  cam.position.set(at.x + Math.cos(h) * Math.cos(p) * dist, at.y + Math.sin(p) * dist, at.z + Math.sin(h) * Math.cos(p) * dist); // prettier-ignore
  cam.lookAt(at);
  const sun = new THREE.DirectionalLight('#fff3df', 3);
  sun.position.set(at.x + Math.cos(h - 0.6) * 20, 18, at.z + Math.sin(h - 0.6) * 20);
  sun.target.position.copy(at);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
  scene.add(ground, sun, sun.target, new THREE.HemisphereLight('#cfe0f2', '#8d8878', 1.4));
  gl.render(scene, cam);
  const n = gl.info.render.triangles;
  kit.dispose();
  made?.dispose();
  return `${n} triangles; a person has ${personShape(0.45, 0.5).getAttribute('position').count / 3}`;
};
