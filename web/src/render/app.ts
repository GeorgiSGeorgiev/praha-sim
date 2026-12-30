// Renderer entry (dynamically imported, so Three.js loads as its own chunk after the UI shell).
import * as THREE from 'three';
import { AutoRes } from './auto-res';
import { AIR, AIR_ROW, installToneMapping } from './air';
import type { Catalog } from '../data/catalog';
import { agentRate, GameClock, pragueParts } from '../core/clock';
import { LoadPace } from '../core/load-pace';
import { dayShare } from '../core/birds';
import { sunAt } from '../core/sun';
import { pragueDate } from '../core/sun-moments';
import { loadRandom, randomCommand } from '../data/random-setting';
import { loadShoots } from '../data/shoot-setting';
import { isSeason } from '../core/season';
import { uTreeEye, uTreeRadius } from './trees/tree-look';
import { cityUsable, usable } from '../core/usable';
import { firstCornerRules } from './first-corner';
import { installTrees } from './trees/tree-models';
import { NatureLayer } from './nature/layer';
import { PLAY } from '../core/park-play';
import { ParkPlay } from './parks/play-layer';
import { ShoreTrees } from './tiles/shore-trees';
import { setPonds, uPond } from './tiles/water-look';
import { FilmCam } from './follow/film-cam';
import { Follow } from './follow/follow';
import { RoofField } from './follow/roof-field';
import { Wild } from './follow/wild';
import { Flyover } from './follow/flyover';
import { Veil } from './follow/veil';
import { CALM, factorsOf } from '../sim/weather-effects';
import { WeatherView } from './weather-view';
import type { Tier } from '../core/tier';
import { writeCam, type UrlState } from '../core/url-state';
import { CameraRig } from './camera';
import { standHeight } from './stand';
import { Agents } from './agents';
import { roofOpen } from './agents/soft-top';
import type { AppHandle } from './app-handle';
import { flightWatch, landAt } from './flight-watch';
import { FireLayer } from './fx/fire-layer';
import { ScaffoldLayer } from './fx/scaffold-layer';
import { LadderLayer } from './fx/ladder-layer';
import { SprayLayer } from './fx/spray-layer';
import { FireCrews } from './fx/fire-crews';
import { FloodLayer } from './fx/flood-layer';
import { PuddleLayer } from './fx/puddle-layer';
import { PowerLayer } from './fx/power';
import { Soundscape } from '../audio/soundscape';
import { Surroundings } from '../audio/surroundings';
import { SoundWorldView } from '../audio/world';
import { AnimalsLayer } from './animals/layer';
import { People } from './animals/people';
import { AviationLayer } from './aviation/layer';
import { BirdsLayer } from './birds/layer';
import { BoatsLayer } from './boats/layer';
import { RailSignalsLayer } from './rail/signals';
import { PersonWay } from './agents/person-way';
import { pickPerson } from './agents/pick-person';
import { pickVehicle } from './agents/pick-vehicle';
import { AreaLens, districtRents } from './area-lens';
import { CityFlows } from './city-flows';
import { FieldLens } from './field-lens';
import { FairsLayer } from './fairs/layer';
import { CrowdLayer } from './fx/crowd-layer';
import { written } from './lettering';
import { shaken } from './shake';
import { StreetLayer } from './street/layer';
import { WorksLayer } from './fx/works-layer';
import { Harvest } from './fairs/harvest';
import { Greens } from './props/greens';
import { ZooGate } from './zoo/gate';
import { Gardens } from './gardens/layer';
import { CrossingsLayer } from './roads/crossings';
import { LaneArrows } from './roads/lane-arrows';
import { ParkedBikes } from './props/parked-bikes';
import { footprintOf, ViewPredictor } from './agents/footprint';
import { DRESSED, warmthOf } from './agents/wardrobe';
import { createInteraction } from './interaction';
import { MarkerLayer } from './content/markers';
import type { MarkerShape } from './content/marker-shapes';
import { LandmarkLayer } from './landmarks/landmark-layer';
import { CityProps } from './props/city-props';
import { nearThings } from './props/near-first';
import type { StopsFile } from './props/stops';
import { updateCuts } from './tiles/open-cuts';
import { StreetProps, type EntrancesFile, type GatesFile } from './props/street-props';
import { GarageRamps, type GarageRamp } from './tiles/garage-ramps';
import { PortalMask, type PortalRec } from './tiles/portal-mask';
import { clipList, type LandmarkFile } from './landmarks/types';
import { isLensId, LENSES } from './lens';
import { PathLens } from './path-lens';
import { TrafficLens } from './traffic-lens';
import { dataTexture, shared, detailLevel } from './materials';
import { Bloom } from './bloom';
import { AFTER_LAYER, Steady } from './steady';
import { effectsFor, Environment } from './sky';
import { GROUND_NATURAL, paletteBytes } from './style';
import { MeshPool } from './tiles/mesh-pool';
import { TileManager } from './tiles/tile-manager';
import type { TileView } from './tiles/tile-view';
import { insideRing } from '../edits/houses';
import { editMode, EditStore } from '../edits/store';
import type { WorldEdits } from '../edits/model';
import { openProjects, type ProjectStore } from '../projects/store';
import { SiteLayer } from './sites/site-layer';
import type { ProjectFile } from '../projects/types';
import { attachPaintings } from './art/paintings';
import { EditorController } from './editor/controller';
import { TILE } from '../data/tile';

