import { useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import { pragueDate } from '../core/sun-moments';
import { pragueParts, REAL_TIME, SPEEDS, type Speed } from '../core/clock';
import { SEASONS, type Season } from '../core/season';
import { possible, WEATHER_KINDS, type WeatherChoice } from '../core/weather-climate';
import type { AppHandle } from '../render/app';
import { useTick } from './use-tick';
import { WeatherLine } from './WeatherLine';

/**
 * The game date; the time of day stays. The caller hands over the clock's time: with a timer of its own the
 * box lagged behind the text beside it when frames were slow (CI, 2026-12-24).
 */
export function DateInput({ app, time }: { app: AppHandle; time: number }) {
  const p = pragueParts(time);
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    <label class="small date">
      <span class="label">{t('time.date')}</span>{' '}
      <input
        type="date"
        value={`${p.year}-${two(p.month)}-${two(p.day)}`}
        onChange={(e) => {
          const at = pragueDate((e.currentTarget as HTMLInputElement).value, app.clock.hours);
          if (at !== null) app.setTime(at);
        }}
      />
    </label>
  );
}

/** Prague time, sun position, time-of-day slider and season (the clock popover of the top bar). */
export function TimeControl({ app }: { app: AppHandle }) {
  const now = useTick();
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
  const month = pragueParts(app.clock.time).month;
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
      <DateInput app={app} time={app.clock.time} />
      <label class="small season">
        <span class="label">{t('time.season')}</span>{' '}
        <select
          value={app.clock.season}
          onChange={(e) => {
            app.setSeason((e.currentTarget as HTMLSelectElement).value as Season);
            now();
          }}
        >
          {SEASONS.map((s) => (
            <option key={s} value={s}>
              {t(`season.${s}` as I18nKey)}
            </option>
          ))}
        </select>
      </label>{' '}
      <label class="small weather">
        <span class="label">{t('weather.title')}</span>{' '}
        <select
          value={possible(app.weather.choice, month) ? app.weather.choice : 'auto'}
          onChange={(e) => {
            app.setWeather((e.currentTarget as HTMLSelectElement).value as WeatherChoice);
            now();
          }}
        >
          {(['auto', ...WEATHER_KINDS] as WeatherChoice[]).map((k) => (
            <option key={k} value={k} disabled={!possible(k, month)}>
              {t(`weather.${k}` as I18nKey)}
            </option>
          ))}
        </select>
      </label>
      <WeatherLine app={app} />
      <div class="small">
        <span class="label">{t('hud.sun')}</span> {t('hud.altitude')} {sun.altitudeDeg.toFixed(1)}° ·{' '}
        {t('hud.azimuth')} {sun.azimuthDeg.toFixed(0)}°
      </div>
    </div>
  );
}

/** Pause, real time and the speeds: compact buttons on the top bar (names as before: "Pause", "4×"). */
export function SpeedButtons({ app }: { app: AppHandle }) {
  const [, setTick] = useState(0);
  const label = (s: Speed) => (s === 0 ? t('time.pause') : s === REAL_TIME ? t('time.realTime') : `${s}×`);
  const glyph = (s: Speed) => (s === 0 ? '⏸' : s === REAL_TIME ? '1:1' : `${s}×`);
  return (
    <div class="speeds" role="group" aria-label={t('time.speed')}>
      {SPEEDS.map((s) => (
        <button
          type="button"
          key={s}
          aria-pressed={app.clock.speed === s}
          aria-label={s === 0 || s === REAL_TIME ? label(s) : undefined}
          title={label(s)}
          onClick={() => {
            app.setSpeed(s);
            setTick((n) => n + 1);
          }}
        >
          {glyph(s)}
        </button>
      ))}
    </div>
  );
}

/** "Fri 12:33" in Prague time, for the top bar. */
export function shortTime(app: AppHandle): string {
  return new Intl.DateTimeFormat(lang.value === 'cs' ? 'cs-CZ' : 'en-GB', {
    timeZone: 'Europe/Prague',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(app.clock.date);
}
