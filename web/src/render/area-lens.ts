// The map views of whole areas: rent by district, where the river comes in a flood, building sites. Each is
// painted once into a picture that colours ground and houses alike (the same way as the air and noise views,
// field-lens.ts); when the projects change, the site picture blends into the new one.
import * as THREE from 'three';
import type { Catalog } from '../data/catalog';
import { loadContent } from '../data/content';
import type { Project } from '../projects/types';
import type { FloodData } from '../sim/data/flood';
import { FIELD } from './field-lens';

export type AreaKind = 'rent' | 'floodRisk' | 'sites';

export const AREA_NONE = '#a9aba6';
/** Asking rent (CZK/m² a month): bins and their colours, light to dark. */
export const RENT_BINS = [480, 490, 500];
export const RENT_COLORS = ['#f1eef6', '#bdc9e1', '#74a9cf', '#0570b0'];
/** Where the water comes: in the hundred-year flood in spite of the barriers, without them, or only in 2002's. */
export const FLOOD_COLORS = ['#08306b', '#e69f00', '#9ecae1'];
/** Being built, planned, finished; the ring around a site in which its noise is felt. */
export const SITE_COLORS = { building: '#d55e00', planned: '#cc79a7', finished: '#0072b2', felt: '#e3c3a5' };
export const Q100 = 4020;
export const Q2002 = 5160;
/** As far as a site is felt (mood_factors.M1.yaml mood-site). */
const FELT_M = 300;
const PX = 1024;
const FADE_S = 0.8;
const MARGIN_M = 400;

export interface AreaSources {
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** Outlines of the districts and their rent. */
  districts: () => Promise<{ rings: number[][]; rent: number | null }[]>;
  flood: () => FloodData | null;
  projects: () => { p: Project; finished: boolean }[];
  /** Counts the changes of the projects. */
  rev: () => number;
}

export function rentColor(rent: number): string {
  let b = 0;
  while (b < RENT_BINS.length && rent >= RENT_BINS[b]!) b++;
  return RENT_COLORS[b]!;
}

export class AreaLens {
  private readonly x0: number;
  private readonly z0: number;
  private readonly span: number;
  private readonly shown: HTMLCanvasElement;
  private readonly tex: THREE.CanvasTexture;
  private readonly done = new Map<AreaKind, HTMLCanvasElement>();
  private districts: { rings: number[][]; rent: number | null }[] | null = null;
  private asked = false;
  private kind: AreaKind | null = null;
  private rev = -1;
  private fade = 1;

  constructor(private readonly from: AreaSources) {
    const b = from.bounds;
    this.span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 2 * MARGIN_M;
    this.x0 = (b.minX + b.maxX - this.span) / 2;
    this.z0 = (b.minZ + b.maxZ - this.span) / 2;
    this.shown = canvas();
    fill(this.shown);
    this.tex = new THREE.CanvasTexture(this.shown);
    this.tex.flipY = false;
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
  }

  update(kind: AreaKind | null, dt: number): void {
    if (!kind) {
      this.kind = null;
      return;
    }
    FIELD.uField.value = this.tex;
    FIELD.uFieldBox.value.set(this.x0, this.z0, 1 / this.span, 1 / this.span);
    const rev = kind === 'sites' ? this.from.rev() : 0;
    if (kind !== this.kind || rev !== this.rev) {
      const c = kind === 'sites' ? this.sites() : (this.done.get(kind) ?? this.paint(kind));
      if (!c) return;
      this.done.set(kind, c);
      this.kind = kind;
      this.rev = rev;
      this.fade = 0;
    }
    if (this.fade >= 1) return;
    // a share of what is still missing, so that the last frame shows the new picture alone
    const step = Math.min(1, dt / FADE_S / (1 - this.fade));
    this.fade = Math.min(1, this.fade + dt / FADE_S);
    const g = this.shown.getContext('2d')!;
    g.globalAlpha = step;
    g.drawImage(this.done.get(kind)!, 0, 0);
    this.tex.needsUpdate = true;
  }

