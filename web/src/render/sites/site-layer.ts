// The building sites in the 3D city and the time-lapse that finishes them (projects/store.ts). Each project
// being built stands as far as it is today; "Finish building" lets the shell grow to the top, then the
// finished houses fade in with their tile while the site dissolves. Undo is a cross-fade back.
// One mesh per site shown and one for all jibs; nothing is drawn or updated without sites.
import * as THREE from 'three';
import type { ProjectStore } from '../../projects/store';
import type { Project } from '../../projects/types';
import { fadeEase } from '../fade';
import { Decks } from './decks';
import { siteDepth, siteMaterial, type SiteUniforms } from './site-material';
import { JIB_M, jibShape, siteShape } from './site-shape';

const GROW_S = 1.6;
/** The whole shell, from the ground to the top (s). */
const BUILD_S = 9;
/** Wait for the finished tile before the site dissolves, at most this long. */
const WAIT_MAX_S = 12;
const FADE_S = 1.4;
const MAX_JIBS = 32;
/** A jib turns about once in this many seconds of game pace, back and forth. */
const TURN_S = 70;

const enum Step {
  still,
  clear,
  build,
  wait,
  leave,
}

interface Site {
  p: Project;
  u: SiteUniforms;
  mesh: THREE.Mesh;
  steady: THREE.Material;
  fading: THREE.Material;
  step: Step;
  t: number;
  /** Shown (or fading in) as it stands today. */
  shown: boolean;
}

/** What the layer needs of the tiles: whether the drawn tile already has house `id`. */
export type HasHouse = (tx: number, tz: number, id: number) => boolean;

export class SiteLayer {
  private readonly sites = new Map<string, Site>();
  private readonly decks: Decks;
  private readonly work = (id: string): number | null => this.sites.get(id)?.u.uBuild.value ?? null;
  private readonly jibs: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private t = 0;
  private shadowIn = 0;
  private moved = false;
  still = false; // reduced motion: no time-lapse, only the cross-fades

  constructor(
    private readonly scene: THREE.Scene,
    private readonly store: ProjectStore,
    private readonly hasHouse: HasHouse,
    private readonly shadowsChanged: () => void,
  ) {
    this.jibs = new THREE.InstancedMesh(
      jibShape(),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      MAX_JIBS,
    );
    this.jibs.name = 'site-jibs';
    this.jibs.count = 0;
    this.jibs.visible = false;
    this.jibs.frustumCulled = false;
    this.jibs.castShadow = true;
    scene.add(this.jibs);
    this.decks = new Decks(scene, store);
    for (const p of store.list) if (store.stage(p.id) === 'building') this.add(p, true);
    store.lapse = (p, finished) => (finished ? this.finish(p) : this.undo(p));
  }

  /** Projects in their time-lapse now. */
  get busy(): number {
    let n = 0;
    for (const s of this.sites.values()) if (s.step !== Step.still) n++;
    return n;
  }

  /** Where building goes on, for the sounds. */
  places(out: { id: string; x: number; z: number }[]): void {
    out.length = 0;
    for (const s of this.sites.values())
      if (this.store.stage(s.p.id) === 'building') out.push({ id: s.p.id, x: s.p.x, z: s.p.z });
  }

  private add(p: Project, today: boolean): Site | null {
    const have = this.sites.get(p.id);
    if (have) return have;
    if (!p.site || p.area !== 'pilot') return null;
    const origin: [number, number, number] = [p.x, p.buildings[0]?.y ?? p.site.fence[0]?.[1] ?? 0, p.z];
    const geo = siteShape(p, origin);
    if (!geo.getAttribute('position').count) return null;
    const u: SiteUniforms = {
      uGrow: { value: today ? 1 : 0 },
      uBuild: { value: today ? p.progress : 0 },
      uFade: { value: 1 },
    };
    const steady = siteMaterial(u, false);
    const mesh = new THREE.Mesh(geo, steady);
    mesh.name = `site ${p.id}`;
    mesh.position.set(...origin);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = siteDepth(u);
    this.scene.add(mesh);
    const s: Site = {
      p,
      u,
      mesh,
      steady,
      fading: siteMaterial(u, true),
      step: Step.still,
      t: 0,
      shown: today,
    };
    this.sites.set(p.id, s);
    return s;
  }

  private finish(p: Project): void {
    const s = this.still ? this.sites.get(p.id) : this.add(p, false);
    if (!s) {
      this.store.show(p.id, 'finished');
      return;
    }
    this.store.show(p.id, this.still ? 'finished' : 'building');
    s.shown = false;
    s.step = this.still ? Step.wait : Step.clear;
    s.t = 0;
  }

