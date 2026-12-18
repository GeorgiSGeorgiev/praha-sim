import { useEffect, useRef, useState } from 'preact/hooks';
import { capitalizeFirst } from './text';
import { lang, t, type I18nKey } from '../i18n';
import type { BuildingAttrs, Catalog } from '../data/catalog';
import { loadContent, pick, type Content } from '../data/content';
import { isFound } from '../data/found';
import type { Selection } from '../render/picking';
import { EraInfo, yearText } from './EraInfo';
import { Estimate } from './Estimate';
import { DistrictCard } from './DistrictCard';
import { PlaceInfo } from './PlaceInfo';

interface Districts {
  momc: { kod: string; name: string }[];
  ku: { kod: string; name: string }[];
  zsj: { kod: string; name: string }[];
}
type Codes = Record<'use' | 'construction' | 'heating', Record<string, string>>;

interface Props {
  selection: Selection;
  useClass: number | null;
  catalog: Catalog;
  onClose: () => void;
  /** Starts a fire in the selected building (M6 events); absent without the simulation. */
  onFire?: () => void;
}

function Row({ label, children }: { label: I18nKey; children: preact.ComponentChildren }) {
  return (
    <>
      <dt>{t(label)}</dt>
      <dd>{children}</dd>
    </>
  );
}

const fmt = (v: unknown, d = 0) => (typeof v === 'number' ? v.toFixed(d) : '–');

function osmUrl(id: unknown): string | null {
  if (typeof id !== 'string' || id.length < 2) return null;
  const kind = { n: 'node', w: 'way', r: 'relation' }[id[0]!];
  return kind ? `https://www.openstreetmap.org/${kind}/${id.slice(1)}` : null;
}

