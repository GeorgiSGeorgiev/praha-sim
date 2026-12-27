// Film shoots started by hand (docs/film-shoots.md 4): the season, the weather and the hour a scene needs are set, and
// come back when it is stopped. One at a time from here; the others go on by themselves where nothing is in their way.
import { signal } from '@preact/signals';
import { apart, APART_M } from '../core/event-ground';
import { READY_S } from '../core/film-take';
import { conditionsFor, type WaitsFor, waitsFor } from '../core/shoot-conditions';
import type { StreetEventDef } from '../core/street-events';
import type { WeatherChoice } from '../core/weather-climate';
import type { AppHandle } from '../render/app';
import { STAGE, type SimEvent } from '../sim/protocol';

interface Before {
  /** The clock and the weather before, and what they were set to. */
  time: number;
  weather: WeatherChoice;
  set: { time: number; weather: WeatherChoice };
}

/** The one started by hand; `seen`: the simulation has it. */
interface Mine {
  id: string;
  seen: boolean;
  since: number;
}

export const mine = signal<Mine | null>(null);
/** Shoots that have ended since the page was opened. */
export const finished = signal<ReadonlySet<string>>(new Set());
let before: Before | null = null;

const POLL_MS = 500;
/** The simulation takes this long at most to make room and begin (ms). */
const GIVE_UP_MS = 60_000;

export const isShoot = (d: StreetEventDef): boolean => d.kind === 'film' || d.kind === 'chase';

/** The row of a shoot that is on. */
export const rowOf = (app: AppHandle, id: string): SimEvent | undefined =>
  app.agents.sim.events.find((e) => e.def === id);

const over = (e: SimEvent): boolean => e.stage === STAGE.over;

/** What else is going on where this one would stand. */
export function inTheWay(app: AppHandle, d: StreetEventDef): StreetEventDef[] {
  return app
    .streetEvents()
    .filter((q) => q !== d && rowOf(app, q.id) && !over(rowOf(app, q.id)!) && apart(q, d) < APART_M);
}

export type Status =
  | { is: 'waiting'; for: WaitsFor[] }
  | { is: 'ready' | 'blocked' | 'preparing' | 'filming' | 'packing' | 'finished' };

export function statusOf(app: AppHandle, d: StreetEventDef): Status {
  const e = rowOf(app, d.id);
  if (e) {
    if (over(e)) return { is: mine.value?.id === d.id && !mine.value.seen ? 'preparing' : 'packing' };
    const soon = d.kind === 'chase' ? (e.chase?.t ?? -1) < 0 : e.halt || (e.items[1] ?? 0) < READY_S;
    return { is: soon ? 'preparing' : 'filming' };
  }
  if (mine.value?.id === d.id && !mine.value.seen) return { is: 'preparing' };
  if (finished.value.has(d.id)) return { is: 'finished' };
  const w = app.weather;
  const now = { time: app.clock.time, fog: w.fog, snowCm: w.ground, umbrellas: w.rain > 0.2 ? 1 : 0 };
  const left = waitsFor(d, now);
  if (left.length) return { is: 'waiting', for: left };
  return { is: inTheWay(app, d).length ? 'blocked' : 'ready' };
}

/** The view that shows the scene best; of a chase: over its line-up. */
export function goTo(app: AppHandle, d: StreetEventDef): void {
  if (d.scene?.at) app.filmView(d.id);
  else app.look(d.x, d.z, 90, app.state().heading, 30, true);
}

export function start(app: AppHandle, d: StreetEventDef): void {
  const c = conditionsFor(d, app.clock.time, app.fairs());
  // (one after another: what comes back at the end is what was there before the first)
  const old = before;
  before = {
    time: old ? old.time + (app.clock.time - old.set.time) : app.clock.time,
    weather: old ? old.weather : app.weather.choice,
    set: { ...c },
  };
  if (mine.value && mine.value.id !== d.id)
    app.agents.sim.post({ t: 'cityEvent', id: mine.value.id, end: true });
  if (c.time !== app.clock.time) app.setTime(c.time);
  app.setWeather(c.weather);
  const done = new Set(finished.value);
  done.delete(d.id);
  finished.value = done;
  mine.value = { id: d.id, seen: false, since: performance.now() };
  app.agents.sim.post({ t: 'cityEvent', id: d.id, manual: true });
  goTo(app, d);
}

/** The season, the hour and the weather there were; what the user changed meanwhile stays. */
function putBack(app: AppHandle): void {
  const b = before;
  before = null;
  if (!b) return;
  if (app.weather.choice === b.set.weather) app.setWeather(b.weather);
  const gone = app.clock.time - b.set.time;
  if (b.set.time !== b.time && gone >= 0 && gone < 86_400_000) app.setTime(b.time + gone);
}

export function stop(app: AppHandle, d: StreetEventDef): void {
  app.agents.sim.post({ t: 'cityEvent', id: d.id, end: true });
  if (mine.value?.id !== d.id) return;
  mine.value = null;
  finished.value = new Set([...finished.value, d.id]);
  putBack(app);
}

export function again(app: AppHandle, d: StreetEventDef): void {
  app.agents.sim.post({ t: 'cityEvent', id: d.id, take: true });
}

/** Follows which shoots end by themselves. Returns a stop function. */
export function watchShoots(app: AppHandle): () => void {
  let on = new Set<string>();
  const poll = (): void => {
    const now = new Set<string>();
    for (const e of app.agents.sim.events) if (e.def && !over(e)) now.add(e.def);
    const ids = new Set(app.streetEvents().filter(isShoot).map((d) => d.id)); // prettier-ignore
    const ended = [...on].filter((id) => ids.has(id) && !now.has(id));
    on = now;
    const m = mine.value;
    if (ended.length) finished.value = new Set([...finished.value, ...ended.filter((id) => id !== m?.id || m.seen)]); // prettier-ignore
    if (!m) return;
    if (now.has(m.id)) {
      if (!m.seen) mine.value = { ...m, seen: true };
    } else if (m.seen || performance.now() - m.since > GIVE_UP_MS) {
      mine.value = null;
      putBack(app);
    }
  };
  const id = window.setInterval(poll, POLL_MS);
  return () => window.clearInterval(id);
}