export type { AppHandle, FrameStats } from './app-handle';

const FRAME_SAMPLES = 240;
/** Ground people play on: park, grass, meadow (style.ts), not under trees. */
const PLAY_GRASS = new Set([15, 18, 33]);
const PLAY_PAVED = new Set([10, 11, 12]);

export function createApp(canvas: HTMLCanvasElement, catalog: Catalog, tier: Tier, url: UrlState): AppHandle {
  const index = catalog.index;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: tier.antialias,
    powerPreference: 'high-performance',
  });
  firstCornerRules(renderer.getContext());
  const autoRes = new AutoRes();
  // (tests and measurements compare builds at the full resolution, unless they ask: ?res=auto)
  const asked = new URLSearchParams(window.location.search).get('res') === 'auto';
  autoRes.set((asked || !navigator.webdriver) && localStorage.getItem('autoResolution') !== '0');
  const sharpness = (): void =>
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier.maxPixelRatio) * autoRes.share);
  sharpness();
  renderer.toneMapping = installToneMapping() ? THREE.CustomToneMapping : THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.info.autoReset = false;
  if (tier.shadowMapSize > 0) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  installTrees(renderer);
  const scene = new THREE.Scene();
  const env = new Environment(
    scene,
    tier.shadowMapSize,
    tier.shadowExtent,
    effectsFor(tier.name, url.fx),
    tier.name,
  );
  const bloom = new Bloom(renderer);
  const palette = { bytes: paletteBytes(GROUND_NATURAL), version: 0 };
  shared.uLensPalette.value = dataTexture(paletteBytes({}), 256, 1, THREE.RGBAFormat);
  shared.uDetail.value = detailLevel(tier.name === 'low' ? 0 : tier.name === 'medium' ? 1 : 2);
  shared.uKitRadius.value.set(tier.kitRadius[0], tier.kitRadius[1], tier.kitRadius[2]);
  uTreeRadius.value = tier.treeRadius;

  // landmark models: the workers need their clip circles before meshing any tile
  const landmarkFile: Promise<LandmarkFile | null> = index.globals.landmarks
    ? catalog.global<LandmarkFile>('landmarks').catch((err) => {
        console.warn('landmarks.json not loaded', err);
        return null;
      })
    : Promise.resolve(null);
  // profiling override ?lm=0: no landmark models and no clipping of the generic massing for them
  const noLandmarks = new URLSearchParams(window.location.search).get('lm') === '0';
  const edits = EditStore.open(editMode(), TILE);
  // the construction projects the player finished (projects/store.ts), laid over the edits
  const projects = openProjects(
    index.globals.projects
      ? catalog.global<ProjectFile>('projects').catch((err) => {
          console.warn('projects.json not loaded', err);
          return null;
        })
      : Promise.resolve(null),
    edits,
    TILE,
  );
  // passages through buildings standing on roads and paths (pipeline pack/passages.py)
  const passageFile: Promise<Float32Array | null> = index.globals.passages
    ? catalog
        .global<{ passages: number[][] }>('passages')
        .then((f) => new Float32Array(f.passages.flat()))
        .catch((err) => {
          console.warn('passages.json not loaded', err);
          return null;
        })
    : Promise.resolve(null);
  // (the zoo's aviaries are houses on the map, and are drawn by render/zoo)
  const drawnEdits = (p: { compose(): WorldEdits }): WorldEdits => {
    const e = p.compose();
    return { ...e, gone: index.gone, clear: [...(e.clear ?? []), ...(index.bare ?? [])] };
  };
  const pool = new MeshPool(
    tier.workers,
    landmarkFile.then((f) => (noLandmarks ? null : clipList(f))),
    projects.then((p) => drawnEdits(p)),
    passageFile,
  );
  const tiles = new TileManager(
    catalog,
    pool,
    palette,
    tier.shadowMapSize > 0,
    tier.lod0Distance,
    tier.lod1Distance,
    (env.shadows?.reach ?? 0) * 1.05,
    tier.kitRadius,
    tier.treeRadius,
  );
  scene.add(tiles.root);
  let disposed = false;
  let siteLayer: SiteLayer | null = null; // construction sites and their time-lapse (sites/site-layer.ts)
  // edits change: the workers get the new document, the touched tiles are meshed again
  void Promise.all([edits, projects]).then(([store, built]) => {
    store.onChange((_, changed) => {
      pool.setEdits(drawnEdits(built));
      const list = changed === 'all' ? tiles.views().map((v) => [v.tx, v.tz] as [number, number]) : changed;
      for (const [tx, tz] of list) tiles.reload(tx, tz);
    });
    built.onDraw((list) => {
      pool.setEdits(drawnEdits(built));
      for (const [tx, tz] of list) tiles.reload(tx, tz);
    });
    if (disposed) return;
    siteLayer = new SiteLayer(
      scene,
      built,
      (tx, tz, id) => (tiles.view(tx, tz)?.indexOf(id) ?? -1) >= 0,
      () => env.invalidateShadows(),
    );
    siteLayer.still = weather.reducedMotion;
  });
  // warm both fade variants of a new tile's materials off the main thread (KHR_parallel_shader_compile):
  // the first dissolve of each kind of material otherwise stalled a frame on its compile
  tiles.prepare = async (view) => {
    view.setFade(0);
    await renderer.compileAsync(view.group, rig.camera, scene);
    view.setFade(1);
    await renderer.compileAsync(view.group, rig.camera, scene);
  };

  // context ground beyond the packed tiles, below them so it never z-fights
  const b = index.bounds;
  const far = new THREE.Mesh(
    new THREE.PlaneGeometry(60000, 60000),
    new THREE.MeshLambertMaterial({ color: 0x7d8572 }),
  );
  far.material.defines = { HAZE_PIXEL: '' };
  far.rotation.x = -Math.PI / 2;
  far.position.set((b.minX + b.maxX) / 2, index.elevation.min - 6, (b.minZ + b.maxZ) / 2);
  far.name = 'context-ground';
  far.renderOrder = 0.75; // after the buildings and the terrain (0.5): only the pixels it shows are lit
  scene.add(far);

  const fallbackGround = index.elevation.min + 25;
  const rig = new CameraRig(canvas, b, (x, z) => tiles.heightAt(x, z), fallbackGround);
  const s = index.start;
  if (url.cam) rig.fromState(url.cam);
  else rig.look(s.x, s.z, s.distance, s.heading, s.pitch);
  rig.controls.addEventListener('end', () => scheduleUrl());

  const clock = new GameClock(Date.now(), url.paused ? 0 : (url.speed ?? 1));
  if (isSeason(url.season)) clock.setSeason(url.season);
  const start = url.date ? pragueDate(url.date, clock.hours) : null;
  if (start !== null) clock.time = start;
  if (url.hours !== null) clock.setTimeOfDay(url.hours);
  const compile = (o: THREE.Object3D): void => {
    // compileAsync collects the programs synchronously, so the object needs to be visible only now
    const v = o.visible;
    o.visible = true;
    void renderer.compileAsync(o, rig.camera, scene);
    o.visible = v;
  };
  const eye = rig.camera.position;
  const whole = new URLSearchParams(location.search).get('region') === 'all';
  const agents = new Agents(catalog, tier, scene, clock.time, clock.speed, compile, eye, whole);
  // road edits reach the car network in the sim worker (sim/data/edit-network.ts)
  const random = loadRandom();
  if (random.on) agents.sim.post(randomCommand(random));
  if (loadShoots()) agents.sim.post({ t: 'shoots', on: true });
  void projects.then((p) => {
    const tell = (): void => agents.sim.post({ t: 'built', rings: p.outlines() });
    p.onDraw(tell);
    tell();
    const done = (): void => agents.sim.post({ t: 'projects', done: p.finishedIds, ...p.places() });
    p.onChange(done);
    done();
  });
  void edits.then((s) => s.onLines((lines) => agents.sim.post({ t: 'edits', lines })));
  const groundAt = (x: number, z: number) => tiles.heightAt(x, z);
  // (what one stands on: a road lies higher than a square)
  const streetAt = (x: number, z: number) => tiles.streetAt(x, z);
  const liftAt = (x: number, z: number) => tiles.liftAt(x, z);
  const roofs = new RoofField(tiles);
  let sun = sunAt(clock.date);
  const weather = new WeatherView(scene, tier.name, env, url.weather, clock.time);
  const falling = weather.objects();
  for (const o of falling) o.layers.set(AFTER_LAYER);
  const steady = new Steady(renderer, () => falling.some((o) => o.visible));
  for (const o of falling) void renderer.compileAsync(o, rig.camera, scene);
  const going = { ...CALM };
  weather.tell = (sky) => {
    agents.setWeather(sky);
    fairsLayer.setOutdoors(factorsOf(sky, going).tourists);
  };
  env.setSun(sun, clock.time);

  let urlTimer = 0;
  function scheduleUrl(): void {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => writeCam(rig.state()), 600);
  }

  function resize(): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    rig.resize(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  const frameMs = new Float32Array(FRAME_SAMPLES);
  let frameCount = 0;
  let last = performance.now();
  let frameSmooth = 16;
  let lastSunUpdate = -Infinity;
  let ready = false;
  const frameCbs: (() => void)[] = [];
  const interaction = createInteraction(canvas, tiles, rig.camera, palette);
  const g = index.globals as Record<string, string | undefined>;
  const dataUrl = (f: string | undefined) =>
    f ? new URL(catalog.base + f, document.baseURI).href : undefined;
  const cityFlows = new CityFlows({
    network: dataUrl(g.network),
    macro: dataUrl(g.macro),
    projectFlows: dataUrl(g.projectFlows),
  });
  void projects.then((p) => {
    const tell = (): void => cityFlows.finished(p.finishedIds);
    p.onChange(tell);
    tell();
  });
  const fieldLens = new FieldLens(cityFlows);
  let projectsNow: ProjectStore | null = null;
  void projects.then((p) => (projectsNow = p));
  const areaLens = new AreaLens({
    bounds: index.bounds,
    districts: () => districtRents(catalog),
    flood: () => floodLayer.data,
    projects: () =>
      (projectsNow?.list ?? []).map((p) => ({
        p,
        finished: p.status === 'completed' || projectsNow!.finished(p.id),
      })),
    rev: () => (projectsNow ? projectsNow.rev + 1 : 0),
  });
  const personWay = new PersonWay(agents.sim, groundAt);
  scene.add(personWay.group);
  interaction.setPeople(
    (ray) => pickPerson(agents.sim, streetAt, ray),
    (ray) => pickVehicle(agents.sim, streetAt, ray, agents.showsUnder),
  );
  const trafficLens = new TrafficLens(cityFlows, groundAt);
  scene.add(trafficLens.lines);
  const pathLens = new PathLens(
    { network: dataUrl(g.network), peds: dataUrl(g.peds), transit: dataUrl(g.transit) },
    groundAt,
  );
  scene.add(...pathLens.objects());
  const paintings = attachPaintings(scene, edits);
  let editorNow: EditorController | null = null;
  const editor = editMode()
    ? edits.then((store) => {
        if (disposed) return null;
        editorNow = new EditorController(
          canvas,
          rig.camera,
          rig.controls,
          tiles,
          interaction,
          store,
          (kind, x, z) => agents.sim.post({ t: 'spawn', kind, x, z }),
          scene,
          { network: dataUrl(g.network), peds: dataUrl(g.peds) },
        );
        return editorNow;
      })
    : Promise.resolve(null);
  interaction.setLens(isLensId(url.lens) ? url.lens : 'normal');
  let landmarks: LandmarkLayer | null = null;
  const markers: Record<MarkerShape, MarkerLayer> = {
    pin: new MarkerLayer('pin'),
    panel: new MarkerLayer('panel'),
  };
  for (const layer of Object.values(markers)) {
    scene.add(layer.mesh);
    void renderer.compileAsync(layer.mesh, rig.camera, scene); // no compile stall at the first find
  }
  interaction.setMarkers(Object.values(markers));
  void landmarkFile.then((f) => {
    if (!f || disposed || noLandmarks) return;
    landmarks = new LandmarkLayer(f);
    roofs.landmarks = landmarks;
    roofs.clear();
    for (const m of [...landmarks.meshes, ...landmarks.scrapers.meshes]) scene.add(m);
    interaction.setLandmarks(landmarks);
  });
  // wall gates and doors (optional globals of 14_pack)
  let props: StreetProps | null = null;
  const optional = <T>(
    name: 'wallGates' | 'entrances' | 'portals' | 'garages' | 'stops' | 'furniture' | 'staircases',
  ): Promise<T | null> =>
    index.globals[name] ? catalog.global<T>(name).catch(() => null) : Promise.resolve(null);
  let portalMask: PortalMask | null = null; // no grass inside the tunnel mouths (tiles/portal-mask.ts)
  void optional<{ portals: PortalRec[] }>('portals').then((f) => {
    if (f && !disposed) portalMask = new PortalMask(f.portals);
  });
  let garages: GarageRamps | null = null; // ramps into underground car parks (tiles/garage-ramps.ts)
  void optional<{ ramps: GarageRamp[] }>('garages').then((f) => {
    if (!f || disposed) return;
    garages = new GarageRamps(f.ramps);
    scene.add(garages.mesh);
  });
  const near = nearThings(catalog.base, index.near, eye.x, eye.z);
  // stops, benches, bins, lamps, staircases
  const cityProps = new CityProps(scene, optional, near.then((n) => n?.furniture ?? null), usable); // prettier-ignore
  const doors = (g: GatesFile | null, e: EntrancesFile | null): void => {
    if (disposed || (!g && !e)) return;
    for (const m of props?.meshes ?? []) scene.remove(m);
    props?.dispose();
    // (a house that the zoo draws itself has no door of the city's)
    const still = (r: number[]): boolean => !index.goneAt?.some((h) => insideRing(h, r[0]!, r[1]!));
    props = new StreetProps(g, e && { ...e, entrances: e.entrances.filter(still) });
    for (const m of props.meshes) scene.add(m);
  };
  void Promise.all([optional<GatesFile>('wallGates'), near]).then(async ([g, n]) => {
    if (n) doors(g, n.entrances);
    if (n) await usable;
    doors(g, await optional<EntrancesFile>('entrances'));
  });
  tiles.onShadowsChanged = () => env.invalidateShadows();
  const fireLayer = new FireLayer(scene, tiles);
  const ladderLayer = new LadderLayer(scene, tiles, agents.sim, (id) => agents.ladderLevel(id));
  const sprayLayer = new SprayLayer(scene, tiles, agents.sim, ladderLayer, fireLayer);
  sprayLayer.mesh.layers.set(AFTER_LAYER);
  falling.push(sprayLayer.mesh);
  const fireCrews = new FireCrews(scene, sprayLayer, ladderLayer);
  const scaffoldLayer = new ScaffoldLayer(scene, tiles);
  const puddleLayer = new PuddleLayer(scene, tiles);
  const worksLayer = new WorksLayer(scene, tiles);
  const crowdLayer = new CrowdLayer(scene, tiles, (id) => agents.sim.query(`course:${id}`));
  const street = new StreetLayer(scene, tiles, dataUrl(g.cityEvents), (x, z, y) => cityProps.footing(x, z, y)); // prettier-ignore
  const fairsLayer = new FairsLayer(scene, streetAt, () => env.invalidateShadows(), dataUrl(g.fairs));
  const people = new People();
  const birdsLayer = new BirdsLayer(scene, streetAt, (x, z) => fairsLayer.taken(x, z, 2.6), people, (x, z) => tiles.pondAt(x, z)); // prettier-ignore
  const animals = new AnimalsLayer(scene, streetAt, people, dataUrl(g.animals), (p) =>
    birdsLayer.addPigeons(p),
  );
  const aviation = new AviationLayer(scene, groundAt);
  const boatsLayer = new BoatsLayer(
    scene,
    (x, y, z) => floodLayer.riseAt(x, y, z),
    dataUrl(g.boats),
    (d) => birdsLayer.setRiver(d),
  );
  const railSignals = new RailSignalsLayer(
    scene,
    () => agents.sim.query('train-ways'),
    groundAt,
    dataUrl(g.railSignals),
  );
  const wild = new Wild(animals, birdsLayer, () => agents.layer?.companions ?? null);
  interaction.setAnimals((ray) => {
    const [a, b] = [wild.pick(ray), zoo.layer?.pickAnimal(ray) ?? null];
    return a && b ? (a.distance < b.distance ? a : b) : (a ?? b);
  });
  interaction.setYards((ray) => zoo.layer?.pickYard(ray) ?? null);
  interaction.setCast((ray) => street.pick(ray));
  interaction.setFolk(fairsLayer.pickFolk);
  const follow = new Follow(
    rig,
    agents.sim,
    roofs,
    groundAt,
    (id) => wild.at(id),
    fairsLayer.folkAt,
    (x, z) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ,
    canvas,
  );
  const filmCam = new FilmCam(
    rig,
    (id) => street.viewOf(id),
    (id) => street.onSet(id),
    canvas,
  );
  interaction.setOnly((x, y) => {
    if (!filmCam.on) return undefined;
    const m = filmCam.near(x, y);
    if (m) return { id: -1, tx: 0, tz: 0, cast: m.id };
    // (who looks on from behind the barriers has a card too)
    const sel = interaction.pickAt(x, y);
    return sel?.person || sel?.folk || sel?.animal ? sel : null;
  });
  const flyover = new Flyover({
    rig,
    roofs,
    ground: groundAt,
    veil: new Veil(canvas),
    time: () => clock.time,
    weather: () => weather.choice,
    setWeather: (c) => (weather.choice = c),
    bare: (on) => {
      for (const m of Object.values(markers)) m.mesh.visible = !on;
      if (on) interaction.select(null);
    },
    soon: (p) => (tiles.soon = p),
    land: landAt(rig, agents, groundAt),
    home: (time) => {
      clock.time = time;
      agents.look = null;
      agents.sim.clock(time, clock.speed);
      updateSun();
      env.invalidateShadows();
      weather.jump(clock.time);
      fairsLayer.jump();
      harvest.jump();
    },
  });
  /** What the light, the leaves, the weather, the markets and the crowds go by: the clock, or the moment a flyover shows. */
  const lookTime = (): number => flyover.look ?? clock.time;
  const powerLayer = new PowerLayer();
  const greens = new Greens(scene, tiles, dataUrl(g.greens));
  const nature = new NatureLayer(scene, tiles);
  const shoreTrees = new ShoreTrees((x, z) => tiles.classAt(x, z));
  const parkPlay = new ParkPlay(scene, {
    open: (x, z, play) =>
      (play === PLAY.skate ? PLAY_PAVED : PLAY_GRASS).has(tiles.classAt(x, z)) && !fairsLayer.taken(x, z, 2),
    heightAt: (x, z) => tiles.heightAt(x, z),
    ready: (x, z) => tiles.lodAt(x, z) === 0,
  });
  const gardens = new Gardens(
    scene,
    tiles,
    index.gardens,
    (f) => dataUrl(f)!,
    () => env.invalidateShadows(),
    (o) => renderer.compileAsync(o, rig.camera, scene),
  );
  const zoo = new ZooGate({ scene, tiles, shadows: () => env.invalidateShadows() }, dataUrl(g.zoo));
  const harvest = new Harvest(scene, groundAt, () => greens.vines);
  const crossings = new CrossingsLayer(scene, tiles, dataUrl(g.crossings ?? g.peds));
  const parkedBikes = new ParkedBikes(scene, streetAt, dataUrl(g.cycling), tier.agentModelDistance);
  const laneArrows = new LaneArrows(scene, tiles, () => agents.sim.query('lane-arrows'));
  const floodLayer = new FloodLayer(scene, tiles, g.flood ? dataUrl(g.flood) : undefined);
  tiles.onTileAdded = (v) => {
    env.invalidateShadows();
    roofs.clear();
    interaction.onTile(v);
    fireLayer.onTile(v);
    for (const cb of tileCbs) cb(v);
  };
  const tileCbs: ((v: TileView) => void)[] = [];

  /** The sun and its light, every frame: a step every half second was visible at dusk. */
  function updateLight(now: number): void {
    const time = lookTime();
    if (time === litTime && !lightDirty) return;
    litTime = time;
    lightDirty = false;
    sun = sunAt(new Date(time));
    env.setSun(sun, time, now / 1000);
    renderer.toneMappingExposure = env.exposure;
  }
  let litTime = NaN;
  let lightDirty = true;

  /** The month and the light (every 30 game seconds, and at once on a change). */
  let month = 1;
  function updateSun(): void {
    const time = lookTime();
    month = new Date(time).getMonth() + 1;
    lightDirty = true;
    updateLight(performance.now());
    lastSunUpdate = time;
  }

  const soundscape = new Soundscape();
  const soundWorld = new SoundWorldView(agents.sim, boatsLayer, birdsLayer, fairsLayer, aviation, new Surroundings(tiles, roofs.at), groundAt); // prettier-ignore
  soundWorld.water = (out) => sprayLayer.sounds(out);
  soundWorld.places = (out) => siteLayer?.places(out);
  void optional<StopsFile>('stops').then((f) => f && (soundWorld.stops = f.posts));
  const river = { hour: 12, month: 1, rain: 0, drops: 0, q: 0, day: 0.5, wind: 0, fog: 0, ice: 0 };
  let raf = 0;
  const loadPace = new LoadPace();
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    const wall = Math.min((now - last) / 1000, 10);
    const dt = Math.min(wall, 0.25);
    frameMs[frameCount++ % FRAME_SAMPLES] = now - last;
    frameSmooth += (Math.min(now - last, 1000) - frameSmooth) * 0.1;
    if (ready && autoRes.frame(now - last)) sharpness();
    last = now;
    clock.tick(dt * 1000);
    flyover.update(dt);
    const time = lookTime();
    if (Math.abs(time - lastSunUpdate) > 30_000 || time < lastSunUpdate) updateSun();
    rig.update(dt);
    if (weather.update(time, dt, wall, rig.camera, canvas.height)) lightDirty = true;
    rig.nearPlane(weather.now.rain + weather.now.snow > 0.01);
    updateLight(now);
    watchFlight(now);
    agents.look = flyover.look;
    agents.update(now, clock.time, clock.speed, simView, rig.camera, canvas.height, groundAt, liftAt);
    follow.update(now, dt);
    filmCam.update(dt);
    agents.keep = follow.on ? [follow.at.x, follow.at.z] : null;
    fireLayer.update(now, dt, agents.sim.events, agents.sim.eventsRev);
    ladderLayer.update(dt, agents.sim.events, agents.sim.eventsRev);
    // what people and crews do goes as fast as the agents (user 2026-12-22: a rally gathers faster at 4×)
    const pace = clock.speed > 0 ? dt * agentRate(clock.speed) : 0;
    sprayLayer.update(now, dt, pace, agents.sim.events, agents.sim.eventsRev);
    fireCrews.update(now);
    scaffoldLayer.update(dt, agents.sim.events, agents.sim.eventsRev);
    floodLayer.update(
      now,
      dt,
      agents.sim.events,
      agents.sim.eventsRev,
      clock.time,
      rig.controls.target.x,
      rig.controls.target.z,
      agents.sim,
    );
    puddleLayer.update(dt, agents.sim.events, agents.sim.eventsRev);
    powerLayer.update(dt, agents.sim.events, agents.sim.eventsRev);
    worksLayer.update(pace, agents.sim.events, agents.sim.eventsRev);
    river.hour = pragueParts(time).hours;
    river.month = month;
    DRESSED.warm = warmthOf(month);
    river.rain = weather.now.rain + 2 * weather.now.snow;
    river.drops = weather.now.rain;
    if (agents.layer) {
      agents.layer.brushes.wet = weather.now.rain;
      agents.layer.brushes.still = weather.reducedMotion;
      agents.layer.softTop.open = roofOpen(month, river.hour, river.rain, weather.now.temp);
    }
    river.q = floodLayer.discharge;
    boatsLayer.update(dt, pace, clock.time, river, rig.camera);
    railSignals.update(dt, rig.camera);
    river.day = dayShare(time);
    river.wind = weather.now.wind;
    people.look(agents.sim, rig.camera);
    setPonds(weather.now.temp, river.wind, weather.now.cloud, river.day);
    river.ice = uPond.value.x;
    shoreTrees.update(rig.camera.position.x, rig.camera.position.z, dt);
    birdsLayer.update(dt, pace, river, rig.camera);
    parkPlay.update(pace, dt, { day: river.day, temp: weather.now.temp, rain: river.rain, wind: river.wind }, rig.camera); // prettier-ignore
    gardens.live(pace, dt, { day: river.day, temp: weather.now.temp, rain: river.rain, wind: river.wind }, clock.time / 3_600_000, rig.camera); // prettier-ignore
    animals.update(dt, pace, river, rig.camera);
    // (the local date: its midnight, rounded to a day)
    const today = Math.round((clock.time - clock.hours * 3_600_000) / 86_400_000);
    aviation.update(pace, river.hour, today, 1 - Math.min(1, 1.4 * weather.now.fog));
    fairsLayer.update(dt, pace, time, rig.camera, canvas.height, flyover.look !== null);
    soundWorld.hear(rig.camera, weather.now, river, dt, clock.time, clock.speed, soundscape);
    crowdLayer.update(pace, agents.sim.events, agents.sim.eventsRev, rig.camera);
    street.update(pace, agents.sim.events, agents.sim.eventsRev, rig.camera);
    crossings.update(rig.camera.position);
    props?.update(rig.camera.position);
    siteLayer?.update(dt, pace);
    landmarks?.update(rig.camera, canvas.height, pace);
    greens.update(rig.camera, month === 12 || month < 3);
    if (ready) gardens.update(rig.camera, now); // (they grow in once the city can be used: a first visit stays under 10 MB)
    nature.update(rig.camera, { temp: weather.now.temp, rain: river.rain, day: river.day, wind: river.wind });
    zoo.update({ dt, pace, time, hour: river.hour, month, day: river.day, rain: river.rain, temp: weather.now.temp, camera: rig.camera, height: canvas.height }); // prettier-ignore
    uTreeEye.value.copy(rig.camera.position);
    harvest.update(dt, pace, time, fairsLayer.fairs, rig.camera.position, flyover.look !== null);
    laneArrows.update(rig.camera.position);
    parkedBikes.update(rig.camera, month, dt);
    tiles.update(rig.camera, rig.controls.target, now);
    portalMask?.update(rig.controls.target.x, rig.controls.target.z);
    updateCuts(rig.camera.position);
    cityProps.update(rig.camera.position);
    tiles.tick(now);
    env.follow(rig.controls.target);
    trafficLens.update(interaction.lens() === 'traffic', river.hour, now);
    river.fog = weather.now.fog;
    personWay.update(interaction.selected(), now, dt, rig.camera);
    areaLens.update(LENSES[interaction.lens()].area ?? null, dt);
    const { x: atX, z: atZ } = rig.controls.target;
    fieldLens.update(LENSES[interaction.lens()].field ?? null, dt, river, atX, atZ);
    pathLens.update(interaction.lens() === 'paths', now, rig.controls.target.x, rig.controls.target.z);
    markers.pin.update(now, rig.camera);
    markers.panel.update(now, rig.camera);
    editorNow?.frame(now, rig.controls.target.x, rig.controls.target.z);
    renderer.info.reset();
    for (const b of street.bangs) soundscape.bang(b.what, b.x, b.y, b.z, b.loud);
    street.bangs.length = 0;
    const still = shaken(rig.camera, street.jolt, now);
    // (until the city can be used, a slow computer loads more than it draws)
    const draws = ready || loadPace.draws(now);
    if (!draws) {
      // the picture before stays
    } else if (env.effects.steady) steady.render(scene, rig.camera);
    else {
      AIR[AIR_ROW.range * 4 + 3] = 0;
      rig.camera.layers.enable(AFTER_LAYER);
      renderer.render(scene, rig.camera);
    }
    still?.();
    if (draws && env.bloom > 0.01) bloom.render(env.bloom);
    flyover.drawn();
    if (!ready && tiles.idle) {
      ready = true;
      cityUsable();
      if (agents.sim.region) agents.sim.region.usable = true;
      tiles.refine();
      document.documentElement.dataset.ready = '1';
    }
    for (const cb of frameCbs) cb();
  };
  raf = requestAnimationFrame(loop);

  function percentile(p: number): number {
    const n = Math.min(frameCount, FRAME_SAMPLES);
    if (!n) return 0;
    const a = Array.from(frameMs.subarray(0, n)).sort((x, y) => x - y);
    return a[Math.min(n - 1, Math.floor(p * n))]!;
  }

  function viewFootprint(): [number, number][] {
    return footprintOf(rig.camera, rig.controls.target.y);
  }
  // the LOD window's view: the footprint over the terrain's heights, and where the camera is heading
  const predictor = new ViewPredictor(groundAt);
  const simView = (now: number) => predictor.get(rig.camera, rig.controls.target, now, frameSmooth);
  const watchFlight = flightWatch(rig, agents, groundAt);

  return {
    viewFootprint,
    target: () => ({ x: rig.controls.target.x, z: rig.controls.target.z }),
    edits,
    projects,
    editor,
    paintings,
    moveTarget: (x, z) => {
      const t = rig.controls.target;
      const dx = x - t.x;
      const dz = z - t.z;
      t.x += dx;
      t.z += dz;
      rig.camera.position.x += dx;
      rig.camera.position.z += dz;
      scheduleUrl();
    },
    clock,
    tiles,
    rig,
    renderer,
    scene,
    sun: () => sun,
    setSpeed: (sp) => {
      clock.speed = sp;
      agents.sim.clock(clock.time, sp, true);
    },
    setTimeOfDay: (h) => {
      clock.setTimeOfDay(h);
      agents.sim.clock(clock.time, clock.speed);
      updateSun();
    },
    skipTime: (h) => {
      clock.time += h * 3_600_000;
      agents.sim.clock(clock.time, clock.speed);
      updateSun();
      env.invalidateShadows();
    },
    setSeason: (se) => {
      clock.setSeason(se);
      agents.sim.clock(clock.time, clock.speed);
      updateSun();
      env.invalidateShadows();
    },
    setTime: (epochMs) => {
      clock.time = epochMs;
      agents.sim.clock(clock.time, clock.speed);
      updateSun();
      env.invalidateShadows();
    },
    effects: env.effects,
    setEffect: (name, on) => {
      env.effects[name] = on;
      lightDirty = true;
    },
    light: () => env.light,
    weather: weather.now,
    setWeather: (c) => {
      weather.choice = c;
    },
    fairs: () => fairsLayer.fairs,
    streetEvents: () => street.all(),
    streetStats: () => street.debug(),
    lettering: () => written(),
    fairStats: () => ({ ...fairsLayer.stats(), ...harvest.stats() }),
    folk: () => fairsLayer.folk(),
    siteStats: () => siteLayer?.stats() ?? { sites: 0, busy: 0, jibs: 0 },
    boatStats: () => boatsLayer.stats(),
    railStats: () => railSignals.stats(),
    fieldHere: () => fieldLens.read(rig.controls.target.x, rig.controls.target.z),
    sound: soundscape,
    aviation,
    animals,
    birdStats: () => birdsLayer.stats(),
    playStats: () => parkPlay.stats(),
    zooStats: () => ({ ...zoo.stats(), idle: zoo.idle }),
    gardensReady: () => gardens.ready,
    zooAnimal: (id) => zoo.layer?.wild.biggest(id) ?? null,
    zooAt: (id) => zoo.layer?.at(id) ?? null,
    state: () => rig.state(),
    look: (x, z, d, h, p, animate = true) => rig.look(x, z, d, h, p, animate),
    filmView: (id, animate = true) => {
      filmCam.start(id, animate);
    },
    closeUp: (x, z, up, ax, az, aup) => {
      const g = (qx: number, qz: number): number => tiles.streetAt(qx, qz) || 0;
      rig.close([x, g(x, z) + up, z], [ax, g(ax, az) + aup, az], false);
    },
    heights: (x, z) => [tiles.streetAt(x, z), standHeight(scene, x, z, tiles.heightAt(x, z))],
    filmCast: (id) => street.castOf(id),
    contacts: () => street.contacts(),
    eye: (x, z, eyeH, h, p, base) =>
      rig.eye(x, z, eyeH, h, p, base ?? standHeight(scene, x, z, tiles.heightAt(x, z))),
    setAutoResolution: (on) => {
      autoRes.set(on);
      sharpness();
    },
    resolution: () => autoRes.share,
    setReducedMotion: (on) => {
      rig.setReducedMotion(on);
      follow.reducedMotion = on;
      filmCam.reducedMotion = on;
      flyover.reducedMotion = on;
      weather.reducedMotion = on;
      if (siteLayer) siteLayer.still = on;
    },
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      frameMsP50: percentile(0.5),
      frameMsP95: percentile(0.95),
      shadowRenders: env.shadowRenders,
      tiles: tiles.stats(),
    }),
    isReady: () => ready,
    onFrame: (cb) => frameCbs.push(cb),
    onTile: (cb) => tileCbs.push(cb),
    interaction,
    agents,
    follow,
    filmCam,
    flyover,
    animalAt: wild.at,
    folkAt: fairsLayer.folkAt,
    roofs,
    markers,
    dispose() {
      editorNow?.dispose();
      paintings.dispose();
      agents.dispose();
      fireLayer.dispose();
      sprayLayer.dispose();
      ladderLayer.dispose();
      fireCrews.dispose();
      scaffoldLayer.dispose();
      floodLayer.dispose();
      puddleLayer.dispose();
      worksLayer.dispose();
      siteLayer?.dispose();
      crowdLayer.dispose();
      street.dispose();
      fairsLayer.dispose();
      boatsLayer.dispose();
      railSignals.dispose();
      birdsLayer.dispose();
      animals.dispose();
      aviation.dispose();
      soundscape.dispose();
      fieldLens.dispose();
      areaLens.dispose();
      personWay.dispose();
      powerLayer.dispose();
      crossings.dispose();
      greens.dispose();
      zoo.dispose();
      gardens.dispose();
      nature.dispose();
      shoreTrees.dispose();
      parkPlay.dispose();
      harvest.dispose();
      laneArrows.dispose();
      parkedBikes.dispose();
      disposed = true;
      landmarks?.dispose();
      props?.dispose();
      garages?.dispose();
      cityProps.dispose();
      markers.pin.dispose();
      markers.panel.dispose();
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      follow.dispose();
      filmCam.dispose();
      rig.dispose();
      interaction.dispose();
      pool.dispose();
      for (const v of tiles.views()) v.dispose();
      bloom.dispose();
      steady.dispose();
      weather.dispose();
      trafficLens.dispose();
      pathLens.dispose();
      renderer.dispose();
    },
  };
}
