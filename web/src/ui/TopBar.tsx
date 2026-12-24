// The thin top bar of the shell (M6b Part 3): the title (opens "About the data"), the search that
// widens when used, the compact clock (its popover: time of day, season, sun) and speeds, the incident
// badge and the settings gear (its popover). Popovers close on Esc, on their button and on a click
// elsewhere.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { lang, t } from '../i18n';
import type { Catalog } from '../data/catalog';
import type { SearchEntry } from '../data/search';
import type { Tier } from '../core/tier';
import type { AppHandle } from '../render/app';
import { setSound, soundSettings } from '../audio/soundscape';
import { Icon } from './icons';
import { activeCount, incidents } from './incidents/store';
import { Search } from './Search';
import { Settings } from './Settings';
import { shortTime, SpeedButtons, TimeControl } from './TimeControl';

type Pop = 'time' | 'settings' | null;

interface Props {
  app: AppHandle | null;
  catalog: Catalog | undefined;
  tier: Tier;
  status: string;
  ready: boolean;
  onSearch: (e: SearchEntry) => void;
  onAbout: () => void;
  onIncidents: () => void;
  /** The open popover, so the shell's Esc closes it first. */
  pop: Pop;
  setPop: (p: Pop) => void;
}

function MuteButton() {
  const muted = soundSettings.value.muted;
  return (
    <button
      type="button"
      class="icon-btn"
      aria-label={t('sound.mute')}
      title={`${t('sound.mute')} (M)`}
      aria-pressed={muted}
      onClick={() => setSound({ muted: !muted })}
    >
      <Icon name={muted ? 'muted' : 'sound'} size={18} />
    </button>
  );
}

function Popover({ id, label, children }: { id: string; label: string; children: ComponentChildren }) {
  return (
    <div id={id} class="panel popover" role="dialog" aria-modal="false" aria-label={label}>
      {children}
    </div>
  );
}

export function TopBar({
  app,
  catalog,
  tier,
  status,
  ready,
  onSearch,
  onAbout,
  onIncidents,
  pop,
  setPop,
}: Props) {
  const [, setTick] = useState(0);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  // a click outside the bar closes its popover
  useEffect(() => {
    if (!pop) return;
    const onDown = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setPop(null);
    };
    window.addEventListener('pointerdown', onDown);
    const opener = pop;
    return () => {
      window.removeEventListener('pointerdown', onDown);
      // closed by Esc with the focus inside: back to its button
      if (document.activeElement === document.body)
        bar.current?.querySelector<HTMLElement>(`[aria-controls="${opener}-pop"]`)?.focus();
    };
  }, [pop]);
  const toggle = (p: Pop) => setPop(pop === p ? null : p);
  const active = activeCount(incidents.value);
  const total = incidents.value.length;
  return (
    <header class="panel topbar" ref={bar}>
      <h1>
        <button type="button" class="title" aria-haspopup="dialog" title={t('app.tagline')} onClick={onAbout}>
          {t('app.title')}
        </button>
      </h1>
      <p class={`status${ready ? ' sr-only' : ''}`} role="status" aria-live="polite">
        {status}
      </p>
      {catalog && <Search catalog={catalog} onPick={onSearch} />}
      <span class="spacer" />
      {app && (
        <div class="clock">
          <button
            type="button"
            class="clock-btn"
            aria-expanded={pop === 'time'}
            aria-controls="time-pop"
            aria-label={`${t('shell.time')}: ${shortTime(app)}`}
            onClick={() => toggle('time')}
          >
            <Icon name="clock" size={16} /> <span class="clock-text">{shortTime(app)}</span>
          </button>
          <SpeedButtons app={app} />
          {pop === 'time' && (
            <Popover id="time-pop" label={t('shell.time')}>
              <TimeControl app={app} />
            </Popover>
          )}
        </div>
      )}
      {app && (
        <button
          type="button"
          class={`badge-btn${active > 0 ? ' alert' : ''}`}
          aria-label={t('shell.incidents').replace('{n}', String(active))}
          aria-controls="incidents"
          disabled={total === 0}
          onClick={onIncidents}
        >
          <Icon name="disasters" size={18} />
          <span class="count">{active}</span>
        </button>
      )}
      {app && <MuteButton />}
      <div class="gear">
        <button
          type="button"
          class="icon-btn"
          aria-label={t('settings.title')}
          aria-expanded={pop === 'settings'}
          aria-controls="settings-pop"
          onClick={() => toggle('settings')}
        >
          <Icon name="gear" size={18} />
        </button>
        {pop === 'settings' && (
          <Popover id="settings-pop" label={t('settings.title')}>
            <Settings app={app} tier={tier} lang={lang.value} />
            <p class="small hint-keys">
              {t('controls.hint')} · {t('controls.pick')}
            </p>
          </Popover>
        )}
      </div>
    </header>
  );
}
