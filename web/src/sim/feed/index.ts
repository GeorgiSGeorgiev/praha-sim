// The city feed (M8 part 9): short posts by invented residents about what really happens in the simulation.
// Every post has its cause, looked up in the state of the other systems at the moment it is written: an
// event, a crash, a queue, the weather, a project finished, or what is good or bad about the home of the
// one who writes. The wording is chosen here (its number), the words are the main thread's (i18n). The same
// wording never comes twice within a day of the game.
import { hashString, Rng } from '../../core/rng';
import type { MoodSystem } from '../mood';
import { personAt, type Person } from '../mood/people';
import { STAGE, type MainToSim } from '../protocol';
import { SCENE_CRASH, SCENE_STOP, type Scene } from '../traffic/scene-types';
import type { SimSystem, SimWorld } from '../world';
import { EVENT_TOPIC, HOME_TOPICS, NEAR_ENOUGH, wordings, type WeatherTopic } from './topics';

export interface Post {
  id: number;
  /** Game clock (epoch ms). */
  at: number;
  topic: string;
  wording: number;
  /** What caused it: 'event:<id>', 'scene:<id>', 'jam', 'aside', 'weather', 'project:<id>', 'home:<building>'. */
  cause: string;
  /** The number of the wording's {n}, where it has one. */
  n: number;
  /** Where it is about; null: the whole city, or the place of the project. */
  place: [number, number] | null;
  name: string;
  age: number;
  does: Person['does'];
}

type Draft = Pick<Post, 'topic' | 'cause' | 'n' | 'place'> & { home?: number };

const LOOK_TICKS = 10;
/** Queues are looked for less often; a queue is worth a post from this many vehicles standing for long. */
const JAM_TICKS = 50;
const JAM_VEHICLES = 5;
/** Ticks between two posts, and between two when nothing special happens (in real time: rarer). */
const GAP = 40;
const QUIET = 450;
const QUIET_REAL_TIME = 1800;
/** A cause of happiness is written about from this many points on. */
const POINTS = 3;
/** Homes drawn for a quiet post: the nearest to the view writes; for an event: the nearest to it. */
const DRAWN = 12;
const DRAWN_EVENT = 60;
/** The same topic again only after this many ticks (streets and homes; an event is always told). */
const AGAIN = 3000;
const KEEP = 40;
const WAITING = 12;
const DAY_MS = 86_400_000;

export interface FeedSources {
  mood: MoodSystem;
  scenes: () => readonly Scene[];
}

/** What the sky is worth a word for, the strongest first. */
export function weatherTopic(s: {
  rain: number;
  snow: number;
  fog: number;
  wind: number;
  temp: number;
  ice: number;
}): WeatherTopic | null {
  if (s.ice > 0.4) return 'ice';
  if (s.snow > 0.15) return 'snow';
  if (s.rain >= 4) return 'downpour';
  if (s.rain >= 0.3) return 'rain';
  if (s.fog > 0.5) return 'fog';
  if (s.wind >= 12) return 'wind';
  return s.temp >= 30 ? 'heat' : null;
}

export class FeedSystem implements SimSystem {
  readonly name = 'feed';
  readonly posts: Post[] = [];
  private on = true;
  private rng = new Rng(1);
  private nextId = 1;
  private tickN = 0;
  private lastPost = -QUIET;
  private lastTick = 0;
  private readonly waiting: Draft[] = [];
  /** Game time each wording was used last ("topic.wording"). */
  private readonly used = new Map<string, number>();
  /** Tick each topic was written about last. */
  private readonly told = new Map<string, number>();
  /** Events and scenes already written about; the events with their topics for when they are over. */
  private readonly events = new Map<number, { kind: number; x: number; z: number; over: boolean }>();
  private readonly scenes = new Set<number>();
  private sky: WeatherTopic | null = null;
  private done: Set<string> | null = null;
  private readonly peak = new Float64Array(3);

  constructor(private readonly from: FeedSources) {}

  init(w: SimWorld): void {
    this.rng = new Rng(w.rng.seed ^ hashString('feed'));
  }

