// What the UI, the tests and the tools can do with the running app (app.ts makes it).
import type { ZooCardNow } from './zoo/card';
import type { FolkNow } from './fairs/visitors';
import type { Written } from './lettering';
import type { StreetLayer } from './street/layer';
import type { AnimalsLayer } from './animals/layer';
import type { AviationLayer } from './aviation/layer';
import type { Soundscape } from '../audio/soundscape';
import type { FieldReading } from './field-lens';
import type * as THREE from 'three';
import type { GameClock, Speed } from '../core/clock';
import type { SunState } from '../core/sun';
import type { Fair } from '../core/fairs';
import type { StreetEventDef } from '../core/street-events';
import type { Season } from '../core/season';
import type { CamState } from '../core/url-state';
import type { Effects } from './sky';
import type { EffectName } from './light-config';
import type { LightState } from './light-state';
import type { CameraRig } from './camera';
import type { Agents } from './agents';
import type { AnimalNow } from '../core/animal-profiles';
import type { Flyover } from './follow/flyover';
import type { FilmCam } from './follow/film-cam';
import type { Follow } from './follow/follow';
import type { RoofField } from './follow/roof-field';
import type { Interaction } from './interaction';
import type { MarkerLayer } from './content/markers';
import type { MarkerShape } from './content/marker-shapes';
import type { TileManager, TileStats } from './tiles/tile-manager';
import type { WeatherNow } from '../core/weather';
import type { WeatherChoice } from '../core/weather-climate';
import type { TileView } from './tiles/tile-view';
import type { EditStore } from '../edits/store';
import type { ProjectStore } from '../projects/store';
import type { PaintingLayer } from './art/paintings';
import type { EditorController } from './editor/controller';

export interface FrameStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  frameMsP50: number;
  frameMsP95: number;
  shadowRenders: number;
  tiles: TileStats;
}

