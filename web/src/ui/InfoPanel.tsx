// The inspector (M6b Part 3): a compact card. The header has the name, the type and three key facts;
// the sections (history and facts, architecture and building data, district economy, places inside,
// actions) are folded until opened; "More" opens them all. It scrolls inside 55 % of the window.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { capitalizeFirst } from './text';
import { lang, t, type I18nKey } from '../i18n';
import type { BuildingAttrs, Catalog } from '../data/catalog';
import { builtText, pick, type Content } from '../data/content';
import { isFound } from '../data/found';
import type { Selection } from '../render/picking';
import { eraName, yearText } from './EraInfo';
import { BuildingData, fmt, useText, type Codes } from './BuildingData';
import { DistrictCard } from './DistrictCard';
import { DistrictHappiness, HomeMood, type AskSim } from './HomeMood';
import { isHome } from './building-use';
import { isNoHouse, whatOf } from './what';
import { Icon } from './icons';
import { PlaceInfo } from './PlaceInfo';
import type { ProjectStore } from '../projects/store';
import { ProjectCard } from './ProjectCard';

interface Districts {
  momc: { kod: string; name: string }[];
  ku: { kod: string; name: string }[];
  zsj: { kod: string; name: string }[];
}

interface Props {
  /** Asks the simulation (the happiness of the house and its district). */
  ask?: AskSim;
  /** The curated places, loaded by the app: a place's card has its name from the first draw. */
  content: Content | null;
  selection: Selection;
  useClass: number | null;
  catalog: Catalog;
  onClose: () => void;
  /** Starts a fire in the selected building (M6 events); absent without the simulation. */
  onFire?: () => void;
  /** Construction projects: a house of one shows its card. */
  projects?: ProjectStore | null;
}

type FoldId = 'facts' | 'arch' | 'econ' | 'places' | 'actions';

function Fold({
  id,
  title,
  open,
  onToggle,
  children,
}: {
  id: FoldId;
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ComponentChildren;
}) {
  return (
    <section class={`fold${open ? ' open' : ''}`}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={`fold-${id}`} onClick={onToggle}>
          {title}
          <Icon name="chevron" size={14} />
        </button>
      </h3>
      {open && <div id={`fold-${id}`}>{children}</div>}
    </section>
  );
}

