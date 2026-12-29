// The card of an enclosure of Prague Zoo, or of one of its animals: names in Czech, English and Latin, what they do
// now, a fact, and what of it is confirmed and what estimated (docs/schemas.md "zoo.json").
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ZooCardNow } from '../render/zoo/card';
import { lang, t, type I18nKey } from '../i18n';
import { Estimate } from './Estimate';
import { Icon } from './icons';
import { fill } from './incidents/describe';

const LOOK_MS = 700;

export function ZooCard({
  id,
  look,
  onClose,
}: {
  id: string;
  look: (id: string) => ZooCardNow | null;
  onClose: () => void;
}) {
  // prettier-ignore
  const [now, set] = useState<ZooCardNow | null>(() => look(id));
  useEffect(() => {
    set(look(id));
    const timer = window.setInterval(() => set(look(id)), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [id]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [id]);
  const cs = lang.value === 'cs';
  const n = new Intl.NumberFormat(cs ? 'cs-CZ' : 'en-GB', { maximumSignificantDigits: 3 });
  return (
    <aside
      class="panel info person animal"
      aria-label={t('zoo.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 tabIndex={-1} ref={heading} data-testid="zoo-name">
          {now ? (cs ? now.cs : now.en) : t('zoo.title')}
        </h2>
        <button type="button" class="icon" aria-label={t('info.close')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {now && (
        <>
          <p class="label">
            {t('zoo.title')}
            {!cs && ` · ${now.cs}`}
          </p>
          {now.closed && <p>{t('zoo.closed')}</p>}
          {now.species.map((s) => (
            <p key={s.id} data-testid="zoo-species">
              <strong>{cs ? s.row.cs : s.row.en}</strong> · {cs ? s.row.en : s.row.cs} ·{' '}
              <em lang="la">{s.row.la}</em>
              {s.chosen &&
                now.one &&
                `. ${t(`zoo.do.${now.one.doing}` as I18nKey)} (${t(`zoo.${now.one.sex}` as I18nKey)})`}
              {!!s.row.winter && <span class="small"> {t('zoo.winter')}</span>}
            </p>
          ))}
          {now.all > 0 && <p data-testid="zoo-out">{fill(t('zoo.out'), { out: now.out, all: now.all })}</p>}
          {now.fact && (
            <>
              <h3>{t('zoo.fact')}</h3>
              <p>{cs ? now.fact.cs : now.fact.en}</p>
            </>
          )}
          {now.fedAt && <p>{fill(t('zoo.fed'), { at: now.fedAt })}</p>}
          <p class="small">
            {fill(t('zoo.area'), { area: n.format(now.area) })}. {t('zoo.fenced')}:{' '}
            {now.barriers.map((b) => t(`zoo.b.${b}` as I18nKey)).join(', ')}
          </p>
          <p class="small" data-testid="zoo-sure">
            {now.sure && `${t('zoo.sure')}. `}
            {now.estimated.length > 0 && (
              <>
                {fill(t('zoo.guess'), {
                  what: now.estimated.map((q) => t(`zoo.est.${q}` as I18nKey)).join(', '),
                })}{' '}
                <Estimate why="zoo.why" />
              </>
            )}
          </p>
          <p class="small">
            <a href={now.source} target="_blank" rel="noreferrer noopener">
              {t('info.sources')}: {new URL(now.source).hostname.replace('www.', '')}
            </a>
          </p>
        </>
      )}
    </aside>
  );
}
