// Decks over railway tracks (Masaryk station, Smíchov terminal): one mesh each, there from the first column
// of the building work on. A deck grows with the work of its project and stays when the site has gone.
import * as THREE from 'three';
import type { ProjectStore } from '../../projects/store';
import type { Project } from '../../projects/types';
import { siteDepth, siteMaterial, type SiteUniforms } from './site-material';
import { deckShape } from './site-shape';

interface Deck {
  p: Project;
  u: SiteUniforms;
  mesh: THREE.Mesh;
  steady: THREE.Material;
  fading: THREE.Material;
}

export class Decks {
  private readonly list: Deck[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly store: ProjectStore,
  ) {
    for (const p of store.list) {
      if (p.area !== 'pilot') continue;
      const origin: [number, number, number] = [p.x, p.buildings[0]?.y ?? 0, p.z];
      const geo = deckShape(p, origin);
      if (!geo) continue;
      const stage = store.stage(p.id);
      const u: SiteUniforms = {
        uGrow: { value: 1 },
        uBuild: { value: stage === 'finished' ? 1 : stage === 'building' ? p.progress : 0 },
        uFade: { value: stage === 'today' ? 0 : 1 },
      };
      const steady = siteMaterial(u, false);
      const mesh = new THREE.Mesh(geo, steady);
      mesh.name = `deck ${p.id}`;
      mesh.position.set(...origin);
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = siteDepth(u);
      scene.add(mesh);
      this.list.push({ p, u, mesh, steady, fading: siteMaterial(u, true) });
    }
  }

  /** `work`: how far the work of a project shown as a site is; `step`, `fade`: the most to move now. True
   * when a deck changed. */
  update(work: (id: string) => number | null, step: number, fade: number): boolean {
    let moved = false;
    for (const { p, u, mesh, steady, fading } of this.list) {
      const stage = this.store.stage(p.id);
      const to =
        work(p.id) ?? (stage === 'finished' ? 1 : stage === 'building' ? p.progress : u.uBuild.value);
      const was = u.uBuild.value + u.uFade.value;
      u.uBuild.value += Math.max(-step, Math.min(step, to - u.uBuild.value));
      u.uFade.value = Math.max(0, Math.min(1, u.uFade.value + (stage === 'today' ? -fade : fade)));
      if (stage === 'today' && u.uFade.value === 0) u.uBuild.value = 0;
      mesh.visible = u.uFade.value > 0 && u.uBuild.value > 0;
      mesh.material = u.uFade.value < 1 ? fading : steady;
      mesh.castShadow = u.uFade.value > 0.5;
      moved ||= was !== u.uBuild.value + u.uFade.value;
    }
    return moved;
  }

  dispose(): void {
    for (const d of this.list) {
      d.mesh.removeFromParent();
      d.mesh.geometry.dispose();
      d.steady.dispose();
      d.fading.dispose();
      d.mesh.customDepthMaterial?.dispose();
    }
    this.list.length = 0;
  }
}