export function InfoPanel({ selection, useClass, catalog, onClose, onFire }: Props) {
  const [rec, setRec] = useState<BuildingAttrs | null>(null);
  const [codes, setCodes] = useState<Codes | null>(null);
  const [names, setNames] = useState<Map<string, string> | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [showEcon, setShowEcon] = useState(false);
  const [fired, setFired] = useState(-1);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setRec(null);
    if (selection.id < 0)
      setRec({}); // a place without a building of its own (a statue)
    else catalog.tileAttrs(selection.tx, selection.tz).then((m) => live && setRec(m.get(selection.id) ?? {}));
    return () => {
      live = false;
    };
  }, [selection.tx, selection.tz, selection.id]);
  useEffect(() => {
    void loadContent(catalog).then(setContent);
    catalog.global<Codes>('codes').then(setCodes);
    catalog.global<Districts>('districts').then((d) => {
      const m = new Map<string, string>();
      for (const list of [d.momc, d.ku, d.zsj]) for (const e of list) m.set(e.kod, e.name);
      setNames(m);
    });
  }, []);
  useEffect(() => heading.current?.focus(), [selection.id, selection.place]);

  const code = (list: keyof Codes, v: unknown) =>
    v === null || v === undefined ? '–' : (codes?.[list][String(v)] ?? String(v));
  const place = (k: unknown) => (typeof k === 'string' ? (names?.get(k) ?? k) : '–');
  const own = selection.place ? content?.byId.get(selection.place) : undefined;
  const places = own
    ? [own]
    : rec && content && selection.id >= 0
      ? content.forBuilding(selection.id, rec.notable, rec.landmark, (r) => isFound(r.type, r.id))
      : [];
  const first = places[0];
  const title = first
    ? pick(first.name, lang.value)
    : rec
      ? (rec.name ? capitalizeFirst(rec.name as string) : null) ||
        (useClass !== null ? t(`use.${useClass}` as I18nKey) : t('info.building'))
      : t('info.building');
  const isBuilding = selection.id >= 0;
  // district economics for the building's municipal district (matched by its name, "Praha 2")
  const districtName = rec ? place(rec.momc) : null;
  const econ = content?.file.districts?.find((d) => d.district === districtName);
  const cityEcon = content?.file.districts?.find((d) => d.id === 'econ-prague-city');
  const pois = (rec?.pois as [string | null, number, string | null | undefined][] | undefined) ?? [];
  const poiLabel = (cat: number, kind: string | null | undefined) =>
    t((kind ? `poi.kind.${kind}` : `poi.${cat}`) as I18nKey);
  const osm = osmUrl(rec?.osm);

  return (
    <section
      class="panel info"
      role="dialog"
      aria-modal="false"
      aria-labelledby="info-title"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <header>
        <h2 id="info-title" tabIndex={-1} ref={heading}>
          {title}
        </h2>
        <button type="button" class="close" onClick={onClose} aria-label={t('info.close')}>
          ×
        </button>
      </header>
      {!rec && <p>{t('info.loading')}</p>}
      {places.map((p, i) => (
        <PlaceInfo key={p.id} rec={p} heading={i > 0} />
      ))}
      {places.length > 0 && isBuilding && <h3>{t('info.buildingData')}</h3>}
      {rec && isBuilding && <EraInfo rec={rec} />}
      {rec && isBuilding && (
        <dl>
          <Row label="info.use">
            {useClass !== null && t(`use.${useClass}` as I18nKey)}
            {rec.use !== null && rec.use !== undefined && <span class="cz"> ({code('use', rec.use)})</span>}
          </Row>
          <Row label="info.height">
            {t('info.heightValue').replace('{eave}', fmt(rec.eave, 1)).replace('{ridge}', fmt(rec.ridge, 1))}{' '}
            {rec.estimate === true && <Estimate why="info.heightEstimate" />}
          </Row>
          <Row label="info.floors">{fmt(rec.floors)}</Row>
          <Row label="info.roof">
            {t(
              `roof.${['unknown', 'flat', 'gabled', 'hipped', 'pyramidal', 'mansard', 'shed', 'dome', 'complex'].indexOf(String(rec.roof))}` as I18nKey,
            )}
          </Row>
          <Row label="info.year">{yearText(rec) ?? t('info.notRecorded')}</Row>
          <Row label="info.flats">{fmt(rec.flats)}</Row>
          <Row label="info.residents">
            {fmt(rec.population)} <Estimate why="info.residentsEstimate" />
          </Row>
          <Row label="info.construction">{code('construction', rec.construction)}</Row>
          <Row label="info.heating">{code('heating', rec.heating)}</Row>
          <Row label="info.footprint">{fmt(rec.footprint)} m²</Row>
          <Row label="info.district">
            {econ ? (
              <button
                type="button"
                class="link"
                aria-expanded={showEcon}
                onClick={() => setShowEcon((v) => !v)}
              >
                {place(rec.momc)} · {t('econ.open')}
              </button>
            ) : (
              place(rec.momc)
            )}
          </Row>
          <Row label="info.cadastral">{place(rec.ku)}</Row>
          <Row label="info.zsj">{place(rec.zsj)}</Row>
        </dl>
      )}
      {econ && showEcon && <DistrictCard econ={econ} city={cityEcon} />}
      {rec?.heritage != null && <p class="small">{t('info.heritage')}</p>}
      {onFire && isBuilding && (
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
              {t('events.startFire')}
            </button>
          )}
        </p>
      )}
      {pois.length > 0 && (
        <>
          <h3>{t('info.places')}</h3>
          <ul class="pois">
            {pois.slice(0, 8).map(([name, cat, kind], i) => (
              <li key={i}>
                {name ? capitalizeFirst(name) : poiLabel(cat, kind)}{' '}
                <span class="label">· {poiLabel(cat, kind)}</span>
              </li>
            ))}
          </ul>
          {pois.length > 8 && (
            <p class="small">{t('info.morePlaces').replace('{n}', String(pois.length - 8))}</p>
          )}
        </>
      )}
      {rec && isBuilding && (
        <p class="small sources">
          {t('info.sources')}: {rec.source === 'ipr3d' ? 'IPR Praha 3D (2020), ' : ''}ČÚZK RÚIAN
          {rec.osm ? ', © OpenStreetMap' : ''}, ČSÚ SLDB 2021
          {(rec.wikidata || osm) && ' · '}
          {typeof rec.wikidata === 'string' && (
            <a
              href={`https://www.wikidata.org/wiki/${rec.wikidata}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Wikidata
            </a>
          )}
          {rec.wikidata && osm && ' · '}
          {osm && (
            <a href={osm} target="_blank" rel="noopener noreferrer">
              OpenStreetMap
            </a>
          )}
        </p>
      )}
    </section>
  );
}
