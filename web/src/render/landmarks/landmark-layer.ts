// All landmark models in three meshes per cell of the city, built once on the main thread from landmarks.json: `main`
// (always drawn), `near` (fine detail such as lattice members, dissolving out with distance) and
// `far` (a see-through silhouette shell dissolving in over the same band). The two dither from one
// noise (as render/fade.ts does), so the change from lattice to shell is a blend, never a pop; nothing
// else changes level. Picking maps a hit back to the landmark's building, so the info panel works as
// for any building, and the selection tints that landmark.
import * as THREE from 'three';
import { shared, SNOW_GLSL } from '../materials';
import { Geom } from './geom';
import { buildLandmark, type LandmarkGeoms } from './generators/index';
import type { Landmark, LandmarkFile } from './types';

/** Distance band (m) over which near detail dissolves out and the far shell in. */
const BAND: [number, number] = [450, 850];
/** Landmarks are drawn in cells of this size, so those out of view or far off cost nothing. */
const CELL_M = 400;
/** Share of pixels the far shell covers when fully in (a lattice is mostly air). */
const SHELL_COVER = 0.55;

const BAND_GLSL = /* glsl */ `
#if LM_BAND > 0
float lmFar = smoothstep(${BAND[0].toFixed(1)}, ${BAND[1].toFixed(1)}, vDistLm);
float lmN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
#if LM_BAND == 1
if (lmN >= 1.0 - lmFar) discard;
#else
if (lmN < 1.0 - ${SHELL_COVER.toFixed(2)} * lmFar) discard;
#endif
#endif
`;

export class LandmarkLayer {
  readonly meshes: THREE.Mesh[] = [];
  readonly list: Landmark[];
  private readonly nearMeshes: THREE.Mesh[] = [];
  private readonly uSel = { value: -1 };

  constructor(file: LandmarkFile) {
    this.list = file.landmarks;
    const cells = new Map<string, LandmarkGeoms>();
    this.list.forEach((lm, i) => {
      const key = `${Math.floor(lm.x / CELL_M)},${Math.floor(lm.z / CELL_M)}`;
      let g = cells.get(key);
      if (!g) cells.set(key, (g = { main: new Geom(), near: new Geom(), far: new Geom() }));
      g.main.owner = g.near.owner = g.far.owner = i;
      try {
        buildLandmark(g, lm);
      } catch (err) {
        console.warn('landmark model failed', lm.id, err);
      }
    });
    const materials = [0, 1, 2].map((i) => this.material(i));
    for (const g of cells.values())
      (['main', 'near', 'far'] as const).forEach((band, i) => {
        if (g[band].triangles === 0) return;
        const mesh = new THREE.Mesh(g[band].build(), materials[i]);
        mesh.name = `landmarks-${band}`;
        mesh.castShadow = band !== 'far'; // the shell would cast a solid shadow under a lattice
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        mesh.geometry.computeBoundingSphere();
        this.meshes.push(mesh);
        if (band === 'near') this.nearMeshes.push(mesh);
      });
  }

  /** Skip the fine detail of cells where all of it is dissolved out already (every frame). */
  update(eye: THREE.Vector3): void {
    for (const m of this.nearMeshes) {
      const s = m.geometry.boundingSphere!;
      m.visible = s.center.distanceTo(eye) - s.radius < BAND[1];
    }
  }

  get triangles(): number {
    let n = 0;
    for (const m of this.meshes) n += m.geometry.getAttribute('position').count / 3;
    return n;
  }

  /** Landmark of a hit on one of the meshes (by the hit face's first vertex), or null. */
  at(mesh: THREE.Object3D, vertex: number): Landmark | null {
    if (!this.meshes.includes(mesh as THREE.Mesh)) return null;
    const i = (mesh as THREE.Mesh).geometry.getAttribute('aLandmark').getX(vertex);
    return this.list[Math.round(i)] ?? null;
  }

  /** Tint the selected landmark: by its picking building, or by its id for a place pick (null clears). */
  highlight(sel: { id: number; place?: string } | null): void {
    this.uSel.value = !sel
      ? -1
      : sel.id >= 0
        ? this.list.findIndex((l) => l.pick[0] === sel.id)
        : this.list.findIndex((l) => l.id === sel.place);
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }

  /** band 0 main, 1 near (dissolves out), 2 far shell (dissolves in). */
  private material(band: number): THREE.MeshLambertMaterial {
    // both sides: open shapes (parapets, lattice members, the shell) are seen from inside as well
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.defines = { LM_BAND: band };
    m.onBeforeCompile = (s) => {
      s.uniforms.uLens = shared.uLens;
      s.uniforms.uSel = this.uSel;
      s.uniforms.uSnow = shared.uSnow;
      s.uniforms.uNight = shared.uNight;
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aLandmark;\nvarying float vSelLm;\nvarying float vDistLm;\nvarying float vUpLm;\nuniform float uSel;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvSelLm = abs(aLandmark - uSel) < 0.5 ? 1.0 : 0.0;\nvDistLm = distance(position, cameraPosition);\nvUpLm = objectNormal.y;',
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying float vSelLm;\nvarying float vDistLm;\nvarying float vUpLm;\nuniform float uLens;\nuniform float uSnow;\nuniform float uNight;\n${SNOW_GLSL}`,
        )
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${BAND_GLSL}`)
        .replace(
          '#include <color_fragment>',
          // lenses colour buildings by data; a landmark model stays a neutral light grey there
          '#include <color_fragment>\nif (uLens > 0.5) diffuseColor.rgb = vec3(0.55);\nelse if (uSnow > 0.0) diffuseColor.rgb = snowCover(diffuseColor.rgb, gl_FrontFacing ? vUpLm : -vUpLm, uSnow);',
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vSelLm * vec3(0.55, 0.32, 0.02);\n// floodlit at night, as Prague lights its landmarks: walls more than roofs\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.78, 0.5) * (1.0 - 0.75 * abs(vUpLm)) * uNight * step(uLens, 0.5);',
        );
    };
    m.customProgramCacheKey = () => `praha-landmark-v3-${band}`;
    return m;
  }
}
