// The sound of the city: looks ten times a second at what is round the camera (emitters.ts), sets the mix (mix.ts),
// rings the bells by the game's clock (core/bells.ts, ringing.ts) and keeps the subtitles. player.ts plays it.
import { signal } from '@preact/signals';
import { ringsBetween, type Ring } from '../core/bells';
import { Rng } from '../core/rng';
import type { I18nKey } from '../i18n';
import { kindOf, oneOf } from './bird-calls';
import { Emitters, heardAt, HUSH } from './emitters';
import { duck, echo, groupOf, lift, snowOf, type Group } from './mix';
import { Player } from './player';
import { Ringing } from './ringing';
import type { AnySound, Ear, SoundWorld } from './scene';
import type { SoundName } from './synth';

const LOOK_S = 0.1;
/** Subtitles name what is at least this loud, for this long after it (s). */
const SAY = 0.045;
const STAY_S = 3;

export interface Caption {
  /** What it is: a sound (i18n `sound.*`) or a proper name. */
  key: I18nKey | null;
  name: { cs: string; en: string } | null;
  heard: number;
}
export interface SoundSettings {
  volume: number;
  muted: boolean;
  subtitles: boolean;
  /** Levels of nature, weather and people, and of the traffic (0–1). */
  ambience: number;
  traffic: number;
  /** The soft murmur of people at markets and in crowds. */
  murmur: boolean;
}
const FIRST: SoundSettings = { volume: 0.6, muted: false, subtitles: false, ambience: 1, traffic: 1, murmur: true }; // prettier-ignore

function saved(): SoundSettings {
  if (typeof localStorage === 'undefined') return FIRST;
  try {
    const s = JSON.parse(localStorage.getItem('sound') ?? '{}') as Partial<SoundSettings>;
    const level = (k: 'volume' | 'ambience' | 'traffic'): number => {
      const v = Number(s[k] ?? FIRST[k]);
      return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : FIRST[k];
    };
    return { volume: level('volume'), ambience: level('ambience'), traffic: level('traffic'), muted: s.muted ?? false, subtitles: s.subtitles ?? false, murmur: s.murmur ?? true }; // prettier-ignore
  } catch {
    return FIRST;
  }
}
export const soundSettings = signal<SoundSettings>(saved());
export function setSound(s: Partial<SoundSettings>): void {
  soundSettings.value = { ...soundSettings.value, ...s };
  localStorage.setItem('sound', JSON.stringify(soundSettings.value));
}
/** What is heard now, for the subtitles (kept up only while they are on). */
export const captions = signal<readonly Caption[]>([]);

const CAPTION: Partial<Record<AnySound, I18nKey>> = {
  tram: 'sound.tram', train: 'sound.train', car: 'sound.car', heavy: 'sound.heavy', siren: 'sound.siren',
  weir: 'sound.weir', river: 'sound.river', rain: 'sound.rain', drizzle: 'sound.rain',
  wind: 'sound.wind', fire: 'sound.fire', waterjet: 'sound.waterjet', works: 'sound.works', motor: 'sound.boat', paddle: 'sound.steamer',
  rotor: 'sound.helicopter', jet: 'sound.jet', jetfan: 'sound.jet', guitar: 'sound.busker', musicbox: 'sound.market', jingle: 'sound.market', bigriver: 'sound.river', closet3: 'sound.closing', close15: 'sound.closing', closetrain: 'sound.closing', stage: 'sound.stage',
  trambell: 'sound.trambell', trambell15: 'sound.trambell', trambell52: 'sound.trambell', thunder: 'sound.thunder', shot: 'sound.shot', boom: 'sound.boom', crash: 'sound.crash', gull: 'sound.gull', duck: 'sound.duck',
  pigeon: 'sound.pigeon', rook: 'sound.rook', jackdaw: 'sound.jackdaw', swift: 'sound.swift', steamhorn: 'sound.steamer',
  car2: 'sound.car', car3: 'sound.car', carwet: 'sound.carwet', city: 'sound.city', squeal: 'sound.squeal', whine: 'sound.tram',
  brush: 'sound.brush', airbrake: 'sound.airbrake', doors: 'sound.doors', traminside: 'sound.traminside', site: 'sound.site',
  sirenwail: 'sound.siren', sirenphaser: 'sound.siren', sirenhilo: 'sound.siren', sirenfire: 'sound.siren',
  storm: 'sound.storm', leaves: 'sound.leaves', snowstep: 'sound.snowstep', market: 'sound.crowd', crowd: 'sound.crowd', beergarden: 'sound.crowd',
  spring: 'sound.birds', sparrows: 'sound.sparrows', crickets: 'sound.crickets', blackbird: 'sound.blackbird', tit: 'sound.tit',
  nightingale: 'sound.nightingale', reedwarbler: 'sound.reedwarbler', wings: 'sound.wings', horn: 'sound.horn',
}; // prettier-ignore
/** The subtitle of a sound (the takes `gull2`, `trambell15` … have that of their kind). */
export const captionOf = (name: AnySound): I18nKey | null =>
  CAPTION[name] ?? CAPTION[kindOf(name) as SoundName] ?? null;
