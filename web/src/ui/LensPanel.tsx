import { t } from '../i18n';
import { LENS_IDS, LENSES, type LensId } from '../render/lens';

interface Props {
  lens: LensId;
  onChange: (id: LensId) => void;
  /** X-ray view of underground vehicles (metro, tunnels). */
  xray: boolean;
  onXray: (on: boolean) => void;
}

/** Lens radio group plus its legend (colour swatches always come with a text label). */
export function LensPanel({ lens, onChange, xray, onXray }: Props) {
  const current = LENSES[lens];
  return (
    <section class="panel lens" aria-labelledby="lens-title">
      <h2 id="lens-title" class="small-title">
        {t('lens.title')}
      </h2>
      <div role="radiogroup" aria-labelledby="lens-title" class="lens-options">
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
          <ul>
            {current.legend.map((item) => (
              <li key={item.label}>
                <span class="swatch" style={{ background: item.color }} aria-hidden="true" />
                {t(item.label)}
              </li>
            ))}
          </ul>
          {current.note && <p class="small">{t(current.note)}</p>}
        </div>
      )}
    </section>
  );
}
