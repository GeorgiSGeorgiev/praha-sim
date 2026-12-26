// Debug panel for the light (?debug=1): date and time, the comparison moments, the effects that cost frame
// time, and what the light curves give right now.
import { useEffect, useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import { MOMENTS, momentTime } from '../core/sun-moments';
import { EFFECT_NAMES } from '../render/light-config';
import type { AppHandle } from '../render/app';
import { DateInput } from './TimeControl';

/** The four days compared in docs/lighting.md: [month, day]. */
const DAYS: readonly [number, number][] = [
  [3, 21],
  [6, 21],
  [10, 21],
  [12, 21],
];

interface Props {
  app: AppHandle;
  /** The view of who waits for whom (WaitsView.tsx) is on. */
  waits: boolean;
  onWaits: (on: boolean) => void;
}

export function LightPanel({ app, waits, onWaits }: Props) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, []);
  const L = app.light();
  const sun = app.sun();
  const year = app.clock.date.getFullYear();
  const s = app.stats();
  return (
    <section class="panel light-debug" aria-label={t('light.title')}>
      <h2>{t('light.title')}</h2>
      <DateInput app={app} time={app.clock.time} />
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span class="sr-only">{t('time.date')}</span>
            </th>
            {MOMENTS.map((m) => (
              <th scope="col" key={m}>
                {t(`light.${m}` as I18nKey)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map(([mo, d]) => (
            <tr key={mo}>
              <th scope="row">
                {d}. {mo}.
              </th>
              {MOMENTS.map((m) => (
                <td key={m}>
                  <button
                    type="button"
                    aria-label={`${d}. ${mo}. ${t(`light.${m}` as I18nKey)}`}
                    onClick={() => {
                      app.setSpeed(0);
                      app.setTime(momentTime(year, mo, d, m));
                    }}
                  >
                    ▶
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <fieldset>
        <legend>{t('light.effects')}</legend>
        {EFFECT_NAMES.map((n) => (
          <label key={n}>
            <input
              type="checkbox"
              checked={app.effects[n]}
              onChange={(e) => {
                app.setEffect(n, (e.currentTarget as HTMLInputElement).checked);
                tick((v) => v + 1);
              }}
            />{' '}
            {t(`light.fx.${n}` as I18nKey)}
          </label>
        ))}
      </fieldset>
      <label>
        <input type="checkbox" checked={waits} onChange={(e) => onWaits(e.currentTarget.checked)} />{' '}
        {t('waits.show')}
      </label>
      <output class="small">
        {sun.altitudeDeg.toFixed(1)}° / {sun.azimuthDeg.toFixed(0)}° · {t('light.sun')} {L.sunI.toFixed(2)} ·{' '}
        {t('light.sky')} {L.skyI.toFixed(2)} · {t('light.exposure')} {L.exposure.toFixed(2)} ·{' '}
        {t('light.air')} {(L.air / 1000).toFixed(1)} km · {s.frameMsP50.toFixed(1)} ms
      </output>
    </section>
  );
}
