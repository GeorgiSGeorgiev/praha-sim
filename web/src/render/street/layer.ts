// Draws the protests, marches, parades, gatherings and film sets that are on (M9 parts 13 and 14). Which and since when
// comes from the simulation (events/gatherings.ts); what they look like from city_events.json, which both read.
// People are drawn near the camera only and dissolve with distance; nothing appears at a stroke.
import * as THREE from 'three';
import { type StreetEventDef, streetEvents, type StreetEventsFile } from '../../core/street-events';
import { fetchJson } from '../../data/decode';
import { STAGE, type SimEvent } from '../../sim/protocol';
import { CrowdProps } from '../fx/crowd-props';
import { FENCE_M, RALLY_SIGNS } from '../fx/crowd-shapes';
import { PEOPLE_M } from '../fx/crowd-util';
import { ROAD_LIFT } from '../surface';
import type { TileManager } from '../tiles/tile-manager';
import { chaseFx } from './chase-fx';
import { Column } from './column';
import { FILM_DARK, MAX_OUTAGES, shared } from '../materials';
import type { Gap } from './film/footing';
import { Signs } from './film/signs';
import { Glow } from './glow';
import { Kit } from './kit';
import { RAISE } from './looks';
import type { Raise, Stage } from './stage';
import type { Cast } from './film/set';
import { RiverFx } from './river-fx';
import { Soft } from './soft';
import { COME_S, GO_S, Venue } from './venue';

/** The clock of the drawing is pulled to the simulation's this fast (share per s), and set at once beyond (s). */
const PULL = 0.5;
const LOST_S = 6;
const MOVED_M = 4;
const AGAIN_S = 1;
/** So far round a film set the street lamps and windows are off (m). */
const DARK_M = 34;
const PICK_M = 0.45;
/** A bang is felt so far (m). */
const SHAKE_M = 90;

interface On {
  id: number;
  def: StreetEventDef;
  row: SimEvent;
  live: boolean;
  t: number;
  /** What the simulation said last, moved on since. */
  goal: number;
  over: number;
  column: Column | null;
  venue: Venue | null;
  river: RiverFx | null;
}

