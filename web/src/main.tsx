import { Vector3 } from 'three';
import { standsAt } from './render/agents/pick-person';
import { isPedKind, isSignalKind, KIND } from './sim/kinds';
import { FLAG_UNDERGROUND } from './sim/protocol';
import { render } from 'preact';
import { facadeOverride } from './render/materials';
import { signal } from '@preact/signals';
import './styles.css';
import './styles-shell.css';
import './styles-narrow.css';
import { App, type AppState } from './ui/App';
import { lang } from './i18n';
import { Catalog } from './data/catalog';
import { loadContent } from './data/content';
import { gpuName, strongGpu } from './core/gpu';
import { chooseTier } from './core/tier';
import { parseUrlState } from './core/url-state';
import type { Season } from './core/season';
import { momentTime, type Moment } from './core/sun-moments';
import type { EffectName } from './render/light-config';
import type { Speed } from './core/clock';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
document.documentElement.lang = lang.value;

const url = parseUrlState(window.location.search);
const tier = chooseTier(
  url.tier,
  localStorage.getItem('tier'),
  navigator.hardwareConcurrency || 4,
  /Mobi|Android/i.test(navigator.userAgent),
);
// developer overrides for profiling: ?aa=0|1&shadow=<map size>&facade=0|1|2 (facade detail level), lm=0 (no landmarks)
// &kits=<far>,<mid>,<near> (LOD0 kit radii in metres; kits=0 turns them off)
const dev = new URLSearchParams(window.location.search);
if (dev.has('aa')) tier.antialias = dev.get('aa') === '1';
else if (tier.name === 'medium') tier.antialias = strongGpu(gpuName());
if (dev.has('shadow')) tier.shadowMapSize = Number(dev.get('shadow')) || 0;
if (dev.has('facade')) facadeOverride(Number(dev.get('facade')));
if (dev.has('kits')) {
  const [far, mid, near] = (dev.get('kits') ?? '0').split(',').map(Number);
  tier.kitRadius = [far || 0, mid || 0, near || 0];
}
const state = signal<AppState>({ phase: 'loading', app: null, index: null, error: null });
render(<App state={state} tier={tier} />, uiRoot);

