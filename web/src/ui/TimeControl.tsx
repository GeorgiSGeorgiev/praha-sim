import { useEffect, useState } from 'preact/hooks';
import { lang, t } from '../i18n';
import { SPEEDS, type Speed } from '../core/clock';
import type { AppHandle } from '../render/app';

/** Prague time, sun position, time-of-day slider and speed buttons (all keyboard reachable). */
export function TimeControl({ app }: { app: AppHandle }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  const locale = lang.value === 'cs' ? 'cs-CZ' : 'en-GB';
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(app.clock.date);
  const sun = app.sun();
  const hours = app.clock.hours;
  const speedLabel = (s: Speed) => (s === 0 ? t('time.pause') : `${s}×`);
  return (
    <div class="time">
      <div>
        <span class="label">{t('hud.localTime')}</span> {time}
      </div>
      <label class="slider">
        <span class="sr-only">{t('time.slider')}</span>
        <input
          type="range"
          min={0}
          max={24}
          step={0.25}
          value={hours}
          aria-valuetext={time}
          onInput={(e) => app.setTimeOfDay(Number((e.currentTarget as HTMLInputElement).value))}
        />
      </label>
      <div class="speeds" role="group" aria-label={t('time.speed')}>
        {SPEEDS.map((s) => (
          <button
            type="button"
            key={s}
            aria-pressed={app.clock.speed === s}
            onClick={() => {
              app.setSpeed(s);
              setTick((n) => n + 1);
            }}
          >
            {speedLabel(s)}
          </button>
        ))}
      </div>
      <div class="small">
        <span class="label">{t('hud.sun')}</span> {t('hud.altitude')} {sun.altitudeDeg.toFixed(1)}° ·{' '}
        {t('hud.azimuth')} {sun.azimuthDeg.toFixed(0)}°
      </div>
    </div>
  );
}
