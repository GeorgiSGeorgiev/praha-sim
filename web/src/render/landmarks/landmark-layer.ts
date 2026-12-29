// All landmark models in three meshes per cell of the city, built once on the main thread from landmarks.json: `main`
// (always drawn), `near` (fine detail such as lattice members, dissolving out with distance) and
// `far` (a see-through silhouette shell dissolving in over the same band). The two dither from one
// noise (as render/fade.ts does), so the change from lattice to shell is a blend, never a pop; nothing
// else changes level. Picking maps a hit back to the landmark's building, so the info panel works as
// for any building, and the selection tints that landmark.
import * as THREE from 'three';
import { STREET_LIGHT_GLSL } from '../light';
import { MAX_OUTAGES, shared, SNOW_GLSL } from '../materials';
import { DETAIL_VERTEX_DECL, DETAIL_VERTEX_MAIN } from './detail-fade';
import { Geom } from './geom';
import { buildLandmark, type LandmarkGeoms } from './generators/index';
import { Scrapers } from './scrapers';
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

/** Stone courses, bricks and roof tiles drawn on the flat colours (no texture files): a tint per block, dark
 * joints and broad weathering. Each pattern fades out before it gets finer than the pixels. */
const PATTERN_GLSL = /* glsl */ `
float lmHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1147)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.3); }
float lmNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lmHash(i), lmHash(i + vec2(1, 0)), f.x), mix(lmHash(i + vec2(0, 1)), lmHash(i + vec2(1, 1)), f.x), f.y);
}
float lmPattern(vec3 p, vec3 n, float mat) {
  float m = mod(floor(mat + 0.5), 8.0);
  bool roofed = m >= 4.0;
  float wall = roofed ? m - 4.0 : m;
  float up = abs(n.y);
  vec2 side = normalize(n.xz + vec2(1e-5, 0.0));
  float u = dot(p.xz, vec2(-side.y, side.x));
  if (up < 0.3 && wall > 2.5) {
    // sgraffito 'letters': every block painted as a pyramid lit from the upper left
    vec2 q = vec2(u / 0.92, p.y / 0.46);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    float far = smoothstep(0.35, 1.1, max(fwidth(q.x), fwidth(q.y)));
    vec2 c = fract(q) * 2.0 - 1.0;
    float lit = abs(c.x) > abs(c.y) ? (c.x < 0.0 ? 1.08 : 0.42) : (c.y > 0.0 ? 0.96 : 0.3);
    float joint = smoothstep(0.88, 0.96, max(abs(c.x), abs(c.y)));
    return mix(mix(lit, 1.12, joint), 0.7, far);
  }
  vec2 size;
  float v = p.y;
  float amp;
  if (up < 0.3 && wall > 0.5) { size = wall > 1.5 ? vec2(0.6, 0.3) : vec2(0.95, 0.46); amp = wall > 1.5 ? 0.2 : 0.36; }
  else if (roofed && up > 0.12 && up < 0.96) { size = vec2(0.42, 0.42); v = p.y / sqrt(max(1.0 - up * up, 0.02)); amp = 0.26; }
  else return 1.0;
  float row = floor(v / size.y);
  float c = u / size.x + 0.5 * mod(row, 2.0) + 0.3 * lmHash(vec2(row, 3.0));
  float fine = 1.0 - smoothstep(0.25, 0.7, max(fwidth(v / size.y), fwidth(u / size.x)));
  float tint = (lmHash(vec2(floor(c), row)) - 0.5) * amp;
  vec2 j = vec2(fract(c) * size.x, fract(v / size.y) * size.y);
  float joint = 1.0 - smoothstep(0.02, 0.05, min(min(j.x, size.x - j.x), min(j.y, size.y - j.y)));
  float broad = (lmNoise(vec2(u * 0.16, p.y * 0.3)) - 0.5) * (amp * 0.7);
  return 1.0 + broad + fine * (tint - 0.2 * joint);
}
`;

/** `?holes=1`: back faces in magenta. A closed model shows none, so any magenta is a hole or a loose panel
 * (tests/visual/hotspots.mjs --set holes). */
const HOLES = typeof location !== 'undefined' && new URLSearchParams(location.search).get('holes') === '1';

