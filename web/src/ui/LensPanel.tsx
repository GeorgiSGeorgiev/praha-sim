import { t } from '../i18n';
import type { FieldReading } from '../render/field-lens';
import { Estimate } from './Estimate';
import { useTick } from './use-tick';
import { LENS_IDS, LENSES, type LensId } from '../render/lens';

interface Props {
  lens: LensId;
  onChange: (id: LensId) => void;
  /** X-ray view of underground vehicles (metro, tunnels). */
  xray: boolean;
  onXray: (on: boolean) => void;
  /** Air and noise at the view centre. */
  fieldHere: () => FieldReading | null;
}

/** What the air or noise lens says of the place in the middle of the picture. */
function FieldHere({ kind, read }: { kind: 'air' | 'noise'; read: Props['fieldHere'] }) {
  useTick(500);
  const r = read();
  if (!r) return <p class="small">{t('lens.fieldWait')}</p>;
  return (
    <p data-testid="field-here">
      {kind === 'air'
        ? t('lens.airHere')
            .replace('{no2}', String(Math.round(r.no2)))
            .replace('{pm}', String(Math.round(r.pm)))
        : t('lens.noiseHere').replace('{db}', String(Math.round(r.db)))}
    </p>
  );
}

/** Lens radio group plus its legend (colour swatches always come with a text label). */
export function LensPanel({ lens, onChange, xray, onXray, fieldHere }: Props) {
  const current = LENSES[lens];
  return (
    <section class="lens">
      <div role="radiogroup" aria-label={t('lens.title')} class="lens-options">
        {LENS_IDS.map((id) => (
          <label key={id}>
            <input type="radio" name="lens" value={id} checked={lens === id} onChange={() => onChange(id)} />
            {t(LENSES[id].label)}
          </label>
        ))}
      </div>
      <label class="small">
        <input
          type="checkbox"
          checked={xray}
          onChange={(e) => onXray((e.currentTarget as HTMLInputElement).checked)}
        />{' '}
        {t('lens.xray')}
      </label>
      {current.legend.length > 0 && (
        <div class="legend" data-testid="legend">
          {current.field && <FieldHere kind={current.field} read={fieldHere} />}
          <ul>
            {current.legend.map((item) => (
              <li key={item.label}>
                <span class="swatch" style={{ background: item.color }} aria-hidden="true" />
                {t(item.label)}
              </li>
            ))}
          </ul>
          {current.note && (
            <p class="small">
              {t(current.note)} {current.estimate && <Estimate why={current.estimate} />}
            </p>
          )}
          {current.sources && (
            <p class="small sources">
              {t('info.sources')}:{' '}
              {current.sources.map((s, i) => (
                <span key={s.url}>
                  {i > 0 && ' · '}
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