async function start(): Promise<void> {
  const catalog = new Catalog('data/');
  let index;
  try {
    index = await catalog.load();
  } catch (err) {
    state.value = { phase: 'nodata', app: null, index: null, error: String(err) };
    return;
  }
  // Three.js and the renderer arrive in their own chunk once the shell is on screen.
  const { createApp } = await import('./render/app');
  const app = createApp(canvas, catalog, tier, url);
  state.value = { phase: 'running', app, index, error: null, catalog };
  // hooks for the e2e and perf scripts (read state, look up a named place, move the camera)
  (window as unknown as { __praha: unknown }).__praha = {
    ready: () => app.isReady(),
    idle: () => app.tiles.idle,
    // level of detail of the tile at a place (0: the full one, -1: none yet)
    lodAt: (x: number, z: number) => app.tiles.lodAt(x, z),
    // how detailed each tree near by is drawn: x, z, 0 (full) … 3 (card), broken numbers on the way; and all changes
    treeLevels: () => app.tiles.treeLevels(),
    stats: () => app.stats(),
    fairStats: () => app.fairStats(),
    boatStats: () => app.boatStats(),
    // construction projects: their list, and finishing or undoing one
    projects: async () => (await app.projects).list,
    setProject: async (id: string, finished: boolean) => (await app.projects).set(id, finished),
    siteStats: () => app.siteStats(),
    railStats: () => app.railStats(),
    birdStats: () => app.birdStats(),
    playStats: () => app.playStats(),
    zooStats: () => app.zooStats(),
    gardensReady: () => app.gardensReady(),
    zooAnimal: (id: string) => app.zooAnimal(id),
    zooAt: (id: string) => app.zooAt(id),
    animalAt: (kind: 'squirrel' | 'coypu', x: number, z: number) => app.animals.near(kind, x, z),
    animalStats: () => app.animals.stats(),
    airStats: () => app.aviation.stats(),
    // the air ambulance, this many seconds into its flight
    heli: (t: number) => void (app.aviation.heliT = t),
    voices: () => app.sound.player.voiceCount,
    heard: () => app.sound.emitters.out.map((e) => ({ sound: e.sound, x: e.x, z: e.z, heard: e.heard })),
    time: () => app.clock.time,
    state: () => app.state(),
    tier: tier.name,
    find: async (name: string, kind?: number) => {
      const s = await catalog.global<{ entries: [string, number, number, number, number, number][] }>(
        'search',
      );
      const e = s.entries.find((r) => r[0] === name && (kind === undefined || r[1] === kind));
      return e ? { name: e[0], kind: e[1], x: e[2], z: e[3] } : null;
    },
    look: (x: number, z: number, distance: number, heading: number, pitch: number) =>
      app.look(x, z, distance, heading, pitch, false),
    // street view at eye height for the real-photo comparison (tests/e2e/tools/street.mjs)
    // (base: the floor's height, for a deck above the ground)
    eye: (x: number, z: number, eyeH: number, heading: number, pitch: number, base?: number) =>
      app.eye(x, z, eyeH, heading, pitch, base),
    // terrain height as drawn at a scene point (m Bpv; NaN where no tile is loaded), for checks
    ground: (x: number, z: number) => app.tiles.heightAt(x, z),
    // a fly-to like a search pick (agents fade through the jump)
    fly: (x: number, z: number, distance: number, heading: number, pitch: number) =>
      app.look(x, z, distance, heading, pitch, true),
    // curated place by id (content.json) and the number of place markers on the map
    place: async (id: string) => (await loadContent(catalog))?.byId.get(id) ?? null,
    markers: () => app.markers.pin.size + app.markers.panel.size,
    // hidden places in the area (curiosities, street art), for the visual marker check
    hidden: async () =>
      ((await loadContent(catalog))?.file.records ?? [])
        .filter((r) => r.inArea && (r.type === 'curiosity' || r.type === 'street_art'))
        .map((r) => ({ id: r.id, type: r.type, x: r.x, z: r.z })),
    // a date and a moment of its sun (core/sun-moments.ts), for the light comparison pictures
    moment: (y: number, m: number, d: number, at: Moment) => {
      const t = momentTime(y, m, d, at);
      app.setTime(t);
      return { time: t, ...app.sun() };
    },
    setTime: (t: number) => app.setTime(t),
    setEffect: (n: EffectName, on: boolean) => app.setEffect(n, on),
    light: () => app.light(),
    setTimeOfDay: (h: number) => app.setTimeOfDay(h),
    setSeason: (s: Season) => app.setSeason(s),
    setSpeed: (sp: Speed) => app.setSpeed(sp),
    lens: () => app.interaction.lens(),
    // simulation worker state (tick, systems, stats, agents drawn this frame)
    sim: () => ({
      ready: app.agents.sim.ready,
      tick: app.agents.sim.tick,
      systems: app.agents.sim.systems,
      stats: app.agents.sim.stats,
      drawn: app.agents.layer?.drawn ?? 0,
      error: app.agents.sim.error,
      eventsRev: app.agents.sim.eventsRev,
    }),
    simQuery: (what: string) => app.agents.sim.query(what),
    // drawn agents within r of x, z as interpolated this frame: [slot, kind, flags, x, y, z] (tools)
    agentsNear: (x: number, z: number, r: number) => {
      const s = app.agents.sim;
      const out: number[][] = [];
      for (let i = 0; i < s.n; i++) {
        const o = i * 4;
        if (s.kind[i] && Math.hypot(s.pos[o]! - x, s.pos[o + 2]! - z) < r)
          out.push([i, s.kind[i]!, s.flags[i]!, s.pos[o]!, s.pos[o + 1]!, s.pos[o + 2]!]);
      }
      return out;
    },
    // people drawn now whose middle is on the screen, nearest the camera first: [agent id, kind, x, y] (px)
    // (vehicles with `true`)
    peopleOnScreen: (vehicles = false) => {
      const s = app.agents.sim;
      const v = new Vector3();
      const eye = app.rig.camera.position;
      const out: [number, number, number, number, number][] = [];
      for (let i = 0; i < s.n; i++) {
        const k = s.kind[i]!;
        const person = isPedKind(k) && k < KIND.motorcycle;
        if (!s.id[i] || !k || isSignalKind(k) || s.presence[i]! < 0.9) continue;
        if (person === vehicles || s.flags[i]! & FLAG_UNDERGROUND) continue;
        v.set(s.pos[i * 4]!, standsAt(s, i, (x, z) => app.tiles.heightAt(x, z)) + 0.9, s.pos[i * 4 + 2]!);
        const far = v.distanceTo(eye);
        v.project(app.rig.camera);
        if (Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95 || v.z > 1 || far > 250) continue;
        const [x, y] = [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
        out.push([s.id[i]!, k, x, y, far]);
      }
      return out.sort((a, b) => a[4] - b[4]).map((r) => r.slice(0, 4));
    },
    // a fire in building id, or the one nearest (x, z) (M6); repairS shortens the repair (tests)
    fire: (o: { id?: number; x?: number; z?: number; repairS?: number }) =>
      app.agents.sim.post({ t: 'fire', ...o }),
    // the drawn fire particles and the events the main thread holds (M6)
    /** M6 flood: the discharge (m³/s) and the barriers (see MainToSim 'flood'). */
    skipTime: (h: number) => app.skipTime(h),
    flood: (o: { q?: number; barriers?: 'deploy' | 'remove' | 'up'; deployS?: number; course?: number }) =>
      app.agents.sim.post({ t: 'flood', ...o }),
    /** M6 events: outage (x, z or end), tram breakdown, water main, city event (see MainToSim). */
    outage: (o: { x?: number; z?: number; r?: number; durationS?: number; end?: boolean }) =>
      app.agents.sim.post({ t: 'outage', ...o }),
    tramBreakdown: (o: { x: number; z: number; clearS?: number; divertS?: number }) =>
      app.agents.sim.post({ t: 'tramBreakdown', ...o }),
    waterMain: (o: { x: number; z: number; repairS?: number }) =>
      app.agents.sim.post({ t: 'waterMain', ...o }),
    cityEvent: (o: { id: string; durationS?: number; end?: boolean }) =>
      app.agents.sim.post({ t: 'cityEvent', ...o }),
    events: () => app.agents.sim.events,
    // a vehicle of a kind on the road nearest (x, z), like the editor's spawn tool (model sheets)
    spawn: (kind: number, x: number, z: number, violate = false) =>
      app.agents.sim.post({ t: 'spawn', kind, x, z, violate }),
    // a crash of the moving vehicle nearest (x, z) (accidents.ts)
    accident: (x: number, z: number) => app.agents.sim.post({ t: 'accident', x, z }),
    // agents drawn now of the given kinds, nearest the camera target first:
    // [kind, x, z, heading, id, y (0: draped), flags][]
    agents: (kinds: number[], max = 20) => {
      const s = app.agents.sim;
      const t = app.target();
      const out: [number, number, number, number, number, number, number][] = [];
      for (let i = 0; i < s.n; i++)
        if (s.id[i] && kinds.includes(s.kind[i]!))
          out.push([
            s.kind[i]!,
            s.pos[i * 4]!,
            s.pos[i * 4 + 2]!,
            s.pos[i * 4 + 3]!,
            s.id[i]!,
            s.pos[i * 4 + 1]!,
            s.flags[i]!,
          ]);
      out.sort((a, b) => Math.hypot(a[1] - t.x, a[2] - t.z) - Math.hypot(b[1] - t.x, b[2] - t.z));
      return out.slice(0, max);
    },
    // pan pop-in test: enable/reset the counter, then read it
    pops: (cmd?: 'on' | 'reset') => {
      const p = app.agents.pops;
      if (cmd === 'on') p.enabled = true;
      if (cmd === 'reset') p.reset();
      return {
        popIn: p.popIn,
        popOut: p.popOut,
        frames: p.frames,
        gapFrames: p.gapFrames,
        inView: p.inView,
        events: p.events.slice(0, 10),
        // agent-frames seen per kind (only kinds that were seen)
        kinds: Object.fromEntries([...p.seenKind].flatMap((c, k) => (c ? [[k, c]] : []))),
      };
    },
    // move the camera without a fly-to (pan tests): shifts target and camera together
    moveTarget: (x: number, z: number) => app.moveTarget(x, z),
    target: () => app.target(),
    // zoom about the view target by a factor of the camera distance (pan tests)
    zoomBy: (f: number) => {
      const c = app.rig.camera.position;
      const t = app.rig.controls.target;
      c.sub(t).multiplyScalar(f).add(t);
    },
    flying: () => app.rig.flying,
    // building under a client point, without selecting it (lets tests find a clickable building)
    probe: (x: number, y: number) => app.interaction.pickAt(x, y),
    // full handle for profiling, only with ?debug=1
    app: new URLSearchParams(window.location.search).get('debug') === '1' ? app : undefined,
  };
}

void start();
