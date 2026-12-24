// What the weather is right now, in words and numbers (the clock popover).
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import { useTick } from './use-tick';

export function WeatherLine({ app }: { app: AppHandle }) {
  useTick();
  const w = app.weather;
  const parts = [
    t('weather.now')
      .replace('{kind}', t(`weather.${w.kind}` as I18nKey))
      .replace('{temp}', String(Math.round(w.temp)))
      .replace('{wind}', String(Math.round(w.wind * 3.6))),
  ];
  if (w.ground >= 0.5) parts.push(t('weather.cover').replace('{cm}', String(Math.round(w.ground))));
  if (w.ice > 0.4) parts.push(t('weather.icy'));
  else if (w.wet > 0.4) parts.push(t('weather.wet'));
  return (
    <div class="small" title={t('weather.drawn')}>
      {parts.join(' · ')}
    </div>
  );
}
