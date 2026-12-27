// The sound of the city: looks ten times a second at what is round the camera (emitters.ts), rings the bells by
// the game's clock (core/bells.ts), lets birds call and trams ring, and keeps the subtitles. player.ts plays it.
import { signal } from '@preact/signals';
import { ringsBetween, type Ring } from '../core/bells';
import { Rng } from '../core/rng';
import type { I18nKey } from '../i18n';
import { kindOf, oneOf } from './bird-calls';
import { birdCall, Emitters, heardAt, type Ear, type Emitter, type SoundWorld } from './emitters';
import { Player } from './player';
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
}

function saved(): SoundSettings {
  try {
    const s = JSON.parse(localStorage.getItem('sound') ?? '{}') as Partial<SoundSettings>;
    return { volume: Math.min(1, Math.max(0, s.volume ?? 0.6)), muted: s.muted ?? false, subtitles: s.subtitles ?? false }; // prettier-ignore
  } catch {
    return { volume: 0.6, muted: false, subtitles: false };
  }
}
export const soundSettings = signal<SoundSettings>(
  typeof localStorage === 'undefined' ? { volume: 0.6, muted: false, subtitles: false } : saved(),
);
export function setSound(s: Partial<SoundSettings>): void {
  soundSettings.value = { ...soundSettings.value, ...s };
  localStorage.setItem('sound', JSON.stringify(soundSettings.value));
}
/** What is heard now, for the subtitles (kept up only while they are on). */
export const captions = signal<readonly Caption[]>([]);

const CAPTION: Partial<Record<SoundName, I18nKey>> = {
  tram: 'sound.tram', train: 'sound.train', car: 'sound.car', heavy: 'sound.heavy', siren: 'sound.siren',
  weir: 'sound.weir', river: 'sound.river', rain: 'sound.rain', drizzle: 'sound.rain',
  wind: 'sound.wind', fire: 'sound.fire', works: 'sound.works', motor: 'sound.boat', paddle: 'sound.steamer',
  rotor: 'sound.helicopter', jet: 'sound.jet', guitar: 'sound.busker', musicbox: 'sound.market', stage: 'sound.stage',
  trambell: 'sound.trambell', trambell15: 'sound.trambell', trambell52: 'sound.trambell', thunder: 'sound.thunder', shot: 'sound.shot', boom: 'sound.boom', crash: 'sound.crash', gull: 'sound.gull', duck: 'sound.duck',
  pigeon: 'sound.pigeon', rook: 'sound.rook', jackdaw: 'sound.jackdaw', swift: 'sound.swift', steamhorn: 'sound.steamer',
}; // prettier-ignore

