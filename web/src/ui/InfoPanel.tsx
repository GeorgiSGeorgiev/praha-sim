import { useEffect, useRef, useState } from 'preact/hooks';
import { capitalizeFirst } from './text';
import { t, type I18nKey } from '../i18n';
import type { BuildingAttrs, Catalog } from '../data/catalog';
import type { Selection } from '../render/picking';
import { EraInfo, yearText } from './EraInfo';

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
}

/** Visible "estimate" marker with its explanation (also read by screen readers). */
function Estimate({ why }: { why: I18nKey }) {
  return (
    <span class="estimate" title={t(why)}>
      {t('info.estimate')}
      <span class="sr-only">: {t(why)}</span>
    </span>
  );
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

export function InfoPanel({ selection, useClass, catalog, onClose }: Props) {
  const [rec, setRec] = useState<BuildingAttrs | null>(null);
  const [codes, setCodes] = useState<Codes | null>(null);
  const [names, setNames] = useState<Map<string, string> | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setRec(null);
    catalog.tileAttrs(selection.tx, selection.tz).then((m) => live && setRec(m.get(selection.id) ?? {}));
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
  useEffect(() => heading.current?.focus(), [selection.id]);

  const code = (list: keyof Codes, v: unknown) =>
    v === null || v === undefined ? '–' : (codes?.[list][String(v)] ?? String(v));
  const place = (k: unknown) => (typeof k === 'string' ? (names?.get(k) ?? k) : '–');
  const title = rec
    ? (rec.name ? capitalizeFirst(rec.name as string) : null) ||
      (useClass !== null ? t(`use.${useClass}` as I18nKey) : t('info.building'))
    : t('info.building');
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
      {rec && <EraInfo rec={rec} />}
      {rec && (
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
          <Row label="info.district">{place(rec.momc)}</Row>
          <Row label="info.cadastral">{place(rec.ku)}</Row>
          <Row label="info.zsj">{place(rec.zsj)}</Row>
        </dl>
      )}
      {rec?.heritage != null && <p class="small">{t('info.heritage')}</p>}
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
      {rec && (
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
