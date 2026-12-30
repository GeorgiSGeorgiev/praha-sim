// The incidents the shell shows (top-bar badge, tracker cards, world markers, minimap dots): the
// worker's event rows (app.agents.sim.events) with their card view, a place name and the latest
// milestone. Milestones are read out through the live region; nothing pops up mid-screen.
import { usable } from '../../core/usable';
import { signal } from '@preact/signals';
import { titleOf } from '../../core/street-events';
import { lang, t } from '../../i18n';
import type { Catalog } from '../../data/catalog';
import { KIND, type SearchEntry } from '../../data/search';
import type { AppHandle } from '../../render/app';
import { EVENT, FIRE_ITEM, STAGE, type SimEvent } from '../../sim/protocol';
import { describe, fill, timeLeft, type IncidentView, type Line } from './describe';

export interface Incident {
  e: SimEvent;
  view: IncidentView;
  /** The street or quarter it is in ('' until looked up). */
  place: string;
  /** The latest milestone and when (performance.now()). */
  milestone: Line | null;
  at: number;
}

export const incidents = signal<Incident[]>([]);

/** Active incidents (not over) for the badge. */
export function activeCount(list: Incident[]): number {
  return list.filter((i) => i.view.state !== 'over').length;
}

const POLL_MS = 500;
/** A street within this distance names the place; else the cadastral area (m). */
const STREET_M = 400;

interface Memo {
  kind: Line['key'];
  first?: number;
  place: string;
  milestone: Line | null;
  at: number;
  stage: number;
  burning: number;
  wet: boolean;
  q: number;
  peakSaid: boolean;
  up: boolean;
}

function burningOf(e: SimEvent): number {
  if (e.kind !== EVENT.fire) return 0;
  let n = 0;
  for (let o = 6; o < e.items.length; o += FIRE_ITEM) if (e.items[o] === 0) n++;
  return n;
}

let entries: Promise<SearchEntry[]> | null = null;

export async function placeName(catalog: Catalog, x: number, z: number): Promise<string> {
  entries ??= usable
    .then(() => catalog.global<{ entries: SearchEntry[] }>('search'))
    .then((s) => s.entries)
    .catch(() => []);
  const list = await entries;
  let best = '';
  let bestD = STREET_M;
  let area = '';
  let areaD = Infinity;
  for (const e of list) {
    const d = Math.hypot(e[2] - x, e[3] - z);
    if (e[1] === KIND.street && d < bestD) {
      bestD = d;
      best = e[0];
    } else if (e[1] === KIND.ku && d < areaD) {
      areaD = d;
      area = e[0];
    }
  }
  return best || area;
}

/**
 * Polls the worker's events while the app runs; `announce` reads milestones out. Returns a stop
 * function.
 */
export function watchIncidents(
  app: AppHandle,
  catalog: Catalog,
  announce: (msg: string) => void,
): () => void {
  const memo = new Map<number, Memo>();
  let rev = -1;
  const say = (m: Memo, kindKey: Line['key'], line: Line) => {
    m.milestone = line;
    m.at = performance.now();
    const where = m.place ? ` (${m.place})` : '';
    announce(`${t(kindKey)}${where}: ${fill(t(line.key), line.vars)}`);
  };
  const poll = () => {
    const sim = app.agents.sim;
    if (sim.eventsRev === rev) return;
    rev = sim.eventsRev;
    const seen = new Set<number>();
    const out: Incident[] = [];
    for (const e of sim.events) {
      seen.add(e.id);
      let m = memo.get(e.id);
      const left = timeLeft(e);
      const burning = burningOf(e);
      const wet = e.kind === EVENT.flood && (e.items[3] ?? 0) + (e.items[4] ?? 0) > 0;
      const q = e.kind === EVENT.flood ? (e.items[0] ?? 0) : 0;
      const up = e.kind === EVENT.flood && (e.items[2] ?? 0) > 0;
      if (!m) {
        m = {
          kind: describe(e).kind,
          first: left,
          place: '',
          milestone: null,
          at: 0,
          stage: e.stage,
          burning,
          wet,
          q,
          peakSaid: false,
          up,
        };
        memo.set(e.id, m);
        const mm = m;
        const kindKey = describe(e).kind;
        // a gathering has a name of its own
        const def = e.def ? app.streetEvents().find((d) => d.id === e.def) : undefined;
        const name = def ? Promise.resolve(titleOf(def, lang.value)) : placeName(catalog, e.x, e.z);
        void name.then((p) => {
          mm.place = p;
          rev = -1; // show the name on the next poll
          say(mm, kindKey, { key: 'incident.m.reported', vars: {} });
        });
      } else {
        const kindKey = describe(e, m.first).kind;
        if (left !== undefined && (m.first === undefined || left > m.first)) m.first = left;
        if (e.stage !== m.stage) {
          if (e.stage === STAGE.onSite) say(m, kindKey, { key: 'incident.m.onSite', vars: {} });
          else if (e.stage === STAGE.over)
            say(m, kindKey, {
              key: e.kind === EVENT.fire ? 'incident.m.fireOut' : 'incident.m.over',
              vars: {},
            });
        }
        if (burning > m.burning && m.burning > 0)
          say(m, kindKey, { key: 'incident.m.spread', vars: { n: burning } });
        if (wet && !m.wet) say(m, kindKey, { key: 'incident.m.floodStreets', vars: {} });
        if (q < m.q && !m.peakSaid) {
          m.peakSaid = true;
          say(m, kindKey, { key: 'incident.m.floodPeak', vars: { q: m.q } });
        }
        if (!wet && m.wet) say(m, kindKey, { key: 'incident.m.receding', vars: {} });
        if (up && !m.up) say(m, kindKey, { key: 'incident.m.barriersUp', vars: {} });
      }
      m.stage = e.stage;
      m.burning = burning;
      m.wet = wet;
      if (q > m.q) m.peakSaid = false;
      m.q = q;
      m.up = up;
      out.push({ e, view: describe(e, m.first), place: m.place, milestone: m.milestone, at: m.at });
    }
    for (const [id, m] of memo)
      if (!seen.has(id)) {
        memo.delete(id);
        announce(`${t(m.kind)}${m.place ? ` (${m.place})` : ''}: ${t('incident.m.cleared')}`);
      }
    incidents.value = out;
  };
  const timer = window.setInterval(poll, POLL_MS);
  poll();
  return () => window.clearInterval(timer);
}