export class Soundscape {
  readonly player = new Player();
  readonly emitters = new Emitters();
  private readonly rng = new Rng(77);
  private readonly rings: Ring[] = [];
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
      this.player.follow([]);
      return;
    }
    const w = world();
    this.player.listen(ear.x, ear.y, ear.z, dir[0], dir[1], dir[2]);
    const list = this.emitters.look(w, ear, step * speed);
    this.player.follow(list);
    for (const e of list) this.say(e.sound, CAPTION[e.sound] ?? null, null, e.heard, 0.4);
    ringsBetween(from, time, this.rings);
    for (const r of this.rings) this.ring(r, w, ear);
    this.calls(w, ear, step, list);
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

  private at(
    name: SoundName,
    x: number,
    y: number,
    z: number,
    gain: number,
    near: number,
    ear: Ear,
    after = 0,
    rate = 1,
  ): void {
    const e = { key: name, sound: name, x, y, z, gain, near, rate: 1, heard: 0 };
    const heard = heardAt(e, ear);
    if (heard < 0.012) return;
    this.player.play(name, x, y, z, gain, near, after, undefined, rate);
    this.say(kindOf(name), CAPTION[kindOf(name) as SoundName] ?? null, null, heard, STAY_S);
  }

  /** Flocks call, a tram that sets off or has people before it rings, a steamer blows. */
  private calls(w: SoundWorld, ear: Ear, dt: number, list: readonly Emitter[]): void {
    for (const F of w.flocks) {
      const c = birdCall(F.f.species);
      if (!c || !F.placed || !w.day) continue;
      const d = Math.hypot(F.x - ear.x, F.z - ear.z);
      if (d > 260) continue;
      let n = 0;
      for (const u of F.up) if (u > 0.5) n++;
      if (n === 0 || this.rng.next() > (dt * Math.min(3, n / 10)) / c[2]) continue;
      const i = this.rng.int(0, n);
      const o = { x: 0, y: 0, z: 0, h: 0, open: 0, beat: 0, bank: 0 };
      if (F.pose(i, o))
        this.at(oneOf(c[0], this.rng.next()), o.x, o.y, o.z, c[1] * this.rng.range(0.5, 1), 6, ear, 0, this.rng.range(0.93, 1.08)); // prettier-ignore
    }
    for (const e of list) {
      if (e.bell && e.gain > 0.1 && this.rng.next() < dt / 25) this.at(e.bell, e.x, e.y, e.z, 0.4, 9, ear); // prettier-ignore
      if (e.sound === 'paddle' && this.rng.next() < dt / 90)
        this.at('steamhorn', e.x, e.y + 5, e.z, 0.7, 25, ear);
    }
  }

  /** The bolt is a kilometre or more away: thunder follows the flash. */
  private storm(thunder: number, dt: number, ear: Ear): void {
    if (thunder < 0.3) return;
    this.flash -= dt;
    if (this.flash > 0) return;
    this.flash = this.rng.range(7, 24);
    const a = this.rng.range(0, 6.28);
    this.player.play('thunder', ear.x + 60 * Math.cos(a), ear.y + 60, ear.z + 60 * Math.sin(a), this.rng.range(0.3, 0.8), 80); // prettier-ignore
    this.say('thunder', 'sound.thunder', null, 0.5, STAY_S);
  }

  private ring(r: Ring, w: SoundWorld, ear: Ear): void {
    const { who } = r;
    const d = Math.hypot(who.x - ear.x, who.z - ear.z);
    if (d > who.reach * 1.6) return;
    const g = w.ground(who.x, who.z);
    const y = (Number.isNaN(g) ? ear.y - ear.over : g) + who.up;
    const near = who.reach / 12;
    const P = this.player;
    const one = (hz: number, after: number, gain = 0.6): void => {
      const name = `bell${hz}`;
      const go = (): boolean => P.play(name, who.x, y, who.z, gain, near, after, hz);
      if (!go()) window.setTimeout(go, 700); // still being made
    };
    if (who.kind === 'bell')
      r.bells.forEach((i, k) => {
        // each bell swings at its own pace, the heavy ones slower; the small ones begin
        const every = 0.9 + 110 / who.hz[i]! + 0.05 * k;
        for (let t = (r.bells.length - 1 - k) * 1.5; t < r.s; t += every) one(who.hz[i]!, t);
      });
    else if (who.kind === 'carillon')
      for (let t = 0, k = 0; t < r.s; t += 0.55, k++)
        one(who.hz[(k * 3 + ((k / 4) | 0)) % who.hz.length]!, t, 0.35);
    else if (who.kind === 'orloj') {
      for (let k = 0; k < 14; k++) one(1245, k * 0.8, 0.12); // Death's small bell
      const crow = (after: number): boolean => P.play('cock', who.x, y, who.z, 0.3, near, after);
      if (!crow(30)) window.setTimeout(() => crow(29), 1000);
    } else if (who.kind === 'fanfare') {
      const T = [0, 1, 2, 1, 2, 3, 2, 3];
      T.forEach((n, k) => one(who.hz[n]!, k * 0.45, 0.25));
    } else for (let t = 0; t < r.s; t += 0.5) one(who.hz[0]!, t, 0.25);
    this.say(who.id, null, who.name, 0.5, r.s);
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