  private undo(p: Project): void {
    const base = this.store.baseStage(p.id);
    this.store.show(p.id, base);
    const old = this.sites.get(p.id);
    const s = old ?? (base === 'building' ? this.add(p, true) : null);
    if (!s) return;
    if (base === 'building') {
      if (!old) s.u.uFade.value = 0;
      s.shown = true;
      s.step = Step.still;
    } else {
      s.shown = false;
      s.step = Step.leave;
    }
    s.t = 0;
  }

  /** `dt` seconds of real time, `pace` of game pace (0 while paused). */
  update(dt: number, pace: number): void {
    this.t += pace;
    let moved = false;
    for (const s of this.sites.values()) moved = this.move(s, dt) || moved;
    moved = this.decks.update(this.work, (3 * dt) / BUILD_S, dt / FADE_S) || moved;
    this.turn();
    // the shadows follow what grows a few times a second, as they do for new tiles
    this.shadowIn -= dt;
    this.moved ||= moved;
    if (this.moved && this.shadowIn <= 0) {
      this.moved = false;
      this.shadowIn = 0.3;
      this.shadowsChanged();
    }
  }

  /** Moves a site on; true when its shape or fade changed. */
  private move(s: Site, dt: number): boolean {
    const u = s.u;
    const before = u.uGrow.value + u.uBuild.value + u.uFade.value;
    s.t += dt;
    if (s.shown) {
      u.uFade.value = Math.min(1, u.uFade.value + dt / FADE_S);
      u.uGrow.value = Math.min(1, u.uGrow.value + dt / GROW_S);
      // undone in the middle of the time-lapse: the shell goes back down
      const d = s.p.progress - u.uBuild.value;
      u.uBuild.value += Math.sign(d) * Math.min(Math.abs(d), (3 * dt) / BUILD_S);
    } else if (s.step === Step.clear) {
      u.uFade.value = Math.min(1, u.uFade.value + dt / FADE_S);
      u.uGrow.value = Math.min(1, u.uGrow.value + dt / GROW_S);
      if (u.uGrow.value >= 1) s.step = Step.build;
    } else if (s.step === Step.build) {
      u.uBuild.value = Math.min(1, u.uBuild.value + dt / BUILD_S);
      if (u.uBuild.value >= 1 || !s.p.buildings.length) {
        this.store.show(s.p.id, 'finished');
        s.step = Step.wait;
        s.t = 0;
      }
    } else if (s.step === Step.wait) {
      if (this.drawn(s.p) || s.t > WAIT_MAX_S) {
        s.step = Step.leave;
        s.t = 0;
      }
    } else if (s.step === Step.leave) {
      u.uFade.value = Math.max(0, u.uFade.value - dt / FADE_S);
      if (u.uFade.value <= 0) {
        this.remove(s);
        return true;
      }
    }
    s.mesh.material = u.uFade.value < 1 ? s.fading : s.steady;
    s.mesh.castShadow = u.uFade.value > 0.5;
    return before !== u.uGrow.value + u.uBuild.value + u.uFade.value;
  }

  /** Every new house stands in the drawn tiles. */
  private drawn(p: Project): boolean {
    for (const [tx, tz, id] of this.store.houseTiles(p.id)) if (!this.hasHouse(tx, tz, id)) return false;
    return true;
  }

  private turn(): void {
    let n = 0;
    for (const s of this.sites.values()) {
      const g = s.u.uGrow.value * fadeEase(s.u.uFade.value);
      if (g <= 0) continue;
      for (const [x, y, z, h, reach] of s.p.site!.cranes) {
        if (n >= MAX_JIBS) break;
        const a = x * 0.7 + z * 1.3 + 2.4 * Math.sin((this.t * 2 * Math.PI) / TURN_S + x);
        this.m.makeRotationY(a);
        this.m.scale(this.s.set((g * reach) / JIB_M, g, g)).setPosition(x, y + h * s.u.uGrow.value, z);
        this.jibs.setMatrixAt(n++, this.m);
      }
    }
    this.jibs.count = n;
    this.jibs.visible = n > 0;
    if (n) this.jibs.instanceMatrix.needsUpdate = true;
  }

  private remove(s: Site): void {
    this.sites.delete(s.p.id);
    s.mesh.removeFromParent();
    s.mesh.geometry.dispose();
    s.steady.dispose();
    s.fading.dispose();
    s.mesh.customDepthMaterial?.dispose();
  }

  stats(): { sites: number; busy: number; jibs: number } {
    return { sites: this.sites.size, busy: this.busy, jibs: this.jibs.count };
  }

  dispose(): void {
    this.decks.dispose();
    for (const s of [...this.sites.values()]) this.remove(s);
    this.jibs.removeFromParent();
    this.jibs.geometry.dispose();
    (this.jibs.material as THREE.Material).dispose();
  }
}
