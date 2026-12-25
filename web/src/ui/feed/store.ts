// The city feed on the main thread: asks the simulation (sim/feed/) for new posts, finds the name of the
// place, and keeps the switch (this browser only).
import { signal } from '@preact/signals';
import type { Catalog } from '../../data/catalog';
import type { ProjectStore } from '../../projects/store';
import type { AppHandle } from '../../render/app';
import type { Post } from '../../sim/feed';
import { placeName } from '../incidents/store';

export interface FeedPost extends Post {
  /** The street it is about ('' the whole city); a project: its names, and where it is. */
  street: string;
  what: { en: string; cs: string } | null;
}

const POLL_MS = 2000;
const KEEP = 40;
const SAVED = 'feed';

export const feed = signal<{ on: boolean; posts: FeedPost[]; unread: number }>({
  on: globalThis.localStorage?.getItem(SAVED) !== '0',
  posts: [],
  unread: 0,
});
/** The drawer is open: what comes in is read. */
let reading = false;

export function readFeed(open: boolean): void {
  reading = open;
  if (open && feed.value.unread) feed.value = { ...feed.value, unread: 0 };
}

export function setFeed(app: AppHandle, on: boolean): void {
  localStorage.setItem(SAVED, on ? '1' : '0');
  feed.value = { on, posts: on ? feed.value.posts : [], unread: 0 };
  app.agents.sim.post({ t: 'feed', on });
}

async function named(p: Post, catalog: Catalog, projects: ProjectStore): Promise<FeedPost> {
  const [kind, id] = p.cause.split(':');
  const pr = kind === 'project' ? projects.list.find((q) => q.id === id) : undefined;
  const place = p.place ?? (pr?.area === 'pilot' ? ([pr.x, pr.z] as [number, number]) : null);
  const street = place ? await placeName(catalog, place[0], place[1]) : '';
  return { ...p, place, street, what: pr?.name ?? null };
}

export function watchFeed(app: AppHandle, catalog: Catalog): () => void {
  let last = 0;
  let busy = false;
  app.agents.sim.post({ t: 'feed', on: feed.value.on });
  const poll = async (): Promise<void> => {
    if (busy || !feed.value.on) return;
    busy = true;
    try {
      const got = (await app.agents.sim.query(`feed:since:${last}`)) as Post[] | null;
      if (!got?.length) return;
      last = got.at(-1)!.id;
      const projects = await app.projects;
      const posts = await Promise.all(got.map((p) => named(p, catalog, projects)));
      const now = feed.value;
      if (!now.on) return;
      feed.value = {
        on: true,
        posts: [...posts.reverse(), ...now.posts].slice(0, KEEP),
        unread: reading ? 0 : Math.min(KEEP, now.unread + posts.length),
      };
    } finally {
      busy = false;
    }
  };
  const id = window.setInterval(() => void poll(), POLL_MS);
  return () => window.clearInterval(id);
}