export function InfoPanel(props: Props) {
  const { selection, content, useClass, catalog, onClose, onFire: fire, projects, ask } = props;
  const [rec, setRec] = useState<BuildingAttrs | null>(null);
  const [codes, setCodes] = useState<Codes | null>(null);
  const [names, setNames] = useState<Map<string, string> | null>(null);
  const [open, setOpen] = useState<Set<FoldId>>(new Set());
  const [fired, setFired] = useState(-1);
  const project = projects?.ofHouse(selection.id) ?? null;
  const onFire = project ? undefined : fire; // the simulation has no such house
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setRec(null);
    setOpen(new Set());
    if (selection.id < 0)
      setRec({}); // a place without a building of its own (a statue)
    else catalog.tileAttrs(selection.tx, selection.tz).then((m) => live && setRec(m.get(selection.id) ?? {}));
    return () => {
      live = false;
    };
  }, [selection.tx, selection.tz, selection.id]);
  useEffect(() => {
    catalog.global<Codes>('codes').then(setCodes);
    catalog.global<Districts>('districts').then((d) => {
      const m = new Map<string, string>();
      for (const list of [d.momc, d.ku, d.zsj]) for (const e of list) m.set(e.kod, e.name);
      setNames(m);
    });
  }, []);
  useEffect(() => heading.current?.focus(), [selection.id, selection.place]);

  const l = lang.value;
  const place = (k: unknown) => (typeof k === 'string' ? (names?.get(k) ?? k) : '–');
  const own = selection.place ? content?.byId.get(selection.place) : undefined;
  const places = own
    ? [own]
    : rec && content && selection.id >= 0
      ? content.forBuilding(selection.id, rec.notable, rec.landmark, (r) => isFound(r.type, r.id))
      : [];
  const first = places[0];
  const useLabel = useClass !== null && rec?.id !== undefined ? capitalizeFirst(useText(rec)) : null;
  const named = rec?.name ? capitalizeFirst(rec.name as string) : null;
  const title = project
    ? project.name[l]
    : first
      ? pick(first.name, l)
      : rec
        ? named || useLabel || t('info.building')
        : t('info.building');
  const isBuilding = selection.id >= 0;
  const kind = first
    ? t(`type.${first.type}` as I18nKey)
    : named
      ? (useLabel ?? t('info.building'))
      : rec?.momc
        ? place(rec.momc)
        : '';
  // three key facts: when built (or the era), floors, height; a place: its own dates and height first
  const facts: string[] = [];
  const built = first ? builtText(first.built) : null;
  if (built) facts.push(built);
  if (first?.height) facts.push(t('inspector.height').replace('{h}', String(first.height.value)));
  if (rec && isBuilding) {
    const year = yearText(rec);
    const era = eraName(rec.era);
    // (a tank has no era of houses and no floors; where the use is uncertain, the era is only what it is drawn as)
    const house = !isNoHouse(rec);
    const styled = house && whatOf(rec)?.is !== 'uncertain';
    if (!built && (year || (styled && era))) facts.push((year ?? era)!);
    if (house && typeof rec.floors === 'number')
      facts.push(t('inspector.floors').replace('{n}', fmt(rec.floors)));
    if (!first?.height && typeof rec.ridge === 'number')
      facts.push(t('inspector.height').replace('{h}', fmt(rec.ridge))); // to the top of the roof
  }
  // district economics for the building's municipal district (matched by its name, "Praha 2")
  const districtName = rec ? place(rec.momc) : null;
  const econ = content?.file.districts?.find((d) => d.district === districtName);
  const cityEcon = content?.file.districts?.find((d) => d.id === 'econ-prague-city');
  const pois = (rec?.pois as [string | null, number, string | null | undefined][] | undefined) ?? [];
  const poiLabel = (cat: number, k: string | null | undefined) =>
    t((k ? `poi.kind.${k}` : `poi.${cat}`) as I18nKey);

  const folds: FoldId[] = [];
  if (places.length > 0) folds.push('facts');
  if (rec && isBuilding && !project) folds.push('arch');
  if (econ) folds.push('econ');
  if (pois.length > 0) folds.push('places');
  if (onFire && isBuilding) folds.push('actions');
  const all = folds.length > 0 && folds.every((f) => open.has(f));
  const toggle = (f: FoldId) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(f)) n.delete(f);
      else n.add(f);
      return n;
    });
  const fold = (id: FoldId, key: I18nKey, body: ComponentChildren) =>
    folds.includes(id) && (
      <Fold id={id} title={t(key)} open={open.has(id)} onToggle={() => toggle(id)}>
        {body}
      </Fold>
    );

  return (
    <section
      class="panel info"
      role="dialog"
      aria-modal="false"
      aria-labelledby="info-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <div class="info-head">
          <h2 id="info-title" tabIndex={-1} ref={heading}>
            {title}
          </h2>
          {kind && <p class="kind">{kind}</p>}
        </div>
        <button type="button" class="icon-btn" onClick={onClose} aria-label={t('info.close')}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {project && projects && (
        <ProjectCard
          p={project}
          finished={projects.finished(project.id)}
          onSet={(on) => {
            projects.set(project.id, on);
            onClose();
          }}
        />
      )}
      {!rec && <p class="small">{t('info.loading')}</p>}
      {facts.length > 0 && (
        <ul class="key-facts" aria-label={t('inspector.keyFacts')}>
          {facts.slice(0, 3).map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      {ask && isBuilding && !project && rec && isHome(rec) && <HomeMood id={selection.id} ask={ask} />}
      {fold(
        'facts',
        'inspector.facts',
        places.map((p, i) => <PlaceInfo key={p.id} rec={p} heading={i > 0} />),
      )}
      {rec &&
        fold(
          'arch',
          'inspector.architecture',
          <BuildingData rec={rec} useClass={useClass} codes={codes} place={place} />,
        )}
      {econ &&
        fold(
          'econ',
          'inspector.economy',
          <>
            <p class="small">{districtName}</p>
            {ask && districtName && <DistrictHappiness name={districtName} ask={ask} />}
            <DistrictCard econ={econ} city={cityEcon} />
          </>,
        )}
      {fold(
        'places',
        'info.places',
        <>
          <ul class="pois">
            {pois.slice(0, 8).map(([name, cat, k], i) => (
              <li key={i}>
                {name ? capitalizeFirst(name) : poiLabel(cat, k)}{' '}
                <span class="label">· {poiLabel(cat, k)}</span>
              </li>
            ))}
          </ul>
          {pois.length > 8 && (
            <p class="small">{t('info.morePlaces').replace('{n}', String(pois.length - 8))}</p>
          )}
        </>,
      )}
      {onFire &&
        fold(
          'actions',
          'inspector.actions',
          <p class="events">
            {fired === selection.id ? (
              <span role="status">{t('events.fireReported')}</span>
            ) : (
              <button
                type="button"
                class="fire"
                onClick={() => {
                  onFire();
                  setFired(selection.id);
                }}
              >
                <Icon name="fire" size={16} /> {t('events.startFire')}
              </button>
            )}
          </p>,
        )}
      {folds.length > 1 && (
        <button
          type="button"
          class="link more"
          aria-expanded={all}
          onClick={() => setOpen(all ? new Set() : new Set(folds))}
        >
          {all ? t('inspector.less') : t('inspector.more')}
        </button>
      )}
    </section>
  );
}