  onCommand(_w: SimWorld, cmd: MainToSim): void {
    if (cmd.t === 'feed') {
      this.on = cmd.on;
      this.waiting.length = 0;
    } else if (cmd.t === 'weather') {
      const s = weatherTopic(cmd.sky);
      if (s && s !== this.sky) this.add({ topic: s, cause: 'weather', n: 0, place: null });
      this.sky = s;
    } else if (cmd.t === 'projects') {
      const now = new Set(cmd.done);
      // the first list is how the game was left
      if (this.done) {
        for (const p of now) if (!this.done.has(p)) this.project('done', p);
        for (const p of this.done) if (!now.has(p)) this.project('undone', p);
      }
      this.done = now;
    }
  }

  private project(topic: string, id: string): void {
    this.add({ topic, cause: `project:${id}`, n: 0, place: null });
  }

  private add(d: Draft): void {
    if (this.on && this.waiting.length < WAITING) this.waiting.push(d);
  }

  tick(w: SimWorld): void {
    if (w.speed <= 0) return;
    this.tickN++;
    if (this.tickN % LOOK_TICKS) return;
    this.watchEvents(w);
    this.watchScenes();
    if (!this.on || !this.from.mood.file) return;
    this.watchStreets(w);
    const since = this.tickN - this.lastPost;
    if (since < GAP) return;
    while (this.waiting.length) {
      const d = this.waiting.shift()!;
      if (this.holds(w, d) && this.write(w, d)) return;
    }
    if (since >= (w.speed < 1 ? QUIET_REAL_TIME : QUIET)) this.quiet(w);
  }

  private watchEvents(w: SimWorld): void {
    for (const e of w.events.rows()) {
      const t = EVENT_TOPIC[e.kind];
      if (!t) continue;
      const over = e.stage === STAGE.over;
      const k = this.events.get(e.id);
      const at: [number, number] = [e.x, e.z];
      if (!k && !over) this.add({ topic: t[0], cause: `event:${e.id}`, n: 0, place: at });
      if (k && over && !k.over) this.add({ topic: t[1], cause: `event:${e.id}`, n: 0, place: at });
      if (k) k.over ||= over;
      else this.events.set(e.id, { kind: e.kind, x: e.x, z: e.z, over });
    }
    for (const [id, k] of this.events) {
      if (w.events.get(id)) continue;
      this.events.delete(id);
      if (!k.over)
        this.add({ topic: EVENT_TOPIC[k.kind]![1], cause: `event:${id}`, n: 0, place: [k.x, k.z] });
    }
  }

  private watchScenes(): void {
    const list = this.from.scenes();
    for (const s of list) {
      if (this.scenes.has(s.id)) continue;
      // a stopped driver only once the police are there
      const topic = s.type === SCENE_CRASH ? 'crash' : s.type === SCENE_STOP && s.secured ? 'stop' : null;
      if (!topic) continue;
      this.scenes.add(s.id);
      this.add({ topic, cause: `scene:${s.id}`, n: 0, place: [s.x, s.z] });
    }
    if (this.scenes.size > list.length + 20)
      for (const id of this.scenes) if (!list.some((s) => s.id === id)) this.scenes.delete(id);
  }

  /** Queues, and people who had to step aside for a vehicle on the pavement. */
  private watchStreets(w: SimWorld): void {
    const A = w.agents;
    const has = (topic: string): boolean => !this.fresh(topic) || this.waiting.some((d) => d.topic === topic);
    if (!has('aside'))
      for (let s = 0; s < A.count; s++)
        if (A.nudge[s]! > this.lastTick && A.id[s]) {
          this.add({ topic: 'aside', cause: 'aside', n: 0, place: [A.pos[s * 4]!, A.pos[s * 4 + 2]!] });
          break;
        }
    this.lastTick = w.tick;
    if (this.tickN % JAM_TICKS || has('jam')) return;
    const p = this.peak;
    this.from.mood.worstQueue(p);
    if (p[0]! >= JAM_VEHICLES) this.add({ topic: 'jam', cause: 'jam', n: 0, place: [p[1]!, p[2]!] });
  }