export interface AppHandle {
  readonly clock: GameClock;
  readonly tiles: TileManager;
  readonly rig: CameraRig;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  sun(): SunState;
  setSpeed(s: Speed): void;
  setTimeOfDay(hours: number): void;
  /** Moves the game clock ahead by this many hours (a flood's course goes with it). */
  skipTime(hours: number): void;
  /** Move the date to a representative day of the season (sun and trees follow). */
  setSeason(s: Season): void;
  /** Set the game clock (epoch ms); light, trees and simulation follow. */
  setTime(epochMs: number): void;
  /** Light effects that cost frame time, and their switch. */
  readonly effects: Readonly<Effects>;
  setEffect(name: EffectName, on: boolean): void;
  /** The light of this moment (debug panel). */
  light(): Readonly<LightState>;
  /** The weather right now, and the choice of another ('auto': the date's own). */
  readonly weather: Readonly<WeatherNow>;
  setWeather(c: WeatherChoice): void;
  /** Markets and festivals of the year (empty until loaded). */
  fairs(): readonly Fair[];
  /** Protests, marches, parades, gatherings and film sets there can be (empty until loaded), and those on now. */
  streetEvents(): readonly StreetEventDef[];
  streetStats(): ReturnType<StreetLayer['debug']>;
  /** Every text written on a sign so far, and how much of its field it takes. */
  lettering(): Written[];
  /** What of them is drawn now (tests). */
  fairStats(): Record<string, number>;
  /** The people at the markets: x, z, how far faded in, what they do (checks). */
  folk(): number[][];
  /** Boats under way by fleet (tests). */
  boatStats(): Record<string, number>;
  /** Railway signals drawn, at green, and trains past them (tests). */
  railStats(): Record<string, number>;
  /** Aircraft, and the air ambulance to call. */
  readonly aviation: AviationLayer;
  readonly animals: AnimalsLayer;
  /** What is heard (tests). */
  readonly sound: Soundscape;
  /** Air and noise at the view centre while that lens is open (null: not worked out yet). */
  fieldHere(): FieldReading | null;
  /** Birds there by kind, and those drawn (tests). */
  birdStats(): Record<string, number>;
  /** People and dogs at leisure on the lawns drawn now. */
  playStats(): { people: number; dogs: number };
  /** Prague Zoo (render/zoo); empty until the camera comes near. */
  zooStats(): Record<string, unknown>;
  /** Every garden near the camera is loaded and laid. */
  gardensReady(): boolean;
  /** What the card of an animal or an enclosure of the zoo says now: "zoo:<enclosure>[:<animal>]". */
  zooAt(id: string): ZooCardNow | null;
  /** The largest animal that is out in an enclosure of the zoo. */
  zooAnimal(
    id: string,
  ): { x: number; y: number; z: number; size: number; heading: number; species: string } | null;
  state(): CamState;
  look(x: number, z: number, distance: number, heading: number, pitch: number, animate?: boolean): void;
  /** The view from beside the camera of a film set. */
  filmView(id: string, animate?: boolean): void;
  /** Dev: the eye at (x, z), `up` m over the ground there, looks at another point (tools/film-frames.mjs). */
  closeUp(x: number, z: number, up: number, atX: number, atZ: number, atUp: number): void;
  /** Dev: the ground at (x, z) as known and as drawn (m). */
  heights(x: number, z: number): [number, number];
  /** Dev: the people of a film set that is on, the actors first in their order. */
  filmCast(id: string): { x: number; y: number; z: number }[];
  /** Dev and tests: what on the film sets does not touch what it stands on, by set. */
  contacts(): ReturnType<StreetLayer['contacts']>;
  /**
   * Dev street view: the eye `eyeH` m above the drawn surface at (x, z), or above `base` (m) when given
   * (tests/e2e/tools/street.mjs; tests/visual/hotspots.mjs looks into tunnel mouths from their level).
   */
  eye(x: number, z: number, eyeH: number, heading: number, pitch: number, base?: number): void;
  setReducedMotion(on: boolean): void;
  /** May the picture become a little coarser while the frame rate is low? */
  setAutoResolution(on: boolean): void;
  /** Share of the full resolution now (1: all of it). */
  resolution(): number;
  stats(): FrameStats;
  isReady(): boolean;
  onFrame(cb: () => void): void;
  onTile(cb: (v: TileView) => void): void;
  readonly interaction: Interaction;
  /** Simulation worker client and the agents on screen. */
  readonly agents: Agents;
  /** Goes with a person, a vehicle or an animal. */
  readonly follow: Follow;
  /** The view from beside the camera of a film set. */
  readonly filmCam: FilmCam;
  /** Flights over the city for their own sake. */
  readonly flyover: Flyover;
  /** Where an animal is and what it does (null: not there now). */
  animalAt(id: string): AnimalNow | null;
  /** Where somebody at a market is and what they do (null: not there now). */
  folkAt(id: string): FolkNow | null;
  /** How high things stand (checks of the camera's ways). */
  readonly roofs: RoofField;
  /** Markers of curated places without a building: pins (curiosities), boards (street art). */
  readonly markers: Record<MarkerShape, MarkerLayer>;
  /** Ground footprint of the view (4 corners, scene x/z), for the minimap. */
  viewFootprint(): [number, number][];
  target(): { x: number; z: number };
  /** Move the view target to (x, z) keeping distance and orientation. */
  moveTarget(x: number, z: number): void;
  /** World edits (published, or the editor's draft with ?edit): applied to every tile meshed. */
  readonly edits: Promise<EditStore>;
  /** Building sites drawn, those in their time-lapse, and crane jibs. */
  siteStats(): { sites: number; busy: number; jibs: number };
  /** The construction projects: which are finished, finish and undo (projects/store.ts). */
  readonly projects: Promise<ProjectStore>;
  /** The world editor (with ?edit only), once the edits are loaded. */
  readonly editor: Promise<EditorController | null>;
  /** Paintings hung with the editor (published or draft). */
  readonly paintings: PaintingLayer;
  dispose(): void;
}