export class StreetLayer {
  private defs = new Map<string, StreetEventDef>();
  private readonly list: On[] = [];
  private rev = -1;
  private kit: Kit | null = null;
  private props: CrowdProps | null = null;
  private stage: Stage | null = null;
  private glow: Glow | null = null;
  private soft: Soft | null = null;
  private signs: Signs | null = null;
  /** How much the camera is shaken now (0–1). */
  jolt = 0;
  /** What was heard since it was asked last (audio/world.ts empties it). */
  readonly bangs: { what: 'shot' | 'boom' | 'crash'; x: number; y: number; z: number; loud: number }[] = [];
  private readonly laid = new THREE.Vector3(Infinity, 0, 0);
  private laidT = Infinity;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly tiles: TileManager,
    url: string | undefined,
    /** What one stands on at (x, z) where the ground is at y (a staircase's tread). */
    private readonly footing: (x: number, z: number, y: number) => number = (_x, _z, y) => y,
  ) {
    if (url)
      void fetchJson<StreetEventsFile>(url)
        .then((f) => {
          for (const d of streetEvents(f)) this.defs.set(d.id, d);
          this.rev = -1;
        })
        .catch((err) => console.warn('street events not loaded', err));
  }

  all(): StreetEventDef[] {
    return [...this.defs.values()];
  }

  update(dt: number, events: readonly SimEvent[], rev: number, camera: THREE.Camera): void {
    if (rev !== this.rev && this.defs.size) {
      this.rev = rev;
      this.read(events);
    }
    this.jolt = 0;
    if (this.bangs.length > 24) this.bangs.length = 0;
    if (!this.list.length) return;
    const S = (this.stage ??= this.begin());
    S.eye.setFromMatrixPosition(camera.matrixWorld);
    this.kit!.time.value = this.props!.time.value = (this.kit!.time.value + dt) % 3600;
    let moving = false;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const e = this.list[k]!;
      // (a halted column stands: its streets are not clear yet)
      const step = e.row.halt ? 0 : dt;
      e.goal += step;
      const off = e.goal - e.t - step;
      e.t = Math.abs(off) > LOST_S ? e.goal : Math.max(e.t, e.t + step + off * Math.min(1, PULL * dt));
      if (!e.live) e.over += dt;
      moving ||= !!e.column || !!e.venue?.moving || e.t < COME_S + 6 || !e.live;
      if (e.over > GO_S + 8) {
        e.venue?.dispose();
        this.list.splice(k, 1);
        this.laidT = Infinity;
      }
    }
    this.laidT += dt;
    if (!moving && this.laidT < AGAIN_S && S.eye.distanceToSquared(this.laid) < MOVED_M ** 2) return;
    this.laid.copy(S.eye);
    this.laidT = 0;
    this.kit!.begin(S.eye);
    this.glow!.n = 0;
    this.soft!.begin(S.eye);
    this.signs!.begin();
    this.props!.clearPeople();
    this.props!.clearFences();
    let dark = 0;
    for (const e of this.list) {
      S.at.set(e.def.x, 0, e.def.z);
      const y = S.ground(e.def.x, e.def.z, e.def.y);
      S.at.y = Number.isNaN(y) ? 0 : y;
      if (e.column?.near(S.eye, e.t, PEOPLE_M + 80)) e.column.draw(S, e.t, e.over, !!e.row.halt);
      if (e.venue && S.eye.distanceTo(S.at) < PEOPLE_M + 220) e.venue.draw(S, e.t, e.over);
      else if (e.venue) e.venue.cast.length = 0;
      // the lamps and windows round a film set are off, up to its fence
      if (e.venue?.film && dark < FILM_DARK)
        shared.uOutage.value[MAX_OUTAGES - ++dark]!.set(e.def.x, e.def.z, DARK_M, 0.9 * e.venue.film.up);
      const c = e.row.chase;
      if (c && e.def.open) {
        e.river ??= new RiverFx(e.def);
        e.river.draw(S, e.t, e.over, c.t < 0 ? -1 : c.t + e.t - (e.row.items[1] ?? e.t));
      } else if (c && c.t >= 0) chaseFx(S, c, c.t + e.t - (e.row.items[1] ?? e.t));
    }
    while (dark < FILM_DARK) shared.uOutage.value[MAX_OUTAGES - ++dark]!.w = 0;
    this.kit!.commit();
    this.glow!.commit();
    this.soft!.commit();
    this.signs!.commit();
    this.props!.commitPeople();
    this.props!.commitFences();
  }

  private begin(): Stage {
    const kit = (this.kit = new Kit(this.scene));
    const props = (this.props = new CrowdProps(this.scene));
    const glow = (this.glow = new Glow(this.scene));
    const soft = (this.soft = new Soft(this.scene));
    const signs = (this.signs = new Signs(this.scene));
    return {
      kit,
      glow,
      soft,
      signs,
      shakes: (x, z, much) => {
        const far = Math.hypot(x - this.stage!.eye.x, z - this.stage!.eye.z);
        this.jolt = Math.max(this.jolt, much * Math.max(0, 1 - far / SHAKE_M) ** 2);
      },
      bang: (what, x, y, z, loud) => this.bangs.push({ what, x, y, z, loud }),
      eye: new THREE.Vector3(),
      at: new THREE.Vector3(),
      ground: (x, z, y) =>
        this.footing(x, z, y === undefined || Number.isNaN(y) ? this.tiles.streetAt(x, z) : y + ROAD_LIFT),
      raise(what: Raise, x, y, z, h, seed, high) {
        if (what === RAISE.sign) props.sign(x, y, z, h, seed % RALLY_SIGNS, high);
        else if (what === RAISE.flag) props.flag(x, y, z, h, seed, high);
        else props.horn(x, y, z, h, high);
      },
      // (along the ground: from one foot to the other)
      fence: (x, y, z, h, high) => {
        const [c, s] = [(Math.cos(h) * FENCE_M) / 2, (Math.sin(h) * FENCE_M) / 2];
        const [a, b] = [this.tiles.streetAt(x - c, z - s), this.tiles.streetAt(x + c, z + s)];
        const g = this.tiles.streetAt(x, z);
        // (on a deck or where the ground is not known it is level)
        const lies = !Number.isNaN(a + b + g) && Math.abs(g - y) < 0.3;
        const m = lies ? (a + b) / 2 : y;
        props.fence(x, m, z, h, high, 1, lies ? (b - a) / FENCE_M : 0);
      },
    };
  }

  private read(events: readonly SimEvent[]): void {
    for (const e of this.list) e.live = false;
    for (const row of events) {
      const def = row.def ? this.defs.get(row.def) : undefined;
      if (!def) continue;
      const t = row.items[1] ?? 0;
      let e = this.list.find((q) => q.id === row.id);
      if (!e) {
        if (row.stage === STAGE.over) continue;
        e = {
          id: row.id,
          def,
          row,
          live: true,
          t,
          goal: t,
          over: 0,
          column: def.course ? new Column(def) : null,
          venue: def.course ? null : new Venue(def, this.scene, this.mat()),
          river: null,
        };
        this.list.push(e);
      }
      e.row = row;
      e.goal = t;
      e.live = row.stage !== STAGE.over;
    }
  }

  private mat(): THREE.Material {
    this.stage ??= this.begin();
    return this.props!.mat;
  }

  /** The person of a film set under a ray: "event|card" (card −1: one of the crew). */
  pick(ray: THREE.Ray): { id: string; distance: number } | null {
    let best: { id: string; distance: number } | null = null;
    for (const e of this.list) {
      if (!e.live || !e.venue) continue;
      for (const c of e.venue.cast) {
        const d = near(ray, c);
        if (d !== null && (!best || d < best.distance)) best = { id: cardId(e.def.id, c), distance: d };
      }
    }
    return best;
  }

  /** Everybody of a set as the film camera's view asks for them. */
  onSet(id: string): { id: string; x: number; y: number; z: number }[] {
    return this.castOf(id).map((c) => ({ id: cardId(id, c), x: c.x, y: c.y, z: c.z }));
  }

  /** From beside the main camera of a film set, a little higher: where its eye is, and what it looks at. */
  viewOf(id: string): { pos: [number, number, number]; at: [number, number, number] } | null {
    const d = this.defs.get(id);
    const [s, c] = [d?.scene?.at, d?.scene?.camera];
    if (!d || !s || !c) return null;
    const y = this.tiles.heightAt(s[0], s[1]);
    const v = d.scene!.view;
    const g = d.y !== undefined && !Number.isNaN(d.y) ? d.y : Number.isNaN(y) ? 0 : y;
    if (v) return { pos: [v[0]!, g + v[2]!, v[1]!], at: [v[3]!, g + v[5]!, v[4]!] };
    const h = c[2];
    // (behind the shoulder of the one who films, 2 m to the side)
    // (on a bridge not over the parapet)
    const back = d.y !== undefined ? 1.2 : Math.max(2.5, 13 - Math.hypot(c[0] - s[0], c[1] - s[1]));
    const [x, z] = [
      c[0] - Math.cos(h) * back - Math.sin(h) * 1.7,
      c[1] - Math.sin(h) * back + Math.cos(h) * 1.7,
    ];
    const m = d.y !== undefined ? -0.6 : 0.25;
    return {
      pos: [x, g + (d.y !== undefined ? 3.3 : 4.8), z],
      at: [s[0] + (c[0] - s[0]) * m, g + 1.7, s[1] + (c[1] - s[1]) * m],
    };
  }

  castOf(id: string): Cast[] {
    return this.list.find((e) => e.def.id === id)?.venue?.cast ?? [];
  }

  /** What does not touch the ground (or sinks into it) on the film sets that are on, and actors who slide or miss. */
  contacts(): { id: string; things: Gap[]; people: string[] }[] {
    const out = [];
    for (const e of this.list) {
      const f = e.venue?.film;
      if (f && this.stage) out.push({ id: e.def.id, ...f.contacts(this.stage) });
    }
    return out;
  }

  /** What runs now, for tests and tools. */
  debug(): { id: string; t: number; live: boolean; people: number; phase?: number; a?: number }[] {
    return this.list.map((e) => ({
      id: e.def.id,
      t: e.t,
      live: e.live,
      people: this.kit?.people.n ?? 0,
      ...(e.venue?.film && { phase: e.venue.film.at(e.t).phase, a: e.venue.film.at(e.t).a }),
    }));
  }

  dispose(): void {
    for (let k = 1; k <= FILM_DARK; k++) shared.uOutage.value[MAX_OUTAGES - k]!.w = 0;
    for (const e of this.list) e.venue?.dispose();
    this.list.length = 0;
    this.kit?.dispose();
    this.glow?.dispose();
    this.soft?.dispose();
    this.signs?.dispose();
    this.props?.dispose();
  }
}

const cardId = (event: string, c: Cast): string =>
  `${event}|${c.card}${c.card < 0 && c.part ? `|${c.part}` : ''}`;
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
function near(ray: THREE.Ray, c: Cast): number | null {
  A.set(c.x, c.y + 0.2, c.z);
  B.set(c.x, c.y + 1.7, c.z);
  if (ray.distanceSqToSegment(A, B, C) > PICK_M * PICK_M) return null;
  return C.distanceTo(ray.origin);
}
