// Tourism through the year (M3 part 6): guests in Prague's collective accommodation per month, one
// series of bars (one hue, validated against the dark panel), each bar focusable with its value as a
// tooltip, plus the same numbers as a table. Source and year come with the record.
import { lang, t } from '../i18n';
import type { ContentRecord } from '../data/content';

const BAR = '#3D9BD6'; // dataviz validator: inside the dark lightness band, >= 3:1 on the panel

export function SeasonChart({ rec }: { rec: ContentRecord }) {
  const guests = rec.monthlyGuests ?? [];
  if (guests.length !== 12) return null;
  const locale = lang.value === 'cs' ? 'cs-CZ' : 'en-GB';
  const month = (i: number, style: 'short' | 'long') =>
    new Date(Date.UTC(2025, i, 1)).toLocaleString(locale, { month: style, timeZone: 'UTC' });
  const num = (v: number) => v.toLocaleString(locale);
  const max = Math.max(...guests);
  const total = guests.reduce((a, b) => a + b, 0);
  return (
    <figure class="season">
      <figcaption class="small">
        {t('season.caption')
          .replace('{year}', String(rec.year ?? ''))
          .replace('{total}', num(total))}
      </figcaption>
      <div class="season-bars" role="list" aria-label={t('season.title')}>
        {guests.map((v, i) => {
          const label = `${month(i, 'long')}: ${num(v)} ${t('season.guests')}`;
          return (
            <div class="season-col" role="listitem" key={i}>
              <div
                class="season-bar"
                style={{ height: `${(100 * v) / max}%`, background: BAR }}
                title={label}
                aria-label={label}
                tabIndex={0}
              />
              <span class="season-month" aria-hidden="true">
                {month(i, 'short').slice(0, 3)}
              </span>
            </div>
          );
        })}
      </div>
      <details>
        <summary class="small">{t('season.table')}</summary>
        <table class="about-table">
          <thead>
            <tr>
              <th scope="col">{t('season.month')}</th>
              <th scope="col">{t('season.guests')}</th>
              <th scope="col">{t('season.nights')}</th>
            </tr>
          </thead>
          <tbody>
            {guests.map((v, i) => (
              <tr key={i}>
                <th scope="row">{month(i, 'long')}</th>
                <td>{num(v)}</td>
                <td>{rec.monthlyNights?.[i] != null ? num(rec.monthlyNights[i]!) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p class="small">
        {t('info.sources')}:{' '}
        {rec.sources.map((s) => (
          <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer">
            {s.title}
          </a>
        ))}
      </p>
    </figure>
  );
}
