import { useEffect, useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import { EVENT, STAGE, type SimEvent } from '../sim/protocol';
import { FloodControl } from './FloodControl';

const KIND_KEY: Record<number, I18nKey> = {
  [EVENT.fire]: 'events.kind.fire',
  [EVENT.flood]: 'events.kind.flood',
  [EVENT.outage]: 'events.kind.outage',
  [EVENT.tramBreakdown]: 'events.kind.tramBreakdown',
  [EVENT.waterMain]: 'events.kind.waterMain',
  [EVENT.marathon]: 'events.kind.marathon',
  [EVENT.demonstration]: 'events.kind.demonstration',
};

const STAGE_KEY: Record<number, I18nKey> = {
  [STAGE.reported]: 'events.stage.reported',
  [STAGE.onSite]: 'events.stage.onSite',
  [STAGE.over]: 'events.stage.over',
};

/** One line per active event: what, how far along, help on site; a button flies the camera there. */
function EventRow({ app, e }: { app: AppHandle; e: SimEvent }) {
  const kind = t(KIND_KEY[e.kind] ?? 'events.kind.other');
  const stage = t(STAGE_KEY[e.stage] ?? 'events.stage.reported');
  const units =
    e.units > 0
      ? ` · ${t('events.units').replace('{on}', String(e.onSite)).replace('{n}', String(e.units))}`
      : '';
  return (
    <li>
      <button
        type="button"
        class="link"
        aria-label={t('events.show').replace('{what}', kind)}
        onClick={() => app.look(e.x, e.z, 450, 0, 50, true)}
      >
        {kind}
      </button>{' '}
      <span class="small">
        {stage}
        {units}
      </span>
    </li>
  );
}

/**
 * Events (M6): the active events, and a menu that starts each scenario at the view's centre (a fire:
 * the selected building, from its info panel; the flood: its slider). All keyboard reachable.
 */
export function EventsPanel({ app }: { app: AppHandle }) {
  const [, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const events = app.agents.sim.events;
  const here = () => app.target();
  const post = app.agents.sim.post.bind(app.agents.sim);
  const actions: [I18nKey, () => void][] = [
    ['events.start.crash', () => post({ t: 'accident', ...here() })],
    ['events.start.outage', () => post({ t: 'outage', ...here() })],
    ['events.start.tramBreakdown', () => post({ t: 'tramBreakdown', ...here() })],
    ['events.start.waterMain', () => post({ t: 'waterMain', ...here() })],
    ['events.start.marathon', () => post({ t: 'cityEvent', id: 'event-prague-marathon' })],
    ['events.start.demonstration', () => post({ t: 'cityEvent', id: 'event-demonstrations-central-prague' })],
  ];
  return (
    <section class="events" aria-label={t('events.title')}>
      <div class="row">
        <span class="label">{t('events.title')}</span>{' '}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="events-menu"
          onClick={() => setOpen((v) => !v)}
        >
          {t('events.menu')}
        </button>
      </div>
      {open && (
        <div id="events-menu" class="speeds" role="group" aria-label={t('events.menu')}>
          {actions.map(([key, run]) => (
            <button type="button" key={key} onClick={run}>
              {t(key)}
            </button>
          ))}
          <p class="small">{t('events.fireHint')}</p>
          <FloodControl app={app} />
        </div>
      )}
      {events.length > 0 ? (
        <ul class="event-list" aria-live="polite">
          {events.map((e) => (
            <EventRow key={e.id} app={app} e={e} />
          ))}
        </ul>
      ) : (
        <p class="small">{t('events.none')}</p>
      )}
    </section>
  );
}
