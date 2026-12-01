// District economics card (M3): population, unemployment, property-tax coefficient, asking rent and
// (for the city) the average wage. Every number shows its year and source; estimates carry a badge.
import { lang, t, type I18nKey } from '../i18n';
import { pick, type DistrictEcon } from '../data/content';
import { Estimate } from './Estimate';

const ORDER = [
  'population',
  'unemployment_share',
  'property_tax_coefficient',
  'avg_asking_rent_czk_m2',
  'avg_gross_wage_czk',
];

function fmtValue(v: number, unit: string): string {
  const n = v.toLocaleString(lang.value === 'cs' ? 'cs-CZ' : 'en-GB');
  if (unit === '%') return `${n} %`;
  if (unit === 'x') return `${n}×`;
  if (unit === 'persons') return n;
  return `${n} ${unit}`;
}

export function DistrictCard({ econ, city }: { econ: DistrictEcon; city?: DistrictEcon }) {
  const l = lang.value;
  const keys = [
    ...ORDER.filter((k) => econ.metrics[k]),
    ...Object.keys(econ.metrics).filter((k) => !ORDER.includes(k)),
  ];
  const extra = city && city.id !== econ.id ? ORDER.filter((k) => !econ.metrics[k] && city.metrics[k]) : [];
  return (
    <section class="district-card" aria-label={t('econ.title').replace('{name}', pick(econ.name, l))}>
      {econ.summary && <p class="small">{pick(econ.summary, l)}</p>}
      <dl>
        {[
          ...keys.map((k) => [k, econ.metrics[k]!, false] as const),
          ...extra.map((k) => [k, city!.metrics[k]!, true] as const),
        ].map(([k, m, fromCity]) => (
          <>
            <dt>{t(`econ.${k}` as I18nKey)}</dt>
            <dd>
              {fmtValue(m.value, m.unit)}{' '}
              <span class="label">
                ({m.year}
                {fromCity ? `, ${t('econ.cityValue')}` : ''})
              </span>{' '}
              {m.estimate && <Estimate why="econ.estimate" />}
              {m.source && (
                <a
                  class="small"
                  href={m.source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={m.source.title}
                >
                  {t('econ.source')}
                </a>
              )}
            </dd>
          </>
        ))}
      </dl>
      <p class="small">
        {t('place.verified').replace('{date}', econ.verified ?? '–')}
        {econ.confidence && <> · {t(`info.confidence.${econ.confidence}` as I18nKey)}</>}
      </p>
    </section>
  );
}
