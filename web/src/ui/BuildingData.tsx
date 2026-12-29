// The building's own record in the inspector's "Architecture and building data" section: era lines,
// the RÚIAN/census rows, and the sources with links to Wikidata and OpenStreetMap.
import { lang, t, type I18nKey } from '../i18n';
import { usesOf, VAGUE_USE } from './building-use';
import type { BuildingAttrs } from '../data/catalog';
import { EraInfo, yearText } from './EraInfo';
import { Estimate } from './Estimate';
import { isNoHouse, whatOf } from './what';

export type Codes = Record<'use' | 'construction' | 'heating', Record<string, string>>;

const ROOFS = ['unknown', 'flat', 'gabled', 'hipped', 'pyramidal', 'mansard', 'shed', 'dome', 'complex'];

export const fmt = (v: unknown, d = 0) => (typeof v === 'number' ? v.toFixed(d) : '–');

function Row({ label, children }: { label: I18nKey; children: preact.ComponentChildren }) {
  return (
    <>
      <dt>{t(label)}</dt>
      <dd>{children}</dd>
    </>
  );
}

function osmUrl(id: unknown): string | null {
  if (typeof id !== 'string' || id.length < 2) return null;
  const kind = { n: 'node', w: 'way', r: 'relation' }[id[0]!];
  return kind ? `https://www.openstreetmap.org/${kind}/${id.slice(1)}` : null;
}

/** The uses in the player's language: "flats, shops and offices". */
export function useText(rec: BuildingAttrs): string {
  const words = usesOf(rec).map((u) => t(`uses.${u}` as I18nKey));
  return new Intl.ListFormat(lang.value, { type: 'conjunction' }).format(words);
}

interface Props {
  rec: BuildingAttrs;
  useClass: number | null;
  codes: Codes | null;
  place: (k: unknown) => string;
}

export function BuildingData({ rec, useClass, codes, place }: Props) {
  const code = (list: keyof Codes, v: unknown) =>
    v === null || v === undefined ? '–' : (codes?.[list][String(v)] ?? String(v));
  const osm = osmUrl(rec.osm);
  const what = whatOf(rec);
  const house = !isNoHouse(rec);
  return (
    <>
      <EraInfo rec={rec} />
      <dl>
        <Row label="info.use">
          {useClass !== null && useText(rec)}
          {/* (19 is the registry's "another building": it says nothing) */}
          {rec.use !== null && rec.use !== undefined && rec.use !== VAGUE_USE && (
            <span class="cz"> ({code('use', rec.use)})</span>
          )}
        </Row>
        {what && (what.estimated || what.is === 'uncertain') && what.why.length > 0 && (
          <Row label="info.whatWhy">
            {what.why.map((w) => t(`why.${w}` as I18nKey)).join(', ')} (
            {t(`info.sure.${what.sure}` as I18nKey)})
          </Row>
        )}
        <Row label="info.height">
          {t('info.heightValue').replace('{eave}', fmt(rec.eave, 1)).replace('{ridge}', fmt(rec.ridge, 1))}{' '}
          {rec.estimate === true && <Estimate why="info.heightEstimate" />}
        </Row>
        {house && <Row label="info.floors">{fmt(rec.floors)}</Row>}
        <Row label="info.roof">{t(`roof.${ROOFS.indexOf(String(rec.roof))}` as I18nKey)}</Row>
        <Row label="info.year">{yearText(rec) ?? t('info.notRecorded')}</Row>
        {house && (
          <>
            <Row label="info.flats">{fmt(rec.flats)}</Row>
            <Row label="info.residents">
              {fmt(rec.population)} <Estimate why="info.residentsEstimate" />
            </Row>
          </>
        )}
        <Row label="info.construction">{code('construction', rec.construction)}</Row>
        <Row label="info.heating">{code('heating', rec.heating)}</Row>
        <Row label="info.footprint">{fmt(rec.footprint)} m²</Row>
        <Row label="info.district">{place(rec.momc)}</Row>
        <Row label="info.cadastral">{place(rec.ku)}</Row>
        <Row label="info.zsj">{place(rec.zsj)}</Row>
      </dl>
      {rec.heritage != null && <p class="small">{t('info.heritage')}</p>}
      <p class="small sources">
        {t('info.sources')}: {rec.source === 'ipr3d' ? 'IPR Praha 3D (2020), ' : ''}ČÚZK RÚIAN
        {rec.osm ? ', © OpenStreetMap' : ''}, ČSÚ SLDB 2021
        {(rec.wikidata || osm) && ' · '}
        {typeof rec.wikidata === 'string' && (
          <a href={`https://www.wikidata.org/wiki/${rec.wikidata}`} target="_blank" rel="noopener noreferrer">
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
    </>
  );
}