export class LandmarkLayer {
  readonly meshes: THREE.Mesh[] = [];
  readonly list: Landmark[];
  /** Turning bridges of settling basins: drawn, but not picked and no roofs to land on. */
  readonly scrapers: Scrapers;
  private readonly nearMeshes: THREE.Mesh[] = [];
  private moved = 0;
  private readonly uSel = { value: -1 };
  private readonly uPxPerM = { value: 1000 };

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
    this.scrapers = new Scrapers(this.list, materials[1]!);
    for (const g of cells.values())
      (['main', 'near', 'far'] as const).forEach((band, i) => {
        if (g[band].triangles === 0) return;
        const mesh = new THREE.Mesh(g[band].build(band === 'main'), materials[i]);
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

  /** Skip the fine detail of cells where all of it is dissolved out already (every frame); `heightPx` of the
   * picture, `pace` the seconds that passed in it. */
  update(cam: THREE.PerspectiveCamera, heightPx: number, pace = 0): void {
    const eye = cam.position;
    this.moved += pace;
    this.scrapers.turn(this.moved, eye, BAND[1]);
    this.uPxPerM.value = heightPx / (2 * Math.tan((cam.fov * Math.PI) / 360));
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
    for (const m of [...this.meshes, ...this.scrapers.meshes]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }

  /** band 0 main, 1 near (dissolves out), 2 far shell (dissolves in). */
  private material(band: number): THREE.MeshLambertMaterial {
    // both sides: open shapes (parapets, lattice members, the shell) are seen from inside as well
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    m.defines = { LM_BAND: band, MAX_OUTAGES };
    m.onBeforeCompile = (s) => {
      s.uniforms.uLens = shared.uLens;
      s.uniforms.uSel = this.uSel;
      s.uniforms.uPxPerM = this.uPxPerM;
      s.uniforms.uSnow = shared.uSnow;
      s.uniforms.uNight = shared.uNight;
      s.uniforms.uOutage = shared.uOutage;
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aLandmark;\nattribute float aMat;\nvarying float vMatLm;\nvarying vec3 vPosLm;\nvarying vec3 vNrmLm;\nvarying float vSelLm;\nvarying float vDistLm;\nvarying float vUpLm;\nuniform float uSel;' +
            (band === 0 ? DETAIL_VERTEX_DECL : ''),
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvSelLm = abs(aLandmark - uSel) < 0.5 ? 1.0 : 0.0;\nvPosLm = position;\nvNrmLm = objectNormal;\n#ifdef USE_INSTANCING\nvPosLm = (instanceMatrix * vec4(position, 1.0)).xyz;\nvNrmLm = mat3(instanceMatrix) * objectNormal;\n#endif\nvDistLm = distance(vPosLm, cameraPosition);\nvUpLm = vNrmLm.y;\nvMatLm = aMat;' +
            (band === 0 ? DETAIL_VERTEX_MAIN : ''),
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying float vMatLm;\nvarying vec3 vPosLm;\nvarying vec3 vNrmLm;\nvarying float vSelLm;\nvarying float vDistLm;\nvarying float vUpLm;\nuniform float uLens;\nuniform float uSnow;\nuniform float uNight;\nuniform vec4 uOutage[MAX_OUTAGES];\n${STREET_LIGHT_GLSL}${SNOW_GLSL}${PATTERN_GLSL}`,
        )
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${BAND_GLSL}`)
        .replace(
          '#include <color_fragment>',
          // lenses colour buildings by data; a landmark model stays a neutral light grey there
          '#include <color_fragment>\ndiffuseColor.rgb *= lmPattern(vPosLm, vNrmLm, vMatLm);\nif (uLens > 0.5) diffuseColor.rgb = vec3(0.55);\nelse if (uSnow > 0.0) diffuseColor.rgb = snowCover(diffuseColor.rgb, gl_FrontFacing ? vUpLm : -vUpLm, uSnow);',
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vSelLm * vec3(0.55, 0.32, 0.02);\n// floodlit at night, as Prague lights its landmarks: walls more than roofs\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.78, 0.5) * (1.0 - 0.75 * abs(vUpLm)) * uNight * lampPower(vPosLm.xz) * (vMatLm > 7.5 ? 0.13 : 1.0) * step(uLens, 0.5);',
        );
      if (HOLES)
        s.fragmentShader = s.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\ngl_FragColor = gl_FrontFacing ? vec4(0.25, 0.25, 0.25, 1.0) : vec4(1.0, 0.0, 1.0, 1.0);',
        );
    };
    m.customProgramCacheKey = () => `praha-landmark-v8-${band}-${HOLES}`;
    return m;
  }
}