/** Softer beds than SAY are named too: they are all there is in a quiet place. */
const SAY_BED = 0.02;

export class Soundscape {
  readonly player = new Player();
  readonly emitters = new Emitters();
  private readonly rng = new Rng(77);
  private readonly rings: Ring[] = [];
  private readonly towers = new Ringing(this.player);
  private readonly levels: Record<Group, number> = { ambience: 1, traffic: 1, people: 1, nature: 1, bells: 1, events: 1 }; // prettier-ignore
  /** How loud the loudest event is at the ear, falling off slowly. */
  private loud = 0;
  private readonly said = new Map<string, Caption & { left: number }>();
  private t = 0;
  private lastTime = NaN;
  private flash = 0;
  private readonly wake = (): void => {
    if (!soundSettings.value.muted) this.player.start();
  };

  constructor() {
    if (typeof window === 'undefined') return;
    for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, this.wake);
  }

  /** Each frame. `world` is asked only when it is time to look. */
  update(
    dt: number,
    time: number,
    speed: number,
    ear: Ear,
    dir: readonly [number, number, number],
    thunder: number,
    world: () => SoundWorld,
  ): void {
    // prettier-ignore
    this.ear = ear;
    this.t += dt;
    if (this.t < LOOK_S) return;
    const step = this.t;
    this.t = 0;
    const s = soundSettings.value;
    const quiet = s.muted || document.hidden || speed === 0;
    this.player.setLevel(quiet ? 0 : s.volume ** 1.6);
    const from = this.lastTime;
    this.lastTime = time;
    if (quiet || (!this.player.running && !s.subtitles)) {
      if (captions.value.length) captions.value = [];
      this.said.clear();
      if (speed !== 0) this.towers.clear();
      this.player.follow([]);
      return;
    }
    const w = world();
    w.murmur = s.murmur;
    this.player.listen(ear.x, ear.y, ear.z, dir[0], dir[1], dir[2]);
    const list = this.emitters.look(w, ear, step * speed);
    this.loud *= Math.exp(-step / 1.2);
    for (const e of list) if (groupOf(e.sound) === 'events') this.loud = Math.max(this.loud, e.heard);
    this.setMix(w, ear, s);
    this.player.follow(list);
    for (const e of list) this.named(e.sound, e.heard, 0.4, e.round);
    for (const o of this.emitters.shots)
      this.at(o.sound, o.x, o.y, o.z, o.gain * lift(o.sound, ear.over), o.near, ear, 0, o.rate);
    ringsBetween(from, time, this.rings);
    for (const r of this.rings) this.ring(r, w, ear);
    this.towers.update(step);
    this.storm(thunder, step, ear);
    this.caption(step, s.subtitles);
  }

  /** What a film set or a chase lets off, at once: it is not to come late. */
  bang(what: 'shot' | 'boom' | 'crash', x: number, y: number, z: number, loud: number): void {
    if (!this.player.running && !soundSettings.value.subtitles) return;
    const [gain, near] = what === 'boom' ? [1, 34] : what === 'crash' ? [0.7, 16] : [0.5, 15];
    // (as far as light and sound are apart)
    const far = Math.hypot(x - this.ear.x, y - this.ear.y, z - this.ear.z);
    this.at(what, x, y, z, gain * loud, near, this.ear, Math.min(1.5, far / 340));
  }
  private ear: Ear = { x: 0, y: 0, z: 0, over: 0 };

  /** The user's levels, the rest a little lower under a loud event, the echo of the street. */
  private setMix(w: SoundWorld, ear: Ear, s: SoundSettings): void {
    const L = this.levels;
    const under = duck(this.loud);
    L.ambience = L.nature = L.people = s.ambience ** 1.4 * under;
    L.traffic = s.traffic ** 1.4 * under;
    const snow = snowOf(w.snow);
    this.player.mix(L, echo(w.walls, ear.over, snow), snow);
  }

  private at(
    name: AnySound,
    x: number,
    y: number,
    z: number,
    gain: number,
    near: number,
    ear: Ear,
    after = 0,
    rate = 1,
  ): void {
    const heard = heardAt({ x, y, z, gain, near }, ear);
    if (heard < HUSH) return;
    if (groupOf(name) === 'events') this.loud = Math.max(this.loud, heard);
    if (!this.player.play(name, x, y, z, gain, near, after, undefined, rate) && this.player.running) return;
    this.named(name, heard, STAY_S);
  }

  /** The bolt is a few hundred metres to some kilometres away: thunder follows the flash, the farther the duller. */
  private storm(thunder: number, dt: number, ear: Ear): void {
    if (thunder < 0.3) return;
    this.flash -= dt;
    if (this.flash > 0) return;
    this.flash = this.rng.range(8, 26);
    const a = this.rng.range(0, 6.28);
    const far = this.rng.next();
    const d = 90 + 700 * far;
    const name = oneOf('thunder' as const, this.rng.next());
    const gain = 0.75 - 0.4 * far;
    if (!this.player.play(name, ear.x + d * Math.cos(a), ear.y + 0.6 * d, ear.z + d * Math.sin(a), gain, 1.1 * d, 0.3 + 3 * far, undefined, this.rng.range(0.9, 1.05)) && this.player.running) return; // prettier-ignore
    this.loud = Math.max(this.loud, 0.6 * gain);
    this.say('thunder', 'sound.thunder', null, gain, STAY_S + 3 * far);
  }

  private ring(r: Ring, w: SoundWorld, ear: Ear): void {
    const { who } = r;
    const d = Math.hypot(who.x - ear.x, who.z - ear.z);
    if (d > who.reach * 1.6) return;
    const g = w.ground(who.x, who.z);
    this.towers.begin(r, (Number.isNaN(g) ? ear.y - ear.over : g) + who.up);
    this.say(who.id, null, who.name, 0.5, r.s);
  }

  /** The subtitle of a sound; several that share one (drizzle and rain) stand there once. */
  private named(sound: AnySound, heard: number, stay: number, bed = false): void {
    const key = captionOf(sound);
    if (key && !(this.player.running && this.player.missing(sound))) this.say(key, key, null, bed ? heard * (SAY / SAY_BED) : heard, stay); // prettier-ignore
  }

  private say(id: string, key: I18nKey | null, name: Caption['name'], heard: number, stay: number): void {
    if ((!key && !name) || heard < SAY) return;
    const c = this.said.get(id);
    if (!c) this.said.set(id, { key, name, heard, left: stay });
    else {
      c.heard = heard;
      c.left = Math.max(c.left, stay);
    }
  }

  private caption(dt: number, on: boolean): void {
    for (const [id, c] of this.said) if ((c.left -= dt) <= 0) this.said.delete(id);
    if (!on) {
      if (captions.value.length) captions.value = [];
      return;
    }
    const now = [...this.said.values()].sort((a, b) => b.heard - a.heard).slice(0, 5);
    const same = now.length === captions.value.length && now.every((c, i) => c.key === captions.value[i]!.key && c.name === captions.value[i]!.name); // prettier-ignore
    if (!same) captions.value = now.map(({ key, name, heard }) => ({ key, name, heard }));
  }

  dispose(): void {
    for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, this.wake);
    this.player.dispose();
  }
}
