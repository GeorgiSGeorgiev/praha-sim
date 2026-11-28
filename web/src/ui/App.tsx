import type { Signal } from '@preact/signals';
import { lang, setLang, t, type Lang } from '../i18n';
import type { SunState } from '../core/sun';

interface Props {
  now: Signal<Date>;
  sun: Signal<SunState>;
}

export function App({ now, sun }: Props) {
  const locale = lang.value === 'cs' ? 'cs-CZ' : 'en-GB';
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now.value);

  return (
    <>
      <header class="panel top-left">
        <h1>{t('app.title')}</h1>
        <p class="tagline">{t('app.tagline')}</p>
        <p class="status">{t('status.m0')}</p>
      </header>

      <section class="panel top-right" aria-label={t('hud.localTime')}>
        <div>
          <span class="label">{t('hud.localTime')}</span> {time}
        </div>
        <div>
          <span class="label">{t('hud.sun')}</span> {t('hud.altitude')} {sun.value.altitudeDeg.toFixed(1)}° ·{' '}
          {t('hud.azimuth')} {sun.value.azimuthDeg.toFixed(0)}°
        </div>
        <label class="lang">
          <span class="label">{t('hud.language')}</span>
          <select
            value={lang.value}
            onChange={(e) => setLang((e.currentTarget as HTMLSelectElement).value as Lang)}
          >
            <option value="en">English</option>
            <option value="cs">Čeština</option>
          </select>
        </label>
      </section>

      <footer class="panel bottom">
        <span>{t('controls.hint')}</span>
        <span>{t('hud.notAffiliated')}</span>
        <details>
          <summary>{t('hud.sources')}</summary>
          <p>{t('hud.sourcesBody')}</p>
        </details>
      </footer>
    </>
  );
}
