import { watchFeed } from './feed/store';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Signal } from '@preact/signals';
import { setSound, soundSettings } from '../audio/soundscape';
import { Captions } from './SoundPanel';
import { t } from '../i18n';
import type { Catalog, DataIndex } from '../data/catalog';
import { frameDistance, KIND, type SearchEntry } from '../data/search';
import type { Tier } from '../core/tier';
import type { AppHandle } from '../render/app';
import { LENSES, type LensId } from '../render/lens';
import type { Selection } from '../render/picking';
import { usable } from '../core/usable';
import { loadContent, type Content } from '../data/content';
import { AboutData } from './AboutData';
import { openPlace } from './Collection';
import { FoundToast } from './FoundToast';
import { PointToast, type ScenePoint } from './PointToast';
import { useHomeLens } from './homeLens';
import { InfoPanel } from './InfoPanel';
import { FolkCard } from './FolkCard';
import { PersonCard } from './PersonCard';
import { VehicleCard } from './VehicleCard';
import { AnimalCard } from './AnimalCard';
import { ZooCard } from './ZooCard';
import { FilmCamView } from './film-cam';
import { FlyoverWords } from './flyover';
import { FollowBar, FollowButton } from './follow';
import { showHome } from './show-home';
import { useDiscovery } from './useDiscovery';
import { fillServiceGroups } from './serviceLens';
import { Minimap } from './Minimap';
import { EditorPanel } from './EditorPanel';
import { editMode } from '../edits/store';
import { FilmCard } from './FilmCard';
import { watchShoots } from './film-shoots';
import { IncidentTracker } from './incidents/IncidentTracker';
import { watchIncidents } from './incidents/store';
import { WorldMarkers } from './incidents/WorldMarkers';
import { PlaceBar } from './PlaceBar';
import type { ProjectStore } from '../projects/store';
import type { PlaceKind } from './place-mode';
import { LightPanel } from './LightPanel';
import { WaitsView } from './WaitsView';
import { Rail } from './Rail';
import { toolForKey, type ShellCtx, isTyping } from './tools';
import { TopBar } from './TopBar';
import './tool-defs';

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

const DEBUG = new URLSearchParams(window.location.search).get('debug') === '1';
const WAITS = new URLSearchParams(window.location.search).get('waits') === '1';

