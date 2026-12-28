// Riding along with a tram, bus or trolleybus: the view stays over it, and before each stop its name is said, from the
// timetable's own stop names (transitNames.json, PID GTFS). The voice is the browser's Czech one if it has
// one; else the words are only written. No recordings of the real announcements.
import { signal } from '@preact/signals';
import { ride as aboard } from '../audio/riding';
import { soundSettings } from '../audio/soundscape';
import type { AppHandle } from '../render/app';
import { KIND } from '../sim/kinds';
import { FLAG_UNDERGROUND } from '../sim/protocol';

/** Answer of the worker's `ride:<agent id>`: line, next stop, last stop, seconds to it, standing at one. */
export type RideInfo = [route: number, next: number, last: number, secs: number, standing: number];
export interface TransitNames {
  routes: [string, string][];
  stops: string[];
}
export interface Ride {
  id: number;
  line: string;
  to: string;
  next: string;
  /** The next stop is the last one. */
  end: boolean;
  secs: number;
}

export const ride = signal<Ride | null>(null);
/** The words of the last announcement (Czech, as on board), and when (ms). */
export const announced = signal<{ text: string; at: number } | null>(null);

const HEADS = new Set<number>([
  KIND.tramHead,
  KIND.tramT3,
  KIND.tram52Head,
  KIND.tramT6,
  KIND.tram14Head,
  KIND.bus,
  KIND.trolleybus,
]);
/** The view was moved off the vehicle this far by hand: the ride ends (m). */
const LET_GO_M = 60;
/** The view eases on to the vehicle at this rate (1/s). */
const EASE = 4;
const NEAR_M = 1200;
const TRY = 12;

/** "Příští zastávka: …": what is said on leaving a stop. */
export function announcement(stop: string, end: boolean): string {
  return `Příští zastávka: ${stop}${end ? '. Konečná' : ''}.`;
}

/** Stop names as they are spoken: no brackets, common short forms in full. */
export function spoken(text: string): string {
  return text
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\bnám\./gi, 'náměstí')
    .replace(/\bnábř\./gi, 'nábřeží')
    .replace(/\bul\./gi, 'ulice')
    .replace(/\bsv\./gi, 'svatého');
}

export function czechVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const all = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('cs'));
  return all.sort((a, b) => human(b) - human(a))[0] ?? null;
}

/** How human a voice sounds: the newer neural ones (Edge's "Natural", Apple's "Premium") before the old ones. */
export function human(v: Pick<SpeechSynthesisVoice, 'name' | 'localService'>): number {
  if (/natural|neural|premium/i.test(v.name)) return 3;
  if (/enhanced|online|google/i.test(v.name)) return 2;
  return v.localService ? 1 : 0;
}

/** The parts of an announcement and how each is said: a person rests before the name and slows down on it. */
export function phrases(text: string, natural: boolean): { text: string; rate: number; pitch: number }[] {
  const words = spoken(text);
  if (natural) return [{ text: words, rate: 0.93, pitch: 1 }]; // these voices find the melody themselves
  const [lead, rest = ''] = words.split(/:\s*/);
  const [name = '', end] = rest.split(/\.\s+(?=Konečná)/); // not at the points of "I. P. Pavlova"
  const out = [{ text: `${lead},`, rate: 1, pitch: 1.04 }];
  if (name) out.push({ text: `${name.replace(/\.$/, '')}.`, rate: 0.86, pitch: 0.97 });
  if (end) out.push({ text: end, rate: 0.9, pitch: 0.93 });
  return out;
}

/** The two notes before the words last this long (s). */
const CHIME_S = 1.1;
let speaking = 0;

function say(text: string): void {
  announced.value = { text, at: performance.now() };
  const s = soundSettings.value;
  const voice = czechVoice();
  if (!voice || s.muted || s.volume <= 0) return;
  speechSynthesis.cancel();
  window.clearTimeout(speaking);
  const t = app?.target();
  const rung = !!t && app!.sound.player.play('chime', t.x, app!.tiles.heightAt(t.x, t.z) + 3, t.z, 0.3, 80);
  const speak = (): void => {
    for (const p of phrases(text, human(voice) > 1)) {
      const u = new SpeechSynthesisUtterance(p.text);
      u.voice = voice;
      u.lang = voice.lang;
      u.volume = Math.min(1, 0.3 + s.volume);
      u.rate = p.rate;
      u.pitch = p.pitch;
      speechSynthesis.speak(u);
    }
  };
  speaking = window.setTimeout(speak, rung ? CHIME_S * 1000 : 0);
}