  private paint(kind: AreaKind): HTMLCanvasElement | null {
    if (kind === 'floodRisk') return this.water();
    if (!this.asked) {
      this.asked = true;
      this.from.districts().then(
        (d) => (this.districts = d),
        (err) => console.warn('districts not loaded', err),
      );
    }
    if (!this.districts) return null;
    const c = canvas();
    const g = fill(c);
    for (const d of this.districts) if (d.rent !== null) this.shape(g, d.rings, rentColor(d.rent));
    // the borders, so that neighbours in one class stay two districts
    for (const d of this.districts) this.line(g, d.rings, '#ffffff', 3);
    return c;
  }

  private water(): HTMLCanvasElement | null {
    const d = this.from.flood();
    if (!d) return null;
    const c = canvas();
    const g = fill(c);
    const k = PX / this.span;
    const w = Math.max(1, d.cell * k + 0.6);
    for (let i = 0; i < d.index.length; i++) {
      const q = d.wetQ[i]!;
      if (q > Q2002) continue;
      const ix = d.index[i]! % d.nx;
      const iz = (d.index[i]! - ix) / d.nx;
      g.fillStyle = FLOOD_COLORS[q > Q100 ? 2 : d.wetQBar[i]! > Q100 ? 1 : 0]!;
      g.fillRect((d.x0 + ix * d.cell - this.x0) * k, (d.z0 + iz * d.cell - this.z0) * k, w, w);
    }
    return c;
  }

  private sites(): HTMLCanvasElement {
    const c = canvas();
    const g = fill(c);
    const all = this.from.projects().filter((r) => r.p.area === 'pilot');
    const outlines = (p: Project): number[][] => [...(p.site?.lots ?? []), ...p.buildings.map((b) => b.ring)];
    const active = (r: (typeof all)[number]): boolean => !r.finished && r.p.status === 'under_construction';
    for (const r of all)
      if (active(r)) {
        this.shape(g, outlines(r.p), SITE_COLORS.felt);
        this.line(g, outlines(r.p), SITE_COLORS.felt, 2 * FELT_M);
        if (r.p.kind === 'tram')
          this.line(
            g,
            r.p.lines.map((l) => l.path),
            SITE_COLORS.felt,
            2 * FELT_M,
            false,
          );
      }
    for (const r of all) {
      const color = r.finished
        ? SITE_COLORS.finished
        : active(r)
          ? SITE_COLORS.building
          : SITE_COLORS.planned;
      this.shape(g, outlines(r.p), color);
      this.line(
        g,
        r.p.lines.map((l) => l.path),
        color,
        12,
        false,
      );
    }
    return c;
  }

  private path(g: CanvasRenderingContext2D, rings: readonly number[][], close: boolean): void {
    const k = PX / this.span;
    g.beginPath();
    for (const r of rings) {
      for (let i = 0; i + 1 < r.length; i += 2) {
        const [x, y] = [(r[i]! - this.x0) * k, (r[i + 1]! - this.z0) * k];
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      if (close) g.closePath();
    }
  }

  private shape(g: CanvasRenderingContext2D, rings: readonly number[][], color: string): void {
    this.path(g, rings, true);
    g.fillStyle = color;
    g.fill();
  }

  private line(
    g: CanvasRenderingContext2D,
    rings: readonly number[][],
    color: string,
    m: number,
    close = true,
  ): void {
    this.path(g, rings, close);
    g.strokeStyle = color;
    g.lineWidth = Math.max(1, (m * PX) / this.span);
    g.lineJoin = g.lineCap = 'round';
    g.stroke();
  }

  dispose(): void {
    this.tex.dispose();
  }
}

function canvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  return c;
}

function fill(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d')!;
  g.fillStyle = AREA_NONE;
  g.fillRect(0, 0, PX, PX);
  return g;
}

/** The districts' outlines with the asking rent curated for each (null: none of its own). */
export async function districtRents(catalog: Catalog): Promise<{ rings: number[][]; rent: number | null }[]> {
  const [d, content] = await Promise.all([
    catalog.global<{ momc: { name: string; rings: number[][] }[] }>('districts'),
    loadContent(catalog),
  ]);
  const rent = new Map(
    content?.file.districts?.map((r) => [r.district, r.metrics['avg_asking_rent_czk_m2']?.value]),
  );
  return d.momc.map((m) => ({ rings: m.rings, rent: rent.get(m.name) ?? null }));
}