  /** Whether what a waiting post is about is still so. */
  private holds(w: SimWorld, d: Draft): boolean {
    const [kind, id] = d.cause.split(':');
    if (kind === 'weather') return d.topic === this.sky;
    if (kind === 'project') return this.done!.has(id!) === (d.topic === 'done');
    if (kind === 'scene') return this.from.scenes().some((s) => s.id === Number(id));
    if (kind !== 'event') return true;
    const e = w.events.get(Number(id));
    const going = !!e && e.stage !== STAGE.over;
    return going === Object.values(EVENT_TOPIC).some((t) => t[0] === d.topic);
  }

  private fresh(topic: string): boolean {
    return this.tickN - (this.told.get(topic) ?? -AGAIN) >= AGAIN;
  }

  /** A wording of the topic not used for a day of the game, or 0. */
  private wording(w: SimWorld, topic: string): number {
    const n = wordings(topic);
    const from = this.rng.int(0, n);
    for (let k = 0; k < n; k++) {
      const v = 1 + ((from + k) % n);
      const t = this.used.get(`${topic}.${v}`);
      if (t === undefined || Math.abs(w.time - t) >= DAY_MS) return v;
    }
    return 0;
  }

  private write(w: SimWorld, d: Draft): boolean {
    const wording = this.wording(w, d.topic);
    if (!wording) return false;
    const mood = this.from.mood;
    const [x, z] = d.place ?? [w.window.camX, w.window.camZ];
    const home = d.home ?? this.homeNear(x, z, d.place ? DRAWN_EVENT : DRAWN);
    let who = personAt(mood.file!, mood.ids, home, this.rng.int(1, 2 ** 31));
    // the way to work is written about by those who have one
    for (let k = 0; d.topic === 'home.jam.down' && who && who.does !== 'works' && k < 20; k++)
      who = personAt(mood.file!, mood.ids, home, this.rng.int(1, 2 ** 31));
    if (!who || (d.topic === 'home.jam.down' && who.does !== 'works')) return false;
    this.told.set(d.topic, this.tickN);
    this.used.set(`${d.topic}.${wording}`, w.time);
    this.posts.push({
      id: this.nextId++,
      at: w.time,
      topic: d.topic,
      wording,
      cause: d.cause,
      n: d.n,
      place: d.place,
      name: who.name,
      age: who.age,
      does: who.does,
    });
    if (this.posts.length > KEEP) this.posts.shift();
    this.lastPost = this.tickN;
    return true;
  }

  /** Of some homes drawn at random, the one nearest (x, z). */
  private homeNear(x: number, z: number, n: number): number {
    const f = this.from.mood.file!;
    let [best, bestD] = [0, Infinity];
    for (let k = 0; k < n; k++) {
      const h = this.rng.int(0, f.x.length);
      const d = Math.hypot(f.x[h]! - x, f.z[h]! - z);
      if (d < bestD) [best, bestD] = [h, d];
    }
    return best;
  }

  /** Nothing special: somebody near the view writes about where they live. */
  private quiet(w: SimWorld): void {
    const mood = this.from.mood;
    const f = mood.file!;
    const h = this.homeNear(w.window.camX, w.window.camZ, DRAWN);
    const building = mood.ids[h]!;
    const home = mood.home(building);
    if (!home) return;
    const can = home.reasons
      .filter((r) => Math.abs(r.points) >= POINTS)
      .map((r) => ({ r, topic: `${r.factor}.${r.points > 0 ? 'up' : 'down'}` }))
      .filter(
        ({ r, topic }) =>
          (HOME_TOPICS as readonly string[]).includes(topic) &&
          r.value <= (NEAR_ENOUGH[topic] ?? Infinity) &&
          this.fresh(`home.${topic}`) &&
          this.wording(w, `home.${topic}`) > 0,
      );
    if (!can.length) return;
    const { r, topic } = this.rng.pick(can);
    const place: [number, number] = [f.x[h]!, f.z[h]!];
    this.write(w, {
      topic: `home.${topic}`,
      cause: `home:${building}`,
      n: Math.round(r.value),
      place,
      home: h,
    });
  }

  /** 'feed:since:<id>': the posts after that one. */
  ask(what: string): Post[] {
    const id = Number(what.split(':')[2] ?? 0);
    return this.posts.filter((p) => p.id > id);
  }

  query(): unknown {
    return { on: this.on, posts: this.posts, waiting: this.waiting.length };
  }

  stats(): Record<string, number> {
    return { posts: this.nextId - 1, waiting: this.waiting.length };
  }
}
