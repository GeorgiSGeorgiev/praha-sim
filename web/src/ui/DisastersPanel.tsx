// The Disasters drawer (M6b Part 3): a compact grid of disaster kinds. A kind with a place enters the
// place mode (a click on the map, or Enter for the view centre); the city events start at once; the
// flood opens its scenario card here. More sections (random disasters) join DISASTER_SECTIONS.
import type { ComponentType } from 'preact';
import { useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import { FloodControl } from './FloodControl';
import { Icon, type IconName } from './icons';
import { PLACE, type PlaceKind } from './place-mode';
import { RandomDisasters } from './RandomDisasters';
import type { ShellCtx } from './tools';

/** Further sections of the drawer, in order. */
export const DISASTER_SECTIONS: ComponentType<{ ctx: ShellCtx }>[] = [RandomDisasters];

interface Now {
  icon: IconName;
  label: I18nKey;
  id: string;
}

const CITY_EVENTS: Now[] = [
  { icon: 'marathon', label: 'events.start.marathon', id: 'event-prague-marathon' },
  // (each click another one, somewhere else: sim/events/gatherings.ts)
  { icon: 'demonstration', label: 'events.start.demonstration', id: 'protest' },
  { icon: 'film', label: 'events.start.film', id: 'film' },
  { icon: 'chase', label: 'events.start.chase', id: 'chase' },
];

const PLACED: PlaceKind[] = ['fire', 'crash', 'outage', 'tramBreakdown', 'waterMain'];

export function DisastersPanel({ ctx }: { ctx: ShellCtx }) {
  const [flood, setFlood] = useState(false);
  const { app } = ctx;
  return (
    <div class="disasters">
      <p class="small hint">{t('disaster.help')}</p>
      <div class="kind-grid" role="group" aria-label={t('disaster.kinds')}>
        {PLACED.map((k) => (
          <button
            type="button"
            key={k}
            class="kind"
            aria-describedby="disaster-place-hint"
            onClick={() => ctx.place(k)}
          >
            <Icon name={PLACE[k].icon} size={22} />
            <span>{t(PLACE[k].label)}</span>
          </button>
        ))}
        <button
          type="button"
          class="kind"
          aria-expanded={flood}
          aria-controls="flood-card"
          onClick={() => setFlood((v) => !v)}
        >
          <Icon name="flood" size={22} />
          <span>{t('events.kind.flood')}</span>
        </button>
        {CITY_EVENTS.map((c) => (
          <button
            type="button"
            key={c.id}
            class="kind"
            onClick={() => {
              app.agents.sim.post({ t: 'cityEvent', id: c.id });
              ctx.announce(t('disaster.started').replace('{what}', t(c.label)));
            }}
          >
            <Icon name={c.icon} size={22} />
            <span>{t(c.label)}</span>
          </button>
        ))}
      </div>
      <p id="disaster-place-hint" class="sr-only">
        {t('disaster.placeHint')}
      </p>
      {flood && (
        <section id="flood-card" class="flood-card" aria-label={t('events.kind.flood')}>
          <FloodControl app={app} />
        </section>
      )}
      {DISASTER_SECTIONS.map((S, i) => (
        <S key={i} ctx={ctx} />
      ))}
    </div>
  );
}