export function App({ state, tier }: Props) {
  const st = state.value;
  const app = st.app;
  const progress = useTileProgress(app);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [lens, setLensState] = useState<LensId>('normal');
  const [xray, setXrayState] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [drawer, setDrawer] = useState<string | null>(null);
  const [pop, setPop] = useState<'time' | 'settings' | null>(null);
  const [placing, setPlacing] = useState<PlaceKind | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [projects, setProjects] = useState<ProjectStore | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [point, setPoint] = useState<ScenePoint | null>(null);
  const [waits, setWaits] = useState(WAITS);
  useEffect(() => {
    const { catalog } = st;
    if (catalog && app) void usable.then(() => loadContent(catalog)).then(setContent);
  }, [st.catalog, app]);
  useEffect(() => void app?.projects.then(setProjects), [app]);
  const ask = useMemo(() => app && ((what: string) => app.agents.sim.query(what)), [app]);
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

  useHomeLens(app, LENSES[lens].home);
  useEffect(() => (app && st.catalog ? watchFeed(app, st.catalog) : undefined), [app, st.catalog]);

  useEffect(() => {
    if (!app) return;
    setLensState(app.interaction.lens());
    app.interaction.onPoint(setPoint);
    app.interaction.onSelect((s) => {
      setSelection(s);
      setAnnounce(
        s
          ? t('announce.selected').replace(
              '{name}',
              t(s.person ? 'person.title' : s.vehicle ? 'vehicle.title' : s.animal ? 'animal.title' : s.cast ? 'cast.title' : s.folk ? 'person.title' : 'info.building'), // prettier-ignore
            )
          : t('announce.cleared'),
      );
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

  useEffect(() => (app ? watchShoots(app) : undefined), [app]);
  useEffect(() => {
    if (app && st.catalog) return watchIncidents(app, st.catalog, setAnnounce);
    return undefined;
  }, [app, st.catalog]);

  // hotkeys of the tools (1, 2, 3…) and Esc: the popover first, then the drawer (the place bar, the
  // inspector and "About the data" handle their own Esc)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || placing) return;
      if (e.key === 'Escape') {
        if (pop) setPop(null);
        else if (drawer) setDrawer(null);
        return;
      }
      if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
        setSound({ muted: !soundSettings.value.muted });
        return;
      }
      const tool = toolForKey(e);
      if (tool && app) {
        e.preventDefault();
        setDrawer((d) => (d === tool.id ? null : tool.id));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [app, pop, drawer, placing]);

  const ctx: ShellCtx | null =
    app && st.catalog
      ? {
          app,
          catalog: st.catalog,
          content,
          lens,
          setLens,
          xray,
          setXray: (on) => {
            app.agents.setXray(on);
            setXrayState(on);
          },
          announce: setAnnounce,
          place: (k) => {
            setDrawer(null);
            setPlacing(k);
          },
          close: () => setDrawer(null),
        }
      : null;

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
        // (it keeps the place: without it the card fell back to "Building" until the tile's
        // attributes loaded, over 30 s on a slow device; content e2e on CI)
        if (sel) app.interaction.select(place ? { ...sel, place } : sel);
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
      <TopBar
        app={app}
        catalog={st.catalog}
        tier={tier}
        status={status}
        ready={!!app && progress.ready}
        onSearch={onSearch}
        onAbout={() => setAboutOpen(true)}
        onIncidents={() => document.querySelector<HTMLElement>('#incidents button')?.focus()}
        pop={pop}
        setPop={setPop}
      />
      {DEBUG && ctx && <LightPanel app={ctx.app} waits={waits} onWaits={setWaits} />}
      {waits && ctx && <WaitsView app={ctx.app} />}
      {ctx && <Rail ctx={ctx} open={drawer} setOpen={setDrawer} />}
      {app && <WorldMarkers app={app} />}
      {app && <Captions />}
      {app && <FollowBar app={app} />}
      {app && <FilmCamView app={app} chosen={selection?.cast ?? null} />}
      {app && <FlyoverWords app={app} />}
      <div class="column right">
        {app && <IncidentTracker app={app} announce={setAnnounce} />}
        {app && st.catalog && selection?.person && (
          <PersonCard
            id={selection.person}
            catalog={st.catalog}
            ask={ask!}
            onHome={(p) => showHome(app, p)}
            follow={(who) => <FollowButton app={app} target={{ agent: selection.person! }} who={who} />}
            onClose={() => {
              app.interaction.select(null);
              document.getElementById('scene')?.focus();
            }}
          />
        )}
        {app && st.catalog && selection?.folk && (
          <FolkCard
            id={selection.folk}
            look={app.folkAt}
            catalog={st.catalog}
            ask={ask!}
            onHome={(p) => showHome(app, p)}
            follow={(who) => <FollowButton app={app} target={{ folk: selection.folk! }} who={who} />}
            onClose={() => {
              app.interaction.select(null);
              document.getElementById('scene')?.focus();
            }}
          />
        )}
        {app && st.catalog && selection?.vehicle && (
          <VehicleCard
            id={selection.vehicle}
            catalog={st.catalog}
            radio={content?.file.radio ?? []}
            ask={ask!}
            follow={(who) => <FollowButton app={app} target={{ agent: selection.vehicle! }} who={who} />}
            onClose={() => {
              app.interaction.select(null);
              document.getElementById('scene')?.focus();
            }}
          />
        )}
        {app && selection?.animal?.startsWith('zoo:') && (
          <ZooCard
            id={selection.animal}
            look={app.zooAt}
            onClose={() => {
              app.interaction.select(null);
              document.getElementById('scene')?.focus();
            }}
          />
        )}
        {app && selection?.animal && !selection.animal.startsWith('zoo:') && (
          <AnimalCard
            id={selection.animal}
            look={app.animalAt}
            follow={(who) => <FollowButton app={app} target={{ animal: selection.animal! }} who={who} />}
            onClose={() => {
              app.interaction.select(null);
              document.getElementById('scene')?.focus();
            }}
          />
        )}
        {app && selection?.cast && (
          <FilmCard
            id={selection.cast}
            events={app.streetEvents()}
            onWatch={(id) => app.filmView(id)}
            onPick={(cast) => app.interaction.select({ id: -1, tx: 0, tz: 0, cast })}
            onClose={() => {
              app.interaction.select(null);
              document.getElementById('scene')?.focus();
            }}
          />
        )}
        {app &&
          st.catalog &&
          selection &&
          !selection.cast &&
          !selection.folk &&
          !selection.person &&
          !selection.vehicle &&
          !selection.animal && (
            <InfoPanel
              selection={selection}
              content={content}
              useClass={useClass}
              catalog={st.catalog}
              projects={projects}
              ask={ask!}
              onFire={() => app.agents.sim.post({ t: 'fire', id: selection.id })}
              onClose={() => {
                app.interaction.select(null);
                setSelection(null);
                document.getElementById('scene')?.focus();
              }}
            />
          )}
      </div>
      {app && placing && (
        <PlaceBar
          app={app}
          kind={placing}
          onDone={(placed) => {
            setPlacing(null);
            if (!placed) setAnnounce(t('place.cancelled'));
            document.getElementById('scene')?.focus();
          }}
        />
      )}
      {app && <FoundToast rec={latestFind} onOpen={(r) => openPlace(app, r)} />}
      <PointToast point={point} />

      {app && st.catalog && <Minimap app={app} catalog={st.catalog} />}
      {app && editMode() && <EditorPanel app={app} />}

      <footer class="panel bottom">
        <span>{t('hud.notAffiliated')}</span>
        <button type="button" class="link" aria-haspopup="dialog" onClick={() => setAboutOpen(true)}>
          {t('hud.sources')}
        </button>
      </footer>
      {aboutOpen && <AboutData index={st.index} content={content} onClose={() => setAboutOpen(false)} />}
    </>
  );
}
