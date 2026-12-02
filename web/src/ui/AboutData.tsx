// "About the data" (ARCHITECTURE §7.19, M3): where every layer comes from, its licence, how current
// the hand-checked records are and how many passed the coordinate check, the known limits, and how
// estimates are marked. Built from index.json and content.json, so it stays current. A modal
// dialog: focus moves in, Tab stays inside, Escape closes and focus returns to the opener.
import { useEffect, useRef } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { DataIndex } from '../data/catalog';
import type { Content } from '../data/content';
import { SeasonChart } from './SeasonChart';

interface Props {
  index: DataIndex | null;
  content: Content | null;
  onClose: () => void;
}

const TYPE_LABEL: Record<string, I18nKey> = {
  landmark: 'type.landmark',
  notable: 'type.notable',
  curiosity: 'type.curiosity',
  street_art: 'type.street_art',
  company: 'type.company',
  office_centre: 'type.office_centre',
};

function typeLabel(key: string): string {
  if (key.startsWith('place:')) return t(`about.place.${key.slice(6)}` as I18nKey);
  return t(TYPE_LABEL[key] ?? 'type.place');
}

const LIMITS: I18nKey[] = [
  'about.limit.era',
  'about.limit.heights',
  'about.limit.facades',
  'about.limit.census',
  'about.limit.change',
];

export function AboutData({ index, content, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    heading.current?.focus();
    // Escape closes the dialog wherever the focus is (it is modal: nothing else should take the key)
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', onEsc, true);
    return () => {
      window.removeEventListener('keydown', onEsc, true);
      opener?.focus();
    };
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return;
    const items = box.current.querySelectorAll<HTMLElement>('a, button, [tabindex="0"]');
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  const meta = content?.file.meta;
  const season = content?.byId.get('prague-tourism-seasonality');
  const checks = meta?.checks ?? {};
  const totals = Object.values(checks).reduce(
    (a, c) => ({ ok: a.ok + c.ok, total: a.total + c.total, unchecked: a.unchecked + (c.unchecked ?? 0) }),
    { ok: 0, total: 0, unchecked: 0 },
  );
  return (
    <div class="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        class="panel modal about"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        onKeyDown={onKey}
      >
        <header>
          <h2 id="about-title" tabIndex={-1} ref={heading}>
            {t('about.title')}
          </h2>
          <button type="button" class="close" onClick={onClose} aria-label={t('info.close')}>
            ×
          </button>
        </header>
        <p>{t('about.intro')}</p>

        <h3>{t('about.sources')}</h3>
        <ul class="attribution">
          {(index?.attribution ?? []).map((a) => (
            <li key={a}>{a}</li>
          ))}
          <li>{t('about.sourceCurated')}</li>
          <li>{t('about.sourceWikidata')}</li>
        </ul>
        <p class="small">{t('hud.sourcesBody')}</p>

        <h3>{t('about.records')}</h3>
        {meta ? (
          <>
            <table class="about-table">
              <thead>
                <tr>
                  <th scope="col">{t('about.col.type')}</th>
                  <th scope="col">{t('about.col.total')}</th>
                  <th scope="col">{t('about.col.inArea')}</th>
                  <th scope="col">{t('about.col.estimate')}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(meta.counts)
                  .sort((a, b) => b[1].total - a[1].total)
                  .map(([k, c]) => (
                    <tr key={k}>
                      <th scope="row">{typeLabel(k)}</th>
                      <td>{c.total}</td>
                      <td>{c.inArea}</td>
                      <td>{c.estimate}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p class="small">
              {t('about.checked')
                .replace('{ok}', String(totals.ok))
                .replace('{total}', String(totals.total))
                .replace('{unchecked}', String(totals.unchecked))}
            </p>
            {meta.verified && (
              <p class="small">
                {t('about.verified').replace('{from}', meta.verified[0]).replace('{to}', meta.verified[1])}
              </p>
            )}
          </>
        ) : (
          <p class="small">{t('about.noContent')}</p>
        )}

        {season && (
          <>
            <h3>{t('season.title')}</h3>
            <SeasonChart rec={season} />
          </>
        )}

        <h3>{t('about.estimates')}</h3>
        <p>
          <span class="estimate">{t('info.estimate')}</span> {t('about.estimatesBody')}
        </p>

        <h3>{t('about.limits')}</h3>
        <ul>
          {LIMITS.map((k) => (
            <li key={k}>{t(k)}</li>
          ))}
        </ul>

        <h3>{t('about.disclaimer')}</h3>
        <p class="small">{t('about.disclaimerBody')}</p>
        <p class="small">{t('hud.notAffiliated')}</p>
      </div>
    </div>
  );
}
