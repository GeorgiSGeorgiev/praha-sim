import { useEffect, useState } from 'preact/hooks';
import type { Signal } from '@preact/signals';
import { lang, setLang, t, type I18nKey, type Lang } from '../i18n';
import type { Catalog, DataIndex } from '../data/catalog';
import type { Tier } from '../core/tier';
import type { AppHandle } from '../render/app';
import { TimeControl } from './TimeControl';

export interface AppState {
  phase: 'loading' | 'running' | 'nodata';
  app: AppHandle | null;
  index: DataIndex | null;
  error: string | null;
  catalog?: Catalog;
}

interface Props {
  state: Signal<AppState>;
  tier: Tier;
}

function useTileProgress(app: AppHandle | null): { loaded: number; total: number; ready: boolean } {
  const [p, setP] = useState({ loaded: 0, total: 0, ready: false });
  useEffect(() => {
    if (!app) return;
    const id = window.setInterval(() => {
      const s = app.stats().tiles;
      setP({ loaded: s.loaded, total: s.tiles, ready: app.isReady() });
    }, 500);
    return () => window.clearInterval(id);
  }, [app]);
  return p;
}

export function App({ state, tier }: Props) {
  const st = state.value;
  const progress = useTileProgress(st.app);
  let status: string;
  if (st.phase === 'nodata') status = t('status.noData');
  else if (!st.app || !progress.ready)
    status = t('status.loading')
      .replace('{n}', String(progress.loaded))
      .replace('{total}', String(progress.total || '…'));
  else status = t('status.ready');

  return (
    <>
      <header class="panel top-left">
        <h1>{t('app.title')}</h1>
        <p class="tagline">{t('app.tagline')}</p>
        <p class="status" role="status" aria-live="polite">
          {status}
        </p>
      </header>

      <section class="panel top-right" aria-label={t('hud.timePanel')}>
        {st.app && <TimeControl app={st.app} />}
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
        <span class="label small">
          {t('hud.tier')}: {t(`tier.${tier.name}` as I18nKey)}
        </span>
      </section>

      <footer class="panel bottom">
        <span id="controls-hint">{t('controls.hint')}</span>
        <span>{t('hud.notAffiliated')}</span>
        <details>
          <summary>{t('hud.sources')}</summary>
          <p>{t('hud.sourcesBody')}</p>
          {st.index && (
            <ul class="attribution">
              {st.index.attribution.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </details>
      </footer>
    </>
  );
}