let app: AppHandle | null = null;
let names: Promise<TransitNames | null> | null = null;
let slot = -1;
let anchorX = NaN;
let anchorZ = NaN;
let lost = 0;
/** The last frame of the ride (ms), and where the vehicle was then. */
let seenAt = 0;
let rodeX = 0;
let rodeZ = 0;
let said = -1;
let timer = 0;

/** Finds the nearest tram, bus or trolleybus to the middle of the view and gets on. */
export async function getOn(a: AppHandle, load: () => Promise<TransitNames | null>): Promise<boolean> {
  if (!app) a.onFrame(frame);
  app = a;
  a.follow.stop();
  const sim = a.agents.sim;
  const c = a.target();
  const near: [number, number][] = [];
  for (let s = 0; s < sim.n; s++) {
    if (!sim.id[s] || !HEADS.has(sim.kind[s]!) || sim.flags[s]! & FLAG_UNDERGROUND) continue;
    const d = Math.hypot(sim.pos[4 * s]! - c.x, sim.pos[4 * s + 2]! - c.z);
    if (d < NEAR_M) near.push([d, sim.id[s]!]);
  }
  near.sort((p, q) => p[0] - q[0]);
  const N = await (names ??= load());
  if (!N) return false;
  // a coach or a works tram has no line: on to the next one
  let id = 0;
  let info: RideInfo | null = null;
  for (const [, at] of near.slice(0, TRY)) {
    info = (await sim.query(`ride:${at}`)) as RideInfo | null;
    id = at;
    if (info) break;
  }
  if (!info) return false;
  said = -1;
  anchorX = NaN;
  lost = 0;
  slot = -1;
  show(id, info, N);
  window.clearInterval(timer);
  timer = window.setInterval(() => void look(id, N), 500);
  return true;
}

export function getOff(): void {
  window.clearInterval(timer);
  window.clearTimeout(speaking);
  ride.value = null;
  aboard.value = 0;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

function show(id: number, [route, next, last, secs]: RideInfo, N: TransitNames): void {
  aboard.value = id;
  ride.value = {
    id,
    line: N.routes[route]?.[0] ?? '',
    to: N.stops[last] ?? '',
    next: N.stops[next] ?? '',
    end: next === last,
    secs,
  };
}

async function look(id: number, N: TransitNames): Promise<void> {
  if (!app || ride.value?.id !== id) return;
  const info = (await app.agents.sim.query(`ride:${id}`)) as RideInfo | null;
  if (ride.value?.id !== id) return;
  if (!info) {
    if (++lost > 8) getOff(); // it reached the end of its line, or left the area
    return;
  }
  lost = 0;
  show(id, info, N);
  // said once it is on its way to that stop
  if (info[4] || info[1] === said) return;
  said = info[1];
  say(announcement(ride.value.next, ride.value.end));
}

/** What is left after `dt` seconds of the way between view and vehicle: the same on a slow PC as on a fast one. */
export const stillOff = (dt: number): number => Math.exp(-Math.max(0, dt) * EASE);

/** Every frame: the view goes with it, until the user moves the view away. */
function frame(): void {
  const r = ride.value;
  if (!r || !app) return;
  const sim = app.agents.sim;
  if (slot < 0 || sim.id[slot] !== r.id) {
    slot = -1;
    for (let s = 0; s < sim.n && slot < 0; s++) if (sim.id[s] === r.id) slot = s;
    if (slot < 0) return;
  }
  const x = sim.pos[4 * slot]!;
  const z = sim.pos[4 * slot + 2]!;
  const t = app.target();
  // (moved by hand since the last frame, not by the ride)
  if (!Number.isNaN(anchorX) && Math.hypot(t.x - anchorX, t.z - anchorZ) > LET_GO_M) {
    getOff();
    return;
  }
  const now = performance.now();
  const left = Number.isNaN(anchorX) ? 1 : stillOff((now - seenAt) / 1000);
  // how far the view was from the vehicle where that was a frame ago; the vehicle's own way is always gone in full
  if (Number.isNaN(anchorX)) [rodeX, rodeZ] = [x, z];
  anchorX = x + (t.x - rodeX) * left;
  anchorZ = z + (t.z - rodeZ) * left;
  [seenAt, rodeX, rodeZ] = [now, x, z];
  app.moveTarget(anchorX, anchorZ);
}
