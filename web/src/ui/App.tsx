import { useEffect, useState } from 'preact/hooks';
import type { Signal } from '@preact/signals';
import { lang, t } from '../i18n';
import type { Catalog, DataIndex } from '../data/catalog';
import { frameDistance, KIND, type SearchEntry } from '../data/search';
import type { Tier } from '../core/tier';
import type { AppHandle } from '../render/app';
import { LENSES, type LensId } from '../render/lens';
import type { Selection } from '../render/picking';
import { loadContent, type Content } from '../data/content';
import { AboutData } from './AboutData';
import { Collection, openPlace } from './Collection';
import { FoundToast } from './FoundToast';
import { PointToast, type ScenePoint } from './PointToast';
import { InfoPanel } from './InfoPanel';
import { EventsPanel } from './EventsPanel';
import { useDiscovery } from './useDiscovery';
import { fillServiceGroups } from './serviceLens';
import { LensPanel } from './LensPanel';
import { Minimap } from './Minimap';
import { Search } from './Search';
import { Settings } from './Settings';
import { TimeControl } from './TimeControl';
import { EditorPanel } from './EditorPanel';
import { editMode } from '../edits/store';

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
  const app = st.app;
  const progress = useTileProgress(app);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [lens, setLensState] = useState<LensId>('normal');
  const [xray, setXrayState] = useState(false);
  const [announce, setAnnounce] = useState('');
  // narrow screens fold the time and settings panel behind a button (styles.css, max-width 720px)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [content, setContent] = useState<Content | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [point, setPoint] = useState<ScenePoint | null>(null);
  useEffect(() => {
    if (st.catalog && app) void loadContent(st.catalog).then(setContent);
  }, [st.catalog, app]);
  const latestFind = useDiscovery(app, content);
  // services lens: building groups come from the tiles' attribute files, loaded while the lens is on
  useEffect(() => {
    if (!app || !st.catalog || lens !== 'services') return;
    const catalog = st.catalog;
    const fill = () =>
      void fillServiceGroups(catalog, app, content).then((added) => added && app.interaction.refreshLens());
    fill();
    const id = window.setInterval(fill, 2000); // tiles that load later
    return () => window.clearInterval(id);
  }, [app, st.catalog, lens, content]);

  useEffect(() => {
    if (!app) return;
    setLensState(app.interaction.lens());
    app.interaction.onPoint(setPoint);
    app.interaction.onSelect((s) => {
      setSelection(s);
      setAnnounce(s ? t('announce.selected').replace('{name}', t('info.building')) : t('announce.cleared'));
    });
  }, [app]);

  const setLens = (id: LensId) => {
    app?.interaction.setLens(id);
    setLensState(id);
    setAnnounce(t('announce.lens').replace('{name}', t(LENSES[id].label)));
    const u = new URL(window.location.href);
    if (id === 'normal') u.searchParams.delete('lens');
    else u.searchParams.set('lens', id);
    window.history.replaceState(null, '', u);
  };

  const onSearch = (e: SearchEntry) => {
    if (!app) return;
    const s = app.state();
    app.look(e[2], e[3], frameDistance(e[1]), s.heading, Math.max(s.pitch, 35), true);
    const id = e[5];
    const place = e[1] === KIND.place ? e[8] : undefined;
    // a curated place opens its card at once; its building's data joins when the tile is there
    if (place) app.interaction.select({ tx: 0, tz: 0, id: -1, place });
    if ((e[1] === KIND.poi || place) && id) {
      // select the building once its tile is loaded near the new view (slow devices: up to a minute)
      const t0 = performance.now();
      const tryPick = () => {
        const cur = app.interaction.selected();
        if (place && cur?.place !== place) return; // the user picked something else meanwhile
        const sel = app.interaction.find(id);
        if (sel) app.interaction.select(sel);
        else if (performance.now() - t0 < 60_000) window.setTimeout(tryPick, 400);
      };
      window.setTimeout(tryPick, 600);
    }
  };

  let status: string;
  if (st.phase === 'nodata') status = t('status.noData');
  else if (!app || !progress.ready)
    status = t('status.loading')
      .replace('{n}', String(progress.loaded))
      .replace('{total}', String(progress.total || '…'));
  else status = t('status.ready');

  const view = selection && app ? app.tiles.view(selection.tx, selection.tz) : null;
  const idx = view && selection ? view.indexOf(selection.id) : -1;
  const useClass = view && idx >= 0 ? (view.info.useClass[idx] ?? null) : null;

  return (
    <>
      <a class="skip" href="#scene" onClick={() => document.getElementById('scene')?.focus()}>
        {t('a11y.skip')}
      </a>
      <div class="sr-only" aria-live="polite" role="status">
        {announce}
      </div>
      <div class="column left">
        <header class="panel">
          <h1>{t('app.title')}</h1>
          <p class="tagline">{t('app.tagline')}</p>
          <p class="status" role="status" aria-live="polite">
            {status}
          </p>
        </header>
        {st.catalog && <Search catalog={st.catalog} onPick={onSearch} />}
        {app && (
          <LensPanel
            lens={lens}
            onChange={setLens}
            xray={xray}
            onXray={(on) => {
              app.agents.setXray(on);
              setXrayState(on);
            }}
          />
        )}
        {app && content && <Collection app={app} content={content} />}
      </div>
      {app && <FoundToast rec={latestFind} onOpen={(r) => openPlace(app, r)} />}
      <PointToast point={point} />

      <button
        type="button"
        class="panel panel-toggle"
        aria-expanded={settingsOpen}
        aria-controls="time-panel"
        onClick={() => setSettingsOpen((v) => !v)}
      >
        {settingsOpen ? '×' : '☰'} <span class="toggle-label">{t('hud.timePanel')}</span>
      </button>
      <section
        id="time-panel"
        class={`panel top-right${settingsOpen ? ' open' : ''}`}
        aria-label={t('hud.timePanel')}
      >
        {app && <TimeControl app={app} />}
        {app && <EventsPanel app={app} />}
        <Settings app={app} tier={tier} lang={lang.value} />
      </section>

      {app && st.catalog && selection && (
        <InfoPanel
          selection={selection}
          useClass={useClass}
          catalog={st.catalog}
          onFire={app ? () => app.agents.sim.post({ t: 'fire', id: selection.id }) : undefined}
          onClose={() => {
            app.interaction.select(null);
            setSelection(null);
            document.getElementById('scene')?.focus();
          }}
        />
      )}

      {app && st.catalog && <Minimap app={app} catalog={st.catalog} />}
      {app && editMode() && <EditorPanel app={app} />}

      <footer class="panel bottom">
        <span id="controls-hint">
          {t('controls.hint')} · {t('controls.pick')}
        </span>
        <span>{t('hud.notAffiliated')}</span>
        <button type="button" class="link" aria-haspopup="dialog" onClick={() => setAboutOpen(true)}>
          {t('hud.sources')}
        </button>
      </footer>
      {aboutOpen && <AboutData index={st.index} content={content} onClose={() => setAboutOpen(false)} />}
    </>
  );
}
