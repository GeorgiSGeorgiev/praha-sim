// Era lines of the info panel: "historicist, built 1897 (estimate, medium confidence)", what the
// estimate rests on, the layering flags, and the reminder that facades follow era rules.
import { t, type I18nKey } from '../i18n';
import type { BuildingAttrs } from '../data/catalog';
import { isNoHouse, whatOf } from './what';

const ERA_ID: Record<string, number> = Object.fromEntries(
  Array.from({ length: 15 }, (_, i) => [`E${String(i + 1).padStart(2, '0')}`, i + 1]),
);
const DIRECT = new Set(['override', 'curated', 'wd_style']);

export function eraName(code: unknown): string | null {
  const id = typeof code === 'string' ? ERA_ID[code] : undefined;
  return id ? t(`era.${id}` as I18nKey) : null;
}

export function confidenceKey(c: number): I18nKey {
  return c >= 75 ? 'info.confidence.high' : c >= 50 ? 'info.confidence.medium' : 'info.confidence.low';
}

/** "between 1920 and 1945 (census period in RÚIAN)" or the exact year, or null. */
export function yearText(rec: BuildingAttrs): string | null {
  const p = rec.yearPeriod;
  if (Array.isArray(p) && p.length === 2) {
    const [lo, hi] = p as [number, number];
    return lo <= 1000
      ? t('info.yearUpTo').replace('{hi}', String(hi))
      : t('info.yearPeriod').replace('{lo}', String(lo)).replace('{hi}', String(hi));
  }
  if (typeof rec.year !== 'number') return null;
  // RÚIAN often records the approval of a later reconstruction: an exact year from 1990 on for a
  // building the classifier dates to an older era is flagged (era/crosscheck.py, about two thirds
  // of such years disagree with Wikidata)
  const era = typeof rec.structureEra === 'string' ? ERA_ID[rec.structureEra] : undefined;
  if (rec.year >= RECON_FROM && era !== undefined && era < 12)
    return t('info.yearRebuilt').replace('{y}', String(rec.year));
  return String(rec.year);
}

const RECON_FROM = 1990;

export function EraInfo({ rec }: { rec: BuildingAttrs }) {
  const name = eraName(rec.era);
  if (!name || isNoHouse(rec)) return null;
  const conf = typeof rec.confidence === 'number' ? rec.confidence : 0;
  const evidence = typeof rec.evidence === 'string' ? rec.evidence.split(';').filter(Boolean) : [];
  const checked = rec.notable != null || evidence.some((e) => DIRECT.has(e));
  const typology =
    typeof rec.typology === 'string' && rec.typology ? t(`typology.${rec.typology}` as I18nKey) : null;
  const likely = rec.eraLikely !== rec.era ? eraName(rec.eraLikely) : null;
  const older = rec.structureEra !== rec.era ? eraName(rec.structureEra) : null;
  return (
    <div class="era-info" data-testid="era-info">
      <p class="era-line">
        {whatOf(rec)?.is === 'uncertain' && `${t('info.drawnAs')} `}
        <strong>{name}</strong>
        {typology && ` · ${typology}`}{' '}
        <span class="estimate" title={t('info.eraEstimate')}>
          {checked ? t(confidenceKey(conf)) : `${t('info.estimate')}, ${t(confidenceKey(conf))}`}
          <span class="sr-only">: {t('info.eraEstimate')}</span>
        </span>
        {likely && <span class="small"> ({t('info.eraLikely').replace('{era}', likely)})</span>}
      </p>
      {evidence.length > 0 && (
        <p class="small">
          {t('info.basedOn')}: {evidence.map((e) => t(`evidence.${e}` as I18nKey)).join(', ')}
        </p>
      )}
      <ul class="small era-flags">
        {rec.notable != null && <li>{t('info.notable')}</li>}
        {older && (
          <li>
            {t('info.structureEra')}: {older}
          </li>
        )}
        {rec.infill === true && <li>{t('info.infill')}</li>}
        {rec.roofMod === true && (
          <li>
            {t('info.roofMod')} ({t('info.estimate')})
          </li>
        )}
        {typeof rec.renovation === 'string' && rec.renovation !== 'none' && (
          <li>{t(`info.renovation.${rec.renovation}` as I18nKey)}</li>
        )}
      </ul>
      <p class="small">{t(rec.landmark != null ? 'info.landmarkNote' : 'info.facadeNote')}</p>
    </div>
  );
}
